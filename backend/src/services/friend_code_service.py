"""Friend invite code generation and redemption service."""

import uuid
from typing import Any, cast

from fastapi import HTTPException
from sqlalchemy import CursorResult, select, update
from sqlalchemy.orm import Session

from src import models
from src.core.time import utcnow
from src.services.user_service import UserService


class FriendCodeService:
    """Service methods for admin friend-code creation and user redemption."""

    @staticmethod
    def _generate_code() -> str:
        """Generate a unique human-readable code like G-FRIEND-1A2B3C4D."""
        random_part = str(uuid.uuid4()).upper().split("-")[0]
        return f"G-FRIEND-{random_part}"

    @staticmethod
    def get_all_codes(db: Session) -> list[models.FriendCode]:
        """Retrieve all friend codes ordered newest-first."""
        return list(
            db.scalars(
                select(models.FriendCode).order_by(models.FriendCode.created_at.desc())
            ).all()
        )

    @staticmethod
    def create_friend_codes(db: Session, count: int) -> list[models.FriendCode]:
        """Generate and persist between 1 and 20 unique friend codes."""
        if not (0 < count <= 20):
            raise HTTPException(
                status_code=400, detail="Count must be between 1 and 20."
            )

        new_codes_obj: list[models.FriendCode] = []
        for _ in range(count):
            while True:
                code_str = FriendCodeService._generate_code()
                exists = db.scalar(
                    select(models.FriendCode).where(
                        models.FriendCode.code == code_str
                    )
                )
                if not exists:
                    break

            db_code = models.FriendCode(code=code_str)
            db.add(db_code)
            new_codes_obj.append(db_code)

        db.commit()
        for code in new_codes_obj:
            db.refresh(code)

        return new_codes_obj

    @staticmethod
    def mark_prompt_seen(db: Session, user: models.User) -> models.User:
        """Delegate prompt acknowledgement to UserService."""
        return UserService.mark_prompt_seen(db, user)

    @staticmethod
    def redeem_code(db: Session, user: models.User, code_str: str) -> models.User:
        """Validate and redeem a friend code to upgrade USER to FRIEND."""
        if user.role in {
            models.UserRole.FRIEND,
            models.UserRole.PAID,
            models.UserRole.ADMIN,
            models.UserRole.OWNER,
        }:
            raise HTTPException(
                status_code=400,
                detail="您的權限已是小G之友或更高，無需兌換。",
            )

        normalized_code = code_str.strip()
        code = db.scalar(
            select(models.FriendCode).where(
                models.FriendCode.code == normalized_code
            )
        )
        if not code:
            raise HTTPException(status_code=404, detail="無效的序號。")
        if code.is_used:
            raise HTTPException(status_code=400, detail="此序號已被使用。")

        result = cast(
            CursorResult[Any],
            db.execute(
                update(models.FriendCode)
                .where(
                    models.FriendCode.id == code.id,
                    models.FriendCode.is_used.is_(False),
                )
                .values(
                    is_used=True,
                    used_by_uid=user.uid,
                    used_at=utcnow(),
                )
            ),
        )
        if result.rowcount == 0:
            db.rollback()
            raise HTTPException(status_code=400, detail="此序號已被使用。")

        user.role = models.UserRole.FRIEND
        db.commit()
        db.refresh(user)
        return user
