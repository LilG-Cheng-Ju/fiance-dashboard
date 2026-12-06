"""UTC timestamp and explicit business-timezone date helpers."""

from datetime import UTC, date, datetime, timedelta, timezone, tzinfo

TAIPEI_TZ: tzinfo = timezone(timedelta(hours=8), name="Asia/Taipei")


def utcnow() -> datetime:
    """Return current timezone-aware UTC timestamp."""
    return datetime.now(UTC)


def app_today(tz: tzinfo = TAIPEI_TZ) -> date:
    """Return the current calendar date in the explicit business timezone (UTC+8)."""
    return datetime.now(tz).date()


def ensure_utc(dt: datetime) -> datetime:
    """Normalize a naive or aware datetime to a timezone-aware UTC datetime."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)
