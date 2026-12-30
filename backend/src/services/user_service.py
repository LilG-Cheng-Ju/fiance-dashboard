"""User persistence, RBAC bootstrap, and account lifecycle service."""

from datetime import datetime
from typing import Any

from fastapi import HTTPException, status
from fastapi_core.oauth import (
    cleanup_user_oauth_records_sync,
    revoke_all_user_grants_sync,
)
from sqlalchemy import case, delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import InstrumentedAttribute, Session

from src import models
from src.config.settings import Settings, get_settings
from src.core.time import ensure_utc, utcnow

_LOGIN_THROTTLE_SECONDS = 300.0

_USER_SORT_COLUMNS: dict[str, InstrumentedAttribute[Any]] = {
    "created_at": models.User.created_at,
    "last_login_at": models.User.last_login_at,
    "email": models.User.email,
}

_ROLE_RANK: dict[models.UserRole, int] = {
    models.UserRole.USER: 0,
    models.UserRole.PAID: 1,
    models.UserRole.FRIEND: 2,
    models.UserRole.ADMIN: 3,
    models.UserRole.OWNER: 4,
}


def _elapsed_seconds(past: datetime, now: datetime) -> float:
    """Compute elapsed seconds after normalizing both timestamps to UTC."""
    return (ensure_utc(now) - ensure_utc(past)).total_seconds()


