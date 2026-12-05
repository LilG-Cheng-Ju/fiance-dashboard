"""Authentication context resolution and privilege-separation dependencies."""

import logging
import secrets
from dataclasses import dataclass
from enum import StrEnum
from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth
from firebase_admin.auth import InvalidIdTokenError
from sqlalchemy.orm import Session

from src import models
from src.config.settings import Settings, get_settings
from src.database import get_db
from src.services import user_service

logger = logging.getLogger(__name__)
_bearer = HTTPBearer(auto_error=False)


class AuthMethod(StrEnum):
    """Authentication mechanism that established the caller's identity."""

    FIREBASE = "FIREBASE"
    PAT = "PAT"
    DEV = "DEV"


@dataclass(frozen=True)
class AuthContext:
    """Verified caller identity and granted permission scopes."""

    user: models.User
    method: AuthMethod
    scopes: frozenset[str] = frozenset()

    def has_scope(self, scope: str) -> bool:
        """Return True if the caller holds the specified permission scope."""
        return scope in self.scopes


def require_auth_context(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthContext:
    """Authenticate bearer credentials into an immutable AuthContext."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )

    raw_token = credentials.credentials

    if (
        settings.is_dev
        and settings.dev_user_id
        and secrets.compare_digest(
            raw_token.encode("utf-8"),
            settings.dev_user_id.encode("utf-8"),
        )
    ):
        uid = settings.dev_user_id
        email: str | None = "dev@local.host"
        method = AuthMethod.DEV
    else:
        try:
            decoded_token = auth.verify_id_token(raw_token)
            raw_uid = decoded_token.get("uid")
            if not isinstance(raw_uid, str) or not raw_uid:
                raise ValueError("Missing uid claim in Firebase token")
            uid = raw_uid
            raw_email = decoded_token.get("email")
            email = raw_email if isinstance(raw_email, str) else None
        except (InvalidIdTokenError, ValueError) as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid ID token",
            ) from exc
        except Exception as exc:
            logger.exception("Auth verification failed: %s", type(exc).__name__)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Auth verification failed",
            ) from exc
        method = AuthMethod.FIREBASE

    user = user_service.UserService.get_or_create_user(
        db, uid, email, settings=settings
    )
    return AuthContext(user=user, method=method)


def get_current_user(
    auth_ctx: Annotated[AuthContext, Depends(require_auth_context)],
) -> models.User:
    """Return the authenticated User ORM model for standard routes."""
    return auth_ctx.user


def require_human_user(
    auth_ctx: Annotated[AuthContext, Depends(require_auth_context)],
) -> models.User:
    """Reject Personal API Tokens on interactive account and admin routes."""
    if auth_ctx.method == AuthMethod.PAT:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Personal API tokens cannot perform interactive account actions",
        )
    return auth_ctx.user


def require_admin_user(
    current_user: Annotated[models.User, Depends(require_human_user)],
) -> models.User:
    """Require an interactive human session with ADMIN or OWNER privileges."""
    if current_user.role not in {models.UserRole.ADMIN, models.UserRole.OWNER}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Permission denied",
        )
    return current_user


def require_owner_user(
    current_user: Annotated[models.User, Depends(require_human_user)],
) -> models.User:
    """Require an interactive human session with OWNER privileges."""
    if current_user.role != models.UserRole.OWNER:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only OWNER can perform this action",
        )
    return current_user
