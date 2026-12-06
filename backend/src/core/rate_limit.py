"""Memory-bounded in-memory sliding-window rate limiter dependencies."""

import math
import threading
import time
from collections import deque
from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status

from src.config.settings import Settings, get_settings
from src.dependencies.auth import AuthContext, require_auth_context

_MAX_TRACKED_KEYS = 4096


class SlidingWindowRateLimiter:
    """Thread-safe per-key sliding-window rate limiter with bounded cardinality."""

    def __init__(self, max_keys: int = _MAX_TRACKED_KEYS) -> None:
        self.max_keys = max_keys
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def check(self, key: str, limit: int, window_sec: float = 60.0) -> int | None:
        """Record a hit or return Retry-After seconds when the limit is exceeded."""
        if limit <= 0:
            return None

        now = time.monotonic()
        cutoff = now - window_sec
        with self._lock:
            dq = self._hits.get(key)
            if dq is None:
                if len(self._hits) >= self.max_keys:
                    self._evict_stale_or_oldest(cutoff)
                dq = deque()
                self._hits[key] = dq
            else:
                while dq and dq[0] <= cutoff:
                    dq.popleft()

            if len(dq) >= limit:
                return max(1, math.ceil(dq[0] + window_sec - now))

            dq.append(now)
            return None

    def _evict_stale_or_oldest(self, cutoff: float) -> None:
        stale_keys = [
            key
            for key, timestamps in self._hits.items()
            if not timestamps or timestamps[-1] <= cutoff
        ]
        for key in stale_keys:
            self._hits.pop(key, None)

        if len(self._hits) >= self.max_keys and self._hits:
            oldest_key = min(
                self._hits.items(),
                key=lambda item: item[1][-1] if item[1] else 0.0,
            )[0]
            self._hits.pop(oldest_key, None)

    def reset(self) -> None:
        """Clear all tracked rate-limit counters."""
        with self._lock:
            self._hits.clear()


_limiter = SlidingWindowRateLimiter()


def reset_rate_limiters() -> None:
    """Reset global rate-limit counters (intended for test setup/teardown)."""
    _limiter.reset()


def _resolve_bucket_limit(
    settings: Settings,
    bucket: str,
    max_requests: int | None,
) -> int:
    if max_requests is not None:
        return max_requests
    if bucket == "market":
        return settings.rate_limit_market_per_min
    return settings.rate_limit_auth_actions_per_min


def _enforce_key_rate_limit(key: str, limit: int) -> None:
    retry_after = _limiter.check(key, limit)
    if retry_after is not None:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Please retry shortly.",
            headers={"Retry-After": str(retry_after)},
        )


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
        client_ip = request.client.host if request.client else "unknown"
        limit = _resolve_bucket_limit(settings, bucket, max_requests)
        _enforce_key_rate_limit(f"ip:{client_ip}:{bucket}", limit)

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
    _enforce_key_rate_limit(f"user:{user_id}:{bucket}", limit)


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
