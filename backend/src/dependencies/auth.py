"""Authentication context resolution and privilege-separation dependencies."""

import hashlib
import logging
import secrets
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi_core.oauth import OAuthService
from firebase_admin import auth
from firebase_admin.auth import InvalidIdTokenError
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from src import models
from src.config import firebase
from src.config.settings import Settings, get_settings, resolve_public_origin
from src.core.time import ensure_utc, utcnow
from src.database import get_db
from src.services import user_service

logger = logging.getLogger(__name__)
_bearer = HTTPBearer(auto_error=False)

PAT_PREFIX = "fd_pat_"
OAUTH_ACCESS_TOKEN_PREFIX = "fd_oat_"
OAUTH_REFRESH_TOKEN_PREFIX = "fd_ort_"
API_TOKEN_PREFIX_LENGTH = 14
PAT_LAST_USED_MIN_INTERVAL_SEC = 300
ALL_SCOPES: tuple[str, ...] = (
    "assets:read",
    "assets:write",
    "transactions:read",
    "transactions:write",
    "snapshots:read",
)
_ALL_SCOPES_SET: frozenset[str] = frozenset(ALL_SCOPES)


class AuthMethod(StrEnum):
    """Authentication mechanism that established the caller's identity."""

    FIREBASE = "FIREBASE"
    PAT = "PAT"
    OAUTH = "OAUTH"
    DEV = "DEV"


_HUMAN_AUTH_METHODS: frozenset[AuthMethod] = frozenset(
    {AuthMethod.FIREBASE, AuthMethod.DEV}
)


@dataclass(frozen=True)
class AuthContext:
    """Verified caller identity and granted permission scopes."""

    user: models.User
    method: AuthMethod
    scopes: frozenset[str] = frozenset()

    def has_scope(self, scope: str) -> bool:
        """Return True if the caller holds the specified permission scope."""
        return scope in self.scopes


def utcnow_naive() -> datetime:
    """Backward-compatible alias returning current UTC-aware datetime."""
    return utcnow()


def hash_token(plaintext: str) -> str:
    """Return the SHA-256 hex digest of a Personal API Token."""
    return hashlib.sha256(plaintext.encode("utf-8")).hexdigest()


def generate_personal_token() -> tuple[str, str, str]:
    """Generate a new (plaintext, prefix, sha256_hash) Personal API Token tuple."""
    raw = secrets.token_urlsafe(32)
    plaintext = f"{PAT_PREFIX}{raw}"
    prefix = plaintext[:API_TOKEN_PREFIX_LENGTH]
    return plaintext, prefix, hash_token(plaintext)


def _ensure_active_user(user: models.User) -> None:
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is inactive",
        )


def _fetch_user_by_uid(db: Session, uid: str) -> models.User | None:
    return db.scalar(select(models.User).where(models.User.uid == uid))


def _verify_firebase_token(
    raw_token: str, settings: Settings
) -> tuple[str, str | None]:
    firebase.init_app(settings)
    decoded_token = auth.verify_id_token(raw_token)
    raw_uid = decoded_token.get("uid")
    if not isinstance(raw_uid, str) or not raw_uid:
        raise ValueError("Missing uid claim in Firebase token")
    raw_email = decoded_token.get("email")
    email = raw_email if isinstance(raw_email, str) else None
    return raw_uid, email


def _verify_pat(db: Session, raw_token: str) -> AuthContext:
    token_digest = hash_token(raw_token)
    api_token = db.scalar(
        select(models.ApiToken).where(models.ApiToken.token_hash == token_digest)
    )
    if api_token is None or api_token.revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or revoked API token",
        )

    now = utcnow()
    if (
        api_token.expires_at is not None
        and ensure_utc(api_token.expires_at) <= now
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="API token has expired",
        )

    user = _fetch_user_by_uid(db, api_token.user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token owner not found",
        )
    _ensure_active_user(user)

    last_used = (
        ensure_utc(api_token.last_used_at)
        if api_token.last_used_at is not None
        else None
    )
    if (
        last_used is None
        or (now - last_used).total_seconds() >= PAT_LAST_USED_MIN_INTERVAL_SEC
    ):
        api_token.last_used_at = now
        db.commit()
        db.refresh(user)

    return AuthContext(
        user=user,
        method=AuthMethod.PAT,
        scopes=frozenset(api_token.scopes or []) & _ALL_SCOPES_SET,
    )


