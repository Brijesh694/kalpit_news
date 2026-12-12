import json
import re
from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.config import get_settings
from app.database.models import SystemSetting

LANGUAGES = {
    "en": "English", "hi": "Hindi", "gu": "Gujarati", "mr": "Marathi", "bn": "Bengali",
    "ta": "Tamil", "te": "Telugu", "kn": "Kannada", "ml": "Malayalam", "pa": "Punjabi",
    "ur": "Urdu", "es": "Spanish", "fr": "French", "de": "German", "ar": "Arabic",
}
SOCIALS = {"facebook": "Facebook", "instagram": "Instagram", "x": "X", "linkedin": "LinkedIn", "youtube": "YouTube"}
AD_SLOTS = {
    "header": "Desktop header", "home": "Between homepage sections", "article_p3": "After article paragraph 3",
    "article_p7": "After article paragraph 7", "sidebar": "Desktop article sidebar", "article_end": "End of article",
}
EMAIL_EVENTS = {
    "source_request": "New source request", "pipeline_error": "Pipeline failure", "buffer_low": "Ready buffer low",
    "behind_target": "Behind daily target", "provider_error": "API key error", "quality_low": "Low quality pass rate",
    "server_warning": "Server usage warning", "daily_report": "Daily summary at 21:00 IST",
}


def email_address(value):
    if value and not re.fullmatch(r"[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+", value):
        raise ValueError("Enter a valid email address.")
    return value


def web_url(value, local=False):
    if not value:
        return value
    if any(ord(char) < 33 for char in value) or "\\" in value:
        raise ValueError("Enter a valid URL.")
    if local and value.startswith("/") and not value.startswith("//"):
        return value
    parsed = urlsplit(value)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("Enter a public HTTPS URL.")
    return value


class Form(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


class General(Form):
    site_name: str = Field(default="Kalpit News", min_length=1, max_length=100)
    logo_light: str = Field(default="/brand/logo-light.svg", max_length=500)
    logo_dark: str = Field(default="/brand/logo-dark-transparent.svg", max_length=500)
    social_links: dict[str, str] = Field(default_factory=dict)
    grievance_name: str = Field(default="", max_length=120)
    grievance_email: str = Field(default="", max_length=320)

    @field_validator("logo_light", "logo_dark")
    @classmethod
    def logo_url(cls, value):
        return web_url(value, local=True)

    @field_validator("social_links")
    @classmethod
    def social_urls(cls, links):
        if links.keys() - SOCIALS.keys():
            raise ValueError("Select a supported social network.")
        return {key: web_url(value.strip()) for key, value in links.items() if value.strip()}

    @field_validator("grievance_email")
    @classmethod
    def valid_email(cls, value):
        return email_address(value)


class Publishing(Form):
    daily_limit: int = Field(ge=200, le=10000)
    interval_seconds: int = Field(ge=60, le=86400)
    cadence_mode: Literal["even", "daytime"] = "even"
    shares: dict[int, int]


class Hero(Form):
    half_life_hours: float = Field(default=6, ge=0.25, le=168)
    max_hero_hours: float = Field(default=24, ge=0.25, le=168)


class Languages(Form):
    enabled: list[str] = Field(default_factory=lambda: ["en", "hi", "gu"])
    indexing_enabled: bool = False

    @field_validator("enabled")
    @classmethod
    def valid_languages(cls, values):
        if "en" not in values or set(values) - LANGUAGES.keys():
            raise ValueError("Keep English enabled and choose supported languages.")
        return list(dict.fromkeys(values))


class Integrations(Form):
    ga4_id: str = Field(default="", pattern=r"^(?:G-[A-Z0-9]{4,20})?$")
    clarity_id: str = Field(default="", pattern=r"^(?:[a-zA-Z0-9]{4,32})?$")


class Notifications(Form):
    recipients: dict[str, list[str]] = Field(default_factory=dict)
    buffer_below: int = Field(default=12, ge=1, le=10000)
    behind_by: int = Field(default=8, ge=1, le=10000)
    pass_rate_below: int = Field(default=70, ge=0, le=100)
    disk_above: int = Field(default=80, ge=1, le=100)
    ram_above: int = Field(default=90, ge=1, le=100)

    @field_validator("recipients")
    @classmethod
    def valid_recipients(cls, recipients):
        if recipients.keys() - EMAIL_EVENTS.keys() or any(len(values) > 25 for values in recipients.values()):
            raise ValueError("Use a supported event and up to 25 recipients per event.")
        return {
            event: list(dict.fromkeys(email_address(value.strip()) for value in values if value.strip()))
            for event, values in recipients.items()
        }


class Ads(Form):
    slots: dict[str, bool] = Field(default_factory=dict)
    ads_txt: str = Field(default="", max_length=20000)

    @field_validator("slots")
    @classmethod
    def valid_slots(cls, slots):
        if slots.keys() - AD_SLOTS.keys():
            raise ValueError("Select a supported ad slot.")
        return slots


SECTIONS = {"general": General, "hero": Hero, "languages": Languages, "integrations": Integrations, "notifications": Notifications, "ads": Ads}


def get_section(db, section):
    row = db.query(SystemSetting).filter_by(key=f"platform_{section}").first()
    defaults = {"site_name": get_settings().APP_NAME} if section == "general" else {}
    return SECTIONS[section].model_validate({**defaults, **(json.loads(row.value) if row and row.value else {})})


def save_value(db, key, value):
    row = db.query(SystemSetting).filter_by(key=key).with_for_update().first()
    if not row:
        row = SystemSetting(key=key)
        db.add(row)
    row.value = json.dumps(value, ensure_ascii=False)
