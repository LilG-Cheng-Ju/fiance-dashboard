"""Memory-bounded in-memory sliding-window rate limiter dependencies."""

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Request
from fastapi_core.security.ratelimit import (
    SlidingWindowRateLimiter,
    enforce_key_rate_limit,
    extract_client_ip,
    reset_rate_limiters,
)

from src.config.settings import Settings, get_settings
from src.dependencies.auth import AuthContext, require_auth_context


def _resolve_bucket_limit(
    settings: Settings,
    bucket: str,
    max_requests: int | None,
) -> int:
    if max_requests is not None:
        return max_requests
    if bucket == "market":
        return settings.rate_limit_market_per_min
    if bucket == "oauth_register":
        return settings.rate_limit_oauth_register_per_min
    if bucket == "oauth_token":
        return settings.rate_limit_oauth_token_per_min
    return settings.rate_limit_auth_actions_per_min


def limit_by_ip(
    bucket: str,
    *,
    max_requests: int | None = None,
) -> Callable[..., None]:
    """Dependency factory enforcing per-IP sliding-window rate limits."""

    def _checker(
        request: Request,
        settings: Annotated[Settings, Depends(get_settings)],
    ) -> None:
        if not settings.is_rate_limit_enabled:
            return
        client_ip = extract_client_ip(request, settings.trusted_proxy_hops)
        limit = _resolve_bucket_limit(settings, bucket, max_requests)
        enforce_key_rate_limit(f"ip:{client_ip}:{bucket}", limit)

    return _checker


def enforce_user_rate_limit(
    bucket: str,
    user_id: str,
    settings: Settings | None = None,
    *,
    max_requests: int | None = None,
) -> None:
    """Enforce per-user sliding-window rate limits programmatically (e.g. MCP)."""
    cfg = settings or get_settings()
    if not cfg.is_rate_limit_enabled:
        return
    limit = _resolve_bucket_limit(cfg, bucket, max_requests)
    enforce_key_rate_limit(f"user:{user_id}:{bucket}", limit)


def limit_by_user(
    bucket: str,
    *,
    max_requests: int | None = None,
) -> Callable[..., None]:
    """Dependency factory enforcing per-user sliding-window rate limits."""

    def _checker(
        auth_ctx: Annotated[AuthContext, Depends(require_auth_context)],
        settings: Annotated[Settings, Depends(get_settings)],
    ) -> None:
        enforce_user_rate_limit(
            bucket,
            auth_ctx.user.uid,
            settings,
            max_requests=max_requests,
        )

    return _checker


__all__ = [
    "SlidingWindowRateLimiter",
    "enforce_key_rate_limit",
    "enforce_user_rate_limit",
    "extract_client_ip",
    "limit_by_ip",
    "limit_by_user",
    "reset_rate_limiters",
]
