from smtplib import SMTPException

from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.routes.auth import require_admin
from app.config import get_settings
from app.database.models import AdminUser, AutomationState, NewsCategory
from app.database.session import get_db
from app.services.mail import smtp_configured, smtp_connection
from app.services.platform_settings import AD_SLOTS, EMAIL_EVENTS, LANGUAGES, SECTIONS, SOCIALS, Publishing, get_section, save_value
from app.services.provider_health import provider_status
from app.services.publishing_settings import PUBLISHING_SETTINGS_KEY, get_publishing_settings
from app.services.taxonomy import list_categories

router = APIRouter(tags=["Platform settings"])
admin_router = APIRouter(prefix="/admin/platform-settings", dependencies=[Depends(require_admin)])


@admin_router.get("")
def read_platform_settings(db: Session = Depends(get_db)):
    return {
        **{section: get_section(db, section) for section in SECTIONS},
        "publishing": get_publishing_settings(db),
        "categories": [{"id": row.id, "name": row.name, "daily_share": row.daily_share} for row in list_categories(db)],
        "providers": provider_status(db, masked=True),
        "smtp_configured": smtp_configured(get_settings()),
        "language_options": LANGUAGES, "social_options": SOCIALS, "ad_slots": AD_SLOTS, "email_events": EMAIL_EVENTS,
    }


@admin_router.put("/{section}")
def save_platform_settings(section: str, body: dict, username: str = Depends(require_admin), db: Session = Depends(get_db)):
    model = Publishing if section == "publishing" else SECTIONS.get(section)
    if model is None:
        raise HTTPException(404, "Settings section not found.")
    if section in {"integrations", "notifications", "ads"}:
        user = db.query(AdminUser).filter_by(username=username).first()
        if not user or (user.role or "").upper() not in {"OWNER", "SUPER_ADMIN"}:
            raise HTTPException(403, "An owner must update these settings.")
    try:
        validated = model.model_validate(body)
    except ValidationError as error:
        issue = error.errors()[0]
        label = str(issue["loc"][0]).replace("_", " ").capitalize()
        raise HTTPException(422, f"{label}: {issue['msg']}") from error
    value = validated.model_dump()
    try:
        if section == "publishing":
            rows = {row.id: row for row in db.query(NewsCategory).order_by(NewsCategory.id).with_for_update().all()}
            shares = value.pop("shares")
            if shares.keys() != rows.keys() or sum(shares.values()) != 100 or any(not 0 <= value <= 100 for value in shares.values()):
                raise HTTPException(422, "Category shares must add up to 100%.")
            for category_id, share in shares.items():
                rows[category_id].daily_share = share
            save_value(db, PUBLISHING_SETTINGS_KEY, value)
            db.query(AutomationState).update({AutomationState.interval_seconds: value["interval_seconds"]})
        else:
            save_value(db, f"platform_{section}", value)
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, "Settings changed concurrently. Refresh and save again.") from error
    return value


@admin_router.post("/smtp-test")
def test_smtp():
    settings = get_settings()
    if not smtp_configured(settings):
        raise HTTPException(503, "SMTP credentials are not configured.")
    try:
        with smtp_connection(settings) as smtp:
            status, _ = smtp.noop()
            if status != 250:
                raise SMTPException("Unexpected SMTP response")
    except (OSError, SMTPException) as error:
        raise HTTPException(502, "SMTP connection or authentication failed.") from error
    return {"message": "SMTP connection and authentication succeeded."}


@router.get("/site-settings")
def public_settings(db: Session = Depends(get_db)):
    config = {section: get_section(db, section) for section in ("general", "hero", "languages", "integrations")}
    return {**config, "ad_slots": get_section(db, "ads").slots}
