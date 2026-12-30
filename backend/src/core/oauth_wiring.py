"""Thin adapter wiring fastapi_core.oauth into Growpilot (Finance Dashboard)."""

from typing import Annotated, cast

from fastapi import Depends, HTTPException, Request, status
from fastapi_core.oauth import (
    OAuthPrincipal,
    OAuthRouters,
    OAuthSettings,
    OAuthWiring,
    create_oauth_routers,
)
from fastapi_core.security.origin import resolve_public_origin
from sqlalchemy import select
from sqlalchemy.orm import Session

from src import models
from src.config.settings import (
    Settings,
    get_settings,
)
from src.core.rate_limit import limit_by_ip
from src.database import get_db
from src.dependencies.auth import (
    ALL_SCOPES,
    API_TOKEN_PREFIX_LENGTH,
    OAUTH_ACCESS_TOKEN_PREFIX,
    OAUTH_REFRESH_TOKEN_PREFIX,
    require_admin_user,
    require_human_user,
)

OAUTH_CLIENT_ID_PREFIX = "fd_cid_"
OAUTH_CLIENT_SECRET_PREFIX = "fd_ocs_"
OAUTH_CODE_PREFIX = "fd_ocd_"

OAUTH_AUTH_REQUEST_TTL_SEC = 600
OAUTH_AUTH_CODE_TTL_SEC = 60
OAUTH_ACCESS_TOKEN_TTL_SEC = 3600
OAUTH_REFRESH_TOKEN_TTL_SEC = 30 * 86400
OAUTH_LAST_USED_MIN_INTERVAL_SEC = 300

_ADMIN_ROLES: frozenset[models.UserRole] = frozenset(
    {models.UserRole.OWNER, models.UserRole.ADMIN}
)


def _get_runtime_settings(request: Request) -> Settings:
    override = request.app.dependency_overrides.get(get_settings)
    if callable(override):
        return cast(Settings, override())
    return get_settings()


def resolve_oauth_public_origin(
    request: Request,
    settings: Settings | OAuthSettings | None = None,
) -> str:
    """Resolve canonical public origin; fail closed (503) in PROD if unset."""
    runtime_settings = (
        settings if isinstance(settings, Settings) else _get_runtime_settings(request)
    )
    configured = (
        getattr(settings, "public_base_url", None)
        if settings is not None
        else runtime_settings.public_base_url
    )
    public_base_url = configured if isinstance(configured, str) else None
    origin = resolve_public_origin(
        str(request.base_url),
        request.headers.get("x-forwarded-proto"),
        public_base_url=public_base_url,
        fail_closed=not runtime_settings.is_dev,
    )
    if origin is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="OAuth PUBLIC_BASE_URL is not configured",
        )
    return origin


def build_oauth_settings(settings: Settings) -> OAuthSettings:
    """Translate Growpilot Settings into decoupled fastapi_core OAuthSettings."""
    return OAuthSettings(
        supported_scopes=ALL_SCOPES,
        frontend_base_url=settings.resolved_frontend_base_url,
        consent_path="/oauth/consent",
        public_base_url=settings.public_base_url,
        resource_path="/mcp",
        resource_name="Growpilot MCP",
        auth_request_ttl_seconds=OAUTH_AUTH_REQUEST_TTL_SEC,
        auth_code_ttl_seconds=OAUTH_AUTH_CODE_TTL_SEC,
        access_token_ttl_seconds=OAUTH_ACCESS_TOKEN_TTL_SEC,
        refresh_token_ttl_seconds=OAUTH_REFRESH_TOKEN_TTL_SEC,
        last_used_min_interval_seconds=OAUTH_LAST_USED_MIN_INTERVAL_SEC,
        client_id_prefix=OAUTH_CLIENT_ID_PREFIX,
        client_secret_prefix=OAUTH_CLIENT_SECRET_PREFIX,
        code_prefix=OAUTH_CODE_PREFIX,
        access_token_prefix=OAUTH_ACCESS_TOKEN_PREFIX,
        refresh_token_prefix=OAUTH_REFRESH_TOKEN_PREFIX,
        token_prefix_length=API_TOKEN_PREFIX_LENGTH,
    )


def get_oauth_settings(
    settings: Annotated[Settings, Depends(get_settings)],
) -> OAuthSettings:
    """FastAPI dependency returning OAuthSettings derived from runtime Settings."""
    return build_oauth_settings(settings)


def require_oauth_consent_user(
    current_user: Annotated[models.User, Depends(require_human_user)],
) -> OAuthPrincipal:
    """Require an active interactive human session for OAuth consent & grants."""
    return OAuthPrincipal(
        user_id=current_user.uid,
        is_active=current_user.is_active,
        is_member=True,
        is_admin=current_user.role in _ADMIN_ROLES,
    )


def require_oauth_admin_user(
    current_user: Annotated[models.User, Depends(require_admin_user)],
) -> OAuthPrincipal:
    """Require an active interactive ADMIN/OWNER session for static OAuth clients."""
    return OAuthPrincipal(
        user_id=current_user.uid,
        is_active=current_user.is_active,
        is_member=True,
        is_admin=True,
    )


def _lookup_principal(db: Session, user_id: str) -> OAuthPrincipal | None:
    """Read-only sync principal lookup invoked under OAuthService's session lock."""
    user = db.scalar(select(models.User).where(models.User.uid == user_id))
    if user is None:
        return None
    return OAuthPrincipal(
        user_id=user.uid,
        is_active=user.is_active,
        is_member=True,
        is_admin=user.role in _ADMIN_ROLES,
    )


def build_oauth_routers() -> OAuthRouters:
    """Wire Growpilot auth, sync DB, origin, and rate limits into fastapi_core.oauth."""
    wiring = OAuthWiring(
        models=models.OAUTH_MODELS,
        get_db=get_db,
        get_oauth_settings=get_oauth_settings,
        require_consent_user=require_oauth_consent_user,
        require_admin_user=require_oauth_admin_user,
        lookup_principal=_lookup_principal,
        resolve_public_origin=resolve_oauth_public_origin,
        rate_limit_discovery=limit_by_ip("market"),
        rate_limit_register=limit_by_ip("oauth_register"),
        rate_limit_authorize=limit_by_ip("auth_actions"),
        rate_limit_token=limit_by_ip("oauth_token"),
        resource_path="/mcp",
    )
    return create_oauth_routers(wiring)
