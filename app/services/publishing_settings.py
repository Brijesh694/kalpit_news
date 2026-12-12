import json
from datetime import timezone

from app.config import get_settings
from app.database.models import SystemSetting
from app.utils.timeutil import IST, utcnow


PUBLISHING_SETTINGS_KEY = "publishing_settings"


def get_publishing_settings(db):
    settings = get_settings()
    stored = db.query(SystemSetting).filter_by(key=PUBLISHING_SETTINGS_KEY).first()
    return {
        "daily_limit": settings.DAILY_ARTICLE_LIMIT,
        "interval_seconds": settings.AUTOMATION_INTERVAL_SECONDS,
        "cadence_mode": "even",
        **(json.loads(stored.value) if stored else {}),
    }


def cadence_interval(base, mode, now=None):
    if mode != "daytime":
        return base
    local = (now or utcnow()).replace(tzinfo=timezone.utc).astimezone(IST)
    if 6 <= local.hour < 23:
        return max(60, round(base * (17 / 24) / 0.70))
    return max(60, round(base * (7 / 24) / 0.30))
