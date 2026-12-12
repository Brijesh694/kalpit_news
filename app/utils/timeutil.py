"""Time helpers.

Storage convention: every datetime column holds naive UTC (unchanged from the
original data). Anything shown to people or used for "today" is India Standard
Time (Asia/Kolkata, UTC+05:30).
"""
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))


def utcnow() -> datetime:
    """Naive UTC timestamp for database columns."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def ist_now() -> datetime:
    return datetime.now(IST)


def ist_today_start_utc() -> datetime:
    """Start of the current IST day, as naive UTC (for comparing with stored values)."""
    start = ist_now().replace(hour=0, minute=0, second=0, microsecond=0)
    return start.astimezone(timezone.utc).replace(tzinfo=None)


def ist_iso(dt):
    """Serialize a stored (naive UTC) datetime as an ISO string with +05:30 offset."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(IST).isoformat()


def ist_date_str(dt: datetime | None = None) -> str:
    dt = dt or ist_now()
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(IST).strftime("%y%m%d")
