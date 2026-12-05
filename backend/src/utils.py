"""Thread-safe lightweight in-memory TTL cache utility."""

import threading
import time
from typing import Any


class TTLCache:
    """Thread-safe bounded in-memory cache with per-entry expiration."""

    def __init__(self, ttl_seconds: int = 60, max_size: int = 1000) -> None:
        self.ttl_seconds = ttl_seconds
        self.max_size = max_size
        self._cache: dict[str, tuple[Any, float]] = {}
        self._lock = threading.Lock()

    def get(self, key: str) -> Any | None:
        """Return cached value if present and unexpired, else None."""
        with self._lock:
            entry = self._cache.get(key)
            if entry is None:
                return None

            data, expire_at = entry
            if time.monotonic() > expire_at:
                del self._cache[key]
                return None

            return data

    def set(self, key: str, value: Any) -> None:
        """Store a value with TTL expiration, evicting oldest on overflow."""
        with self._lock:
            if len(self._cache) >= self.max_size and key not in self._cache:
                oldest_key = next(iter(self._cache))
                del self._cache[oldest_key]

            self._cache[key] = (value, time.monotonic() + self.ttl_seconds)

    def clear(self) -> None:
        """Clear all cached entries."""
        with self._lock:
            self._cache.clear()