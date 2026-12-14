import secrets
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.routes.auth import begin_admin_login, require_admin, require_owner
from app.config import get_settings
from app.database.models import AdminInvitation, AdminLoginEvent, AdminUser
from app.database.session import get_db
from app.services.admin_security import normalize_role, token_hash
from app.services.platform_settings import email_address
from app.utils.timeutil import ist_iso, utcnow

router = APIRouter(tags=["Admin users"])
AdminRole = Literal["OWNER", "EDITOR", "VIEWER"]


class GmailAccount(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    email: str = Field(min_length=3, max_length=320)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value):
        address = email_address(value.lower())
        if not address.endswith("@gmail.com"):
            raise ValueError("Use an @gmail.com address for new admin accounts.")
        return address


class InvitationForm(GmailAccount):
    full_name: str = Field(default="", max_length=100)
    role: AdminRole


class AcceptInvitation(GmailAccount):
    token: str = Field(min_length=32, max_length=100)


def create_gmail_user(db, email, role="VIEWER", full_name=None):
    if len(email) > 80 or email == get_settings().ADMIN_USERNAME.lower():
        raise HTTPException(422, "Choose another Gmail address.")
    if db.query(AdminUser.id).filter(
        (func.lower(AdminUser.email) == email) | (func.lower(AdminUser.username) == email)
    ).first():
        raise HTTPException(409, "An account already uses this Gmail address.")
    user = AdminUser(username=email, email=email, gmail_login=True, role=role,
                     full_name=full_name, password_hash="!", is_active=True)
    db.add(user)
    try:
        db.flush()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, "This account already exists.") from error
    return user


@router.post("/admin/users", status_code=201, dependencies=[Depends(require_owner)])
def add_gmail_account(body: GmailAccount, db: Session = Depends(get_db)):
    user = create_gmail_user(db, body.email)
    db.query(AdminInvitation).filter_by(email=body.email, accepted_at=None, revoked_at=None).update(
        {AdminInvitation.revoked_at: utcnow()}, synchronize_session=False)
    db.commit()
    return {"id": user.id, "email": user.email, "role": user.role}


class RoleUpdate(BaseModel):
    role: AdminRole


def invitation_data(row):
    return {
        "id": row.id, "email": row.email, "role": row.role,
        "created_at": ist_iso(row.created_at), "expires_at": ist_iso(row.expires_at),
    }


@router.get("/admin/users/invites", dependencies=[Depends(require_owner)])
def list_invitations(db: Session = Depends(get_db)):
    rows = (
        db.query(AdminInvitation).filter(
            AdminInvitation.accepted_at.is_(None), AdminInvitation.revoked_at.is_(None),
            AdminInvitation.expires_at > utcnow(),
        ).order_by(AdminInvitation.id.desc()).all()
    )
    return [invitation_data(row) for row in rows]


@router.post("/admin/users/invites", status_code=201)
def invite(body: InvitationForm, response: Response, owner: str = Depends(require_owner), db: Session = Depends(get_db)):
    if db.query(AdminUser.id).filter(func.lower(AdminUser.email) == body.email).first():
        raise HTTPException(409, "An admin account already uses this email.")
    now = utcnow()
    db.query(AdminInvitation).filter_by(email=body.email, accepted_at=None, revoked_at=None).update(
        {AdminInvitation.revoked_at: now}, synchronize_session=False,
    )
    token = secrets.token_urlsafe(32)
    row = AdminInvitation(
        full_name=body.full_name, token_hash=token_hash(token), email=body.email, role=body.role,
        invited_by=owner, expires_at=now + timedelta(hours=48),
    )
    db.add(row)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return {"invite": invitation_data(row), "token": token}


@router.delete("/admin/users/invites/{invitation_id}", dependencies=[Depends(require_owner)])
def revoke_invitation(invitation_id: int, db: Session = Depends(get_db)):
    row = db.query(AdminInvitation).filter_by(id=invitation_id, revoked_at=None, accepted_at=None).with_for_update().first()
    if row is None:
        raise HTTPException(404, "Pending invitation not found.")
    row.revoked_at = utcnow()
    db.commit()
    return {"revoked": True}


@router.post("/auth/invites/accept")
def accept_invitation(body: AcceptInvitation, request: Request, response: Response, db: Session = Depends(get_db)):
    invitation = db.query(AdminInvitation).filter_by(token_hash=token_hash(body.token)).with_for_update().first()
    if not invitation or invitation.revoked_at or invitation.accepted_at or invitation.expires_at <= utcnow():
        raise HTTPException(410, "This invitation has expired, been revoked, or already been used.")
    if invitation.email.lower() != body.email or not invitation.email.lower().endswith("@gmail.com"):
        raise HTTPException(422, "Ask the owner for an invitation to an @gmail.com address.")
    user = create_gmail_user(db, invitation.email.lower(), invitation.role, invitation.full_name)
    invitation.accepted_at = utcnow()
    return begin_admin_login(db, user, response)


@router.patch("/admin/users/{user_id}/role")
def update_role(user_id: int, body: RoleUpdate, owner: str = Depends(require_owner), db: Session = Depends(get_db)):
    user = db.query(AdminUser).filter_by(id=user_id, is_active=True).with_for_update().first()
    if not user:
        raise HTTPException(404, "Active account not found.")
    if user.username == owner:
        raise HTTPException(422, "Ask another Owner to change your role.")
    if normalize_role(user.role) != body.role:
        user.role = body.role
        user.session_version = (user.session_version or 0) + 1
        db.commit()
    return {"id": user.id, "role": normalize_role(user.role)}


@router.get("/admin/users/login-history")
def login_history(username: str = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.query(AdminUser).filter_by(username=username).first()
    query = db.query(AdminLoginEvent)
    if not user or normalize_role(user.role) != "OWNER":
        query = query.filter_by(username=username)
    rows = query.order_by(AdminLoginEvent.created_at.desc(), AdminLoginEvent.id.desc()).limit(100).all()
    return [{
        "id": row.id, "username": row.username, "ip": row.ip, "user_agent": row.user_agent,
        "role": row.role, "result": row.result, "created_at": ist_iso(row.created_at),
    } for row in rows]


class StatusUpdate(BaseModel):
    is_active: bool


@router.patch("/admin/users/{user_id}/status")
def change_status(user_id: int, body: StatusUpdate, owner: str = Depends(require_owner), db: Session = Depends(get_db)):
    user = db.query(AdminUser).filter_by(id=user_id).with_for_update().first()
    if not user or user.username == owner:
        raise HTTPException(422, "Choose another team member.")
    if body.is_active:
        user.pending_approval = False
    user.is_active = body.is_active
    user.session_version = (user.session_version or 0) + 1
    db.commit()
    return {"is_active": user.is_active}