async def _verify_oauth(
    db: Session, raw_token: str, settings: Settings
) -> AuthContext:
    from src.core.oauth_wiring import build_oauth_settings

    oauth_settings = build_oauth_settings(settings)
    service = OAuthService(db, oauth_settings, models.OAUTH_MODELS)
    user_id, scopes = await service.verify_access_token(raw_token)
    # Load User after verify_access_token because it may commit last_used_at.
    user = await run_in_threadpool(_fetch_user_by_uid, db, user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token owner not found",
        )
    _ensure_active_user(user)
    return AuthContext(
        user=user,
        method=AuthMethod.OAUTH,
        scopes=scopes & _ALL_SCOPES_SET,
    )


async def require_auth_context(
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

    if raw_token.startswith(PAT_PREFIX):
        return await run_in_threadpool(_verify_pat, db, raw_token)

    if raw_token.startswith(OAUTH_ACCESS_TOKEN_PREFIX):
        return await _verify_oauth(db, raw_token, settings)

    if raw_token.startswith(OAUTH_REFRESH_TOKEN_PREFIX):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh tokens cannot be used as bearer access tokens",
        )

    if raw_token.startswith("fd_"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid bearer token",
        )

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
            uid, email = await run_in_threadpool(
                _verify_firebase_token, raw_token, settings
            )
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

    user = await run_in_threadpool(
        user_service.UserService.get_or_create_user,
        db,
        uid,
        email,
        settings=settings,
    )
    _ensure_active_user(user)
    return AuthContext(user=user, method=method, scopes=_ALL_SCOPES_SET)


def _resolve_mcp_challenge_origin(
    request: Request, settings: Settings
) -> str | None:
    if settings.public_base_url:
        return settings.public_base_url.rstrip("/")
    if settings.is_dev:
        return resolve_public_origin(
            str(request.base_url),
            request.headers.get("x-forwarded-proto"),
        )
    return None


async def require_mcp_auth_context(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthContext:
    """Auth dependency for POST /mcp adding RFC 9728 WWW-Authenticate on 401."""
    has_token = bool(credentials and credentials.credentials)
    try:
        return await require_auth_context(credentials, db, settings)
    except HTTPException as exc:
        if exc.status_code == status.HTTP_401_UNAUTHORIZED:
            origin = _resolve_mcp_challenge_origin(request, settings)
            parts: list[str] = []
            if has_token:
                parts.append('error="invalid_token"')
            if origin is not None:
                metadata_url = f"{origin}/.well-known/oauth-protected-resource/mcp"
                parts.append(f'resource_metadata="{metadata_url}"')
            challenge = "Bearer " + ", ".join(parts) if parts else "Bearer"
            headers = dict(exc.headers or {})
            headers["WWW-Authenticate"] = challenge
            raise HTTPException(
                status_code=exc.status_code,
                detail=exc.detail,
                headers=headers,
            ) from exc
        raise


def get_current_user(
    auth_ctx: Annotated[AuthContext, Depends(require_auth_context)],
) -> models.User:
    """Return the authenticated User ORM model for standard routes."""
    return auth_ctx.user


def require_scope(scope: str) -> Callable[..., models.User]:
    """Dependency factory enforcing a required permission scope."""

    def _checker(
        auth_ctx: Annotated[AuthContext, Depends(require_auth_context)],
    ) -> models.User:
        if not auth_ctx.has_scope(scope):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required scope: {scope}",
            )
        return auth_ctx.user

    return _checker


def require_human_user(
    auth_ctx: Annotated[AuthContext, Depends(require_auth_context)],
) -> models.User:
    """Allow only interactive human sessions (FIREBASE/DEV) on account/admin routes."""
    if auth_ctx.method not in _HUMAN_AUTH_METHODS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only interactive human sessions can perform this action",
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