class UserService:
    """Service methods for querying, provisioning, and deleting users."""

    @staticmethod
    def get_user(db: Session, uid: str) -> models.User | None:
        """Retrieve a user by Firebase UID."""
        return db.scalar(select(models.User).where(models.User.uid == uid))

    @staticmethod
    def get_users(
        db: Session,
        skip: int = 0,
        limit: int = 20,
        email_query: str | None = None,
        role: models.UserRole | None = None,
        sort_by: str = "created_at",
        descending: bool = True,
    ) -> list[models.User]:
        """List users with optional email filter, role filter, and safe sorting."""
        stmt = select(models.User)

        if email_query:
            stmt = stmt.where(models.User.email.ilike(f"%{email_query}%"))

        if role is not None:
            stmt = stmt.where(models.User.role == role)

        if sort_by == "role":
            role_order = case(
                (models.User.role == models.UserRole.OWNER, 1),
                (models.User.role == models.UserRole.ADMIN, 2),
                (models.User.role == models.UserRole.FRIEND, 3),
                (models.User.role == models.UserRole.PAID, 4),
                (models.User.role == models.UserRole.USER, 5),
                else_=6,
            )
            stmt = stmt.order_by(
                role_order.desc() if descending else role_order.asc(),
                models.User.last_login_at.desc(),
            )
        else:
            sort_column = _USER_SORT_COLUMNS.get(sort_by, models.User.created_at)
            stmt = stmt.order_by(
                sort_column.desc() if descending else sort_column.asc()
            )

        safe_skip = max(0, skip)
        safe_limit = max(1, min(limit, 200))
        return list(db.scalars(stmt.offset(safe_skip).limit(safe_limit)).all())

    @staticmethod
    def determine_role(
        email: str | None,
        settings: Settings | None = None,
    ) -> models.UserRole:
        """Resolve bootstrap role from email allowlists (OWNER takes precedence)."""
        if not email:
            return models.UserRole.USER

        cfg = settings or get_settings()
        normalized = email.strip().lower()
        if normalized in cfg.owner_email_set:
            return models.UserRole.OWNER
        if normalized in cfg.admin_email_set:
            return models.UserRole.ADMIN
        return models.UserRole.USER

    @staticmethod
    def create_user(
        db: Session,
        uid: str,
        email: str | None,
        role: models.UserRole,
    ) -> models.User:
        """Create and persist a new user, handling concurrent first-login races."""
        user = models.User(
            uid=uid,
            email=email,
            role=role,
            last_login_at=utcnow(),
        )
        db.add(user)
        try:
            db.commit()
            db.refresh(user)
            return user
        except IntegrityError:
            db.rollback()
            existing = UserService.get_user(db, uid)
            if existing is not None:
                return existing
            raise

    @staticmethod
    def update_user(
        db: Session,
        uid: str,
        updates: dict[str, Any],
    ) -> models.User | None:
        """Update user fields; revoke OAuth grants and active PATs on deactivation."""
        user = UserService.get_user(db, uid)
        if not user:
            return None

        was_active = user.is_active
        for key, value in updates.items():
            if hasattr(user, key):
                setattr(user, key, value)

        if was_active and not user.is_active:
            revoke_all_user_grants_sync(db, uid, models=models.OAUTH_MODELS)
            db.execute(
                update(models.ApiToken)
                .where(
                    models.ApiToken.user_id == uid,
                    models.ApiToken.revoked_at.is_(None),
                )
                .values(revoked_at=utcnow())
            )

        db.commit()
        db.refresh(user)
        return user

    @staticmethod
    def record_login(
        db: Session,
        user: models.User,
        target_role: models.UserRole,
    ) -> models.User:
        """Update last_login_at (throttled) and apply JIT privilege upgrades."""
        now = utcnow()
        changed = db.is_modified(user)

        # Throttle login timestamp updates to reduce DB write amplification.
        if (
            user.last_login_at is None
            or _elapsed_seconds(user.last_login_at, now) >= _LOGIN_THROTTLE_SECONDS
        ):
            user.last_login_at = now
            changed = True

        if (
            target_role != models.UserRole.USER
            and _ROLE_RANK.get(target_role, 0) > _ROLE_RANK.get(user.role, 0)
        ):
            user.role = target_role
            changed = True

        if changed:
            db.commit()
            db.refresh(user)
        return user

    @classmethod
    def get_or_create_user(
        cls,
        db: Session,
        uid: str,
        email: str | None,
        *,
        settings: Settings | None = None,
    ) -> models.User:
        """Fetch user by UID or create one; reject email collisions on new UID."""
        user = cls.get_user(db, uid)

        if not user and email:
            user_by_email = db.scalar(
                select(models.User).where(models.User.email == email)
            )
            if user_by_email is not None:
                # Never overwrite primary key uid on email match: prevents FK breaks
                # and cross-account takeover when unverified/alternate UIDs share email.
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Email is already associated with another account.",
                )

        target_role = cls.determine_role(email, settings=settings)

        if not user:
            return cls.create_user(db, uid, email, target_role)
        return cls.record_login(db, user, target_role)

    @staticmethod
    def mark_prompt_seen(db: Session, user: models.User) -> models.User:
        """Mark that the user has seen the friend code prompt."""
        user.has_seen_friend_code_prompt = True
        db.commit()
        db.refresh(user)
        return user

    @staticmethod
    def delete_user(db: Session, uid: str) -> bool:
        """Delete a user and all dependent records atomically."""
        user = db.scalar(select(models.User).where(models.User.uid == uid))
        if not user:
            return False

        try:
            db.execute(
                delete(models.AssetSnapshot).where(models.AssetSnapshot.user_id == uid)
            )
            db.execute(
                update(models.FriendCode)
                .where(models.FriendCode.used_by_uid == uid)
                .values(used_by_uid=None)
            )

            user_asset_ids = select(models.Asset.id).where(models.Asset.user_id == uid)
            db.execute(
                delete(models.Transaction).where(
                    (models.Transaction.user_id == uid)
                    | (models.Transaction.asset_id.in_(user_asset_ids))
                )
            )
            db.execute(delete(models.Asset).where(models.Asset.user_id == uid))
            db.execute(delete(models.ApiToken).where(models.ApiToken.user_id == uid))
            cleanup_user_oauth_records_sync(db, uid, models=models.OAUTH_MODELS)

            db.delete(user)
            db.commit()
            return True
        except Exception:
            db.rollback()
            raise
