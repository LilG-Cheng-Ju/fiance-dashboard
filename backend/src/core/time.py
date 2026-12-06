"""UTC timestamp utilities for consistent naive-UTC persistence."""

from datetime import UTC, datetime


def utcnow() -> datetime:
    """Return current UTC timestamp as a naive datetime matching DB columns."""
    return datetime.now(UTC).replace(tzinfo=None)


def normalize_utc_naive(dt: datetime) -> datetime:
    """Normalize an aware or naive datetime to UTC-naive."""
    if dt.tzinfo is not None:
        return dt.astimezone(UTC).replace(tzinfo=None)
    return dt
