import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, HttpUrl
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.routes.auth import admin_inbox, require_admin
from app.database.models import AdminUser, AutomationState, SourceRequest, SystemSetting
from app.database.session import get_db
from app.services.admin_security import normalize_role
from app.services.publishing_settings import PUBLISHING_SETTINGS_KEY, get_publishing_settings

router = APIRouter(prefix="/admin", tags=["Admin"], dependencies=[Depends(require_admin)])


class PublishingSettings(BaseModel):
    daily_limit: int = Field(ge=200, le=10000)
    interval_seconds: int = Field(ge=60, le=86400)


class SourceRequestBody(BaseModel):
    url: HttpUrl


@router.get("/settings")
def read_settings(db: Session = Depends(get_db)):
    values = get_publishing_settings(db)
    return {"daily_limit": values["daily_limit"], "interval_seconds": values["interval_seconds"]}


@router.put("/settings")
def update_settings(body: PublishingSettings, db: Session = Depends(get_db)):
    try:
        row = db.query(SystemSetting).filter_by(key=PUBLISHING_SETTINGS_KEY).first()
        if row is None:
            row = SystemSetting(key=PUBLISHING_SETTINGS_KEY)
            db.add(row)
        row.value = json.dumps({**get_publishing_settings(db), **body.model_dump()})
        db.query(AutomationState).update({AutomationState.interval_seconds: body.interval_seconds})
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Settings changed concurrently. Try saving again.") from exc
    return body


@router.get("/users")
def list_users(username: str = Depends(require_admin), db: Session = Depends(get_db)):
    current = db.query(AdminUser).filter_by(username=username).first()
    is_owner = normalize_role(current.role) == "OWNER"
    return [
        {
            "full_name": user.full_name, "is_self": user.username == username,
            "pending_approval": bool(user.pending_approval), "pending_setup": bool(user.gmail_login), "email_otp": bool(admin_inbox(user)),
            "id": user.id, "username": user.username, "role": normalize_role(user.role), "is_active": user.is_active,
            "email": user.email if is_owner or user.username == username else None,
        }
        for user in db.query(AdminUser).order_by(AdminUser.username).all()
        if is_owner or not user.pending_approval
    ]


def source_item(item: SourceRequest):
    return {"id": item.id, "url": item.url, "status": "Pending"}


@router.get("/source-requests")
def list_source_requests(db: Session = Depends(get_db)):
    return [source_item(item) for item in db.query(SourceRequest).order_by(SourceRequest.id.desc()).all()]


@router.post("/source-requests", status_code=201)
def add_source_request(body: SourceRequestBody, db: Session = Depends(get_db)):
    item = SourceRequest(url=str(body.url))
    db.add(item)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "This source has already been requested.") from exc
    return source_item(item)
