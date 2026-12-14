import base64
import re
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from app.services.mail import send_email, smtp_configured
from cryptography.fernet import Fernet, InvalidToken
import hashlib
import hmac
import json
import logging
import secrets
import threading
import time
from datetime import datetime, timedelta
from typing import Dict, Optional, Tuple
import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from app.config import get_settings
from app.database.models import AdminLoginEvent, AdminUser, EmailLoginCode, ReaderUser, SystemSetting
from app.database.session import SessionLocal, get_db
from app.services.admin_security import (
    ROLES,
    hash_password,
    normalize_role,
    password_matches,
)
from app.utils.timeutil import utcnow

logger = logging.getLogger("kalpit.auth")

router = APIRouter(prefix="/auth", tags=["Auth"])
settings = get_settings()
SESSION_COOKIE_NAME = "kalpit_news_admin_session"
admin_bearer = HTTPBearer(auto_error=False)

AUTH_LOCKOUTS_KEY = "admin_auth_lockouts"
MAX_FAILED_ATTEMPTS = 3
LOCKOUT_SECONDS = 120
_lock = threading.Lock()
_mem_lockouts: Dict[str, Dict[str, float]] = {}


def hash_pw(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _read_lockouts() -> Dict[str, Dict[str, float]]:
    db = SessionLocal()
    try:
        row = db.query(SystemSetting).filter(SystemSetting.key == AUTH_LOCKOUTS_KEY).first()
        if row and row.value:
            return json.loads(row.value)
    except Exception:
        pass
    finally:
        db.close()
    return dict(_mem_lockouts)


def _write_lockouts(data: Dict[str, Dict[str, float]]) -> None:
    global _mem_lockouts
    now = time.time()
    cleaned = {k: v for k, v in data.items() if v.get("locked_until", 0) > now or v.get("attempts", 0) > 0}
    _mem_lockouts = cleaned
    db = SessionLocal()
    try:
        row = db.query(SystemSetting).filter(SystemSetting.key == AUTH_LOCKOUTS_KEY).first()
        if row:
            row.value = json.dumps(cleaned)
        else:
            db.add(SystemSetting(key=AUTH_LOCKOUTS_KEY, value=json.dumps(cleaned)))
        db.commit()
    except Exception:
        db.rollback()
    finally:
        db.close()


def _check_lockout(ip: str) -> int:
    with _lock:
        entry = _read_lockouts().get(ip)
        if not entry:
            return 0
        return max(0, int(entry.get("locked_until", 0) - time.time()))


def _record_fail(ip: str) -> Tuple[int, int]:
    with _lock:
        data = _read_lockouts()
        now = time.time()
        entry = data.get(ip) or {"attempts": 0, "locked_until": 0}
        if entry.get("locked_until", 0) > now:
            return 0, max(1, int(entry["locked_until"] - now))
        attempts = int(entry.get("attempts", 0)) + 1
        if attempts >= MAX_FAILED_ATTEMPTS:
            data[ip] = {"attempts": 0, "locked_until": now + LOCKOUT_SECONDS}
            _write_lockouts(data)
            return 0, LOCKOUT_SECONDS
        data[ip] = {"attempts": attempts, "locked_until": 0}
        _write_lockouts(data)
        return MAX_FAILED_ATTEMPTS - attempts, 0


def _clear_fails(ip: str) -> None:
    with _lock:
        data = _read_lockouts()
        if ip in data:
            del data[ip]
            _write_lockouts(data)


def require_admin(
    request: Request,
    creds: Optional[HTTPAuthorizationCredentials] = Depends(admin_bearer),
    db: Session = Depends(get_db),
) -> str:
    token = creds.credentials if creds else request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        raise HTTPException(status_code=401, detail="Admin authentication required.")
    try:
        claims = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM], options={"require": ["exp", "sub"]})
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=401, detail="Session expired.") from exc
    if not claims.get("sub") or claims.get("kind") != "admin":
        raise HTTPException(status_code=401, detail="Admin authentication required.")
    user = db.query(AdminUser).filter_by(username=claims["sub"], is_active=True).first()
    role = normalize_role(user.role) if user else None
    if not user or role not in ROLES or role != claims.get("role") or (user.session_version or 0) != claims.get("version"):
        raise HTTPException(status_code=401, detail="Admin authentication required.")
    if claims.get("mfa") not in {"email", "totp"}:
        raise HTTPException(401, "Two-factor authentication required.")
    if role == "VIEWER" and request.method not in {"GET", "HEAD", "OPTIONS"}:
        raise HTTPException(status_code=403, detail="Viewer accounts have read-only access.")
    return user.username


def require_owner(username: str = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.query(AdminUser).filter_by(username=username, is_active=True).first()
    if not user or normalize_role(user.role) != "OWNER":
        raise HTTPException(403, "An Owner is required.")
    return username


class StartAdminLogin(BaseModel):
    new_user: bool = False
    identifier: str = Field(min_length=1, max_length=320)


class LoginRequest(BaseModel):
    verification_token: str = Field(min_length=32, max_length=2048)
    full_name: str = Field(default="", max_length=100)
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(max_length=256)


class ContactRequest(BaseModel):
    email: str
    message: str = ""


class SendCodeRequest(BaseModel):
    email: str


class VerifyCodeRequest(BaseModel):
    email: str
    code: str


class GoogleLoginRequest(BaseModel):
    credential: str


@router.get("/lockout-status")
def lockout_status(request: Request):
    rem = _check_lockout(_client_ip(request))
    return {"locked": rem > 0, "retry_after": rem, "max_attempts": MAX_FAILED_ATTEMPTS}


def _cipher(purpose):
    key = hmac.digest(settings.JWT_SECRET_KEY.encode(), purpose, "sha256")
    return Fernet(base64.urlsafe_b64encode(key))


def admin_inbox(user):
    if user.email:
        return user.email
    if user.username == settings.ADMIN_USERNAME and normalize_role(user.role) == "OWNER":
        return settings.SMTP_USER
    return None


class EmailVerification(BaseModel):
    challenge_token: str = Field(max_length=2048)
    code: str = Field(pattern=r"^[0-9]{6}$")


def _token(user, purpose):
    payload = [user.id, user.session_version or 0, user.admin_challenge, admin_inbox(user), bool(user.gmail_login)]
    return _cipher(purpose).encrypt(json.dumps(payload).encode()).decode()


def _load_user(db, token, purpose):
    expired = HTTPException(401, "Verification expired. Start again.")
    try:
        uid, version, nonce, inbox, setup = json.loads(_cipher(purpose).decrypt(token.encode(), ttl=300))
    except InvalidToken:
        raise expired
    if not isinstance(uid, int):
        raise expired
    # Serialize verification and consumption, including on SQLite.
    db.query(AdminUser).filter_by(id=uid).update(
        {AdminUser.admin_challenge: AdminUser.admin_challenge}, synchronize_session=False)
    user = db.get(AdminUser, uid)
    if (not user or not user.is_active or normalize_role(user.role) not in ROLES
            or (user.session_version or 0) != version or not nonce
            or user.admin_challenge != nonce or inbox != admin_inbox(user)
            or setup != bool(user.gmail_login)):
        raise expired
    return user


def email_digest(user, code):
    return hmac.new(settings.JWT_SECRET_KEY.encode(),
                    f"admin-email:{user.admin_challenge}:{code}".encode(), "sha256").hexdigest()


def begin_admin_login(db, user, response):
    response.headers["Cache-Control"] = "no-store"
    if not smtp_configured(settings):
        raise HTTPException(503, "Email verification is unavailable. Contact the owner.")
    # Do not expose membership or roles before a mailbox has been verified.
    if (
            not user or not user.is_active or not admin_inbox(user) or normalize_role(user.role) not in ROLES):
        return {"challenge_token": _cipher(b"admin-email-v3").encrypt(json.dumps(
            [-1, 0, secrets.token_hex(24), "", False]).encode()).decode()}
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A request is already in progress. Please retry.") from exc
    db.query(AdminUser).filter_by(id=user.id).update(
        {AdminUser.admin_challenge: AdminUser.admin_challenge}, synchronize_session=False)
    db.refresh(user)
    now = utcnow()
    if user.admin_otp_sent and now - user.admin_otp_sent < timedelta(seconds=60):
        if user.admin_otp_digest:
            return {"challenge_token": _token(user, b"admin-email-v3"), "already_sent": True,
                    "retry_after": 60 - int((now - user.admin_otp_sent).total_seconds())}
        wait = 60 - int((now - user.admin_otp_sent).total_seconds())
        raise HTTPException(429, f"Request a new code in {wait} seconds.", headers={"Retry-After": str(wait)})
    code = f"{secrets.randbelow(1_000_000):06d}"
    user.admin_challenge = secrets.token_hex(24)
    user.admin_otp_sent = now
    user.admin_otp_attempts = 0
    # Reserve the send window, but only allow verification after SMTP accepts the message.
    user.admin_otp_digest = None
    digest = email_digest(user, code)
    nonce = user.admin_challenge
    uid = user.id
    token = _token(user, b"admin-email-v3")
    inbox = admin_inbox(user)
    db.commit()
    try:
        send_email(inbox, "Kalpit News admin verification",
                   f"Your Kalpit News admin code is {code}. It expires in five minutes. "
                   "Never share this code. If you did not request it, ignore this message.")
    except (OSError, RuntimeError, ValueError):
        db.query(AdminUser).filter_by(id=uid, admin_challenge=nonce).update(
            {AdminUser.admin_otp_digest: None, AdminUser.admin_otp_sent: None})
        db.commit()
        raise HTTPException(503, "Could not send the email. Please try again.")
    target = db.query(AdminUser).filter_by(id=uid, admin_challenge=nonce)
    target = target.filter_by(is_active=True)
    if not target.update(
            {AdminUser.admin_otp_digest: digest}, synchronize_session=False):
        raise HTTPException(409, "Sign-in changed. Request a new code.")
    db.commit()
    return {"challenge_token": token, "already_sent": False, "retry_after": 60}


@router.post("/admin-email/send")
def start_admin_login(body: StartAdminLogin, request: Request, response: Response, db: Session = Depends(get_db)):
    wait = _check_lockout(_client_ip(request))
    if wait:
        raise HTTPException(429, f"Try again in {wait} seconds.", headers={"Retry-After": str(wait)})
    value = body.identifier.strip().lower()
    if not value:
        raise HTTPException(422, "Enter your name or email.")
    if body.new_user or "@" in value:
        user = db.query(AdminUser).filter(
            AdminUser.is_active.is_(True), func.lower(AdminUser.email) == value).first()
        if not user or (body.new_user and not user.gmail_login):
            raise HTTPException(403, "Only approved team members can sign in. Contact the owner for access.")
    elif value == settings.ADMIN_USERNAME.lower():
        user = db.query(AdminUser).filter_by(username=settings.ADMIN_USERNAME).first()
        if not user:
            user = AdminUser(username=settings.ADMIN_USERNAME, role="OWNER", is_active=True,
                             password_hash=hash_password(settings.ADMIN_PASSWORD))
            db.add(user)
    else:
        users = db.query(AdminUser).filter(AdminUser.is_active.is_(True),
            or_(AdminUser.gmail_login.is_(False), AdminUser.gmail_login.is_(None)))
        user = users.filter(func.lower(AdminUser.username) == value).first()
        if not user:
            matches = users.filter(func.lower(AdminUser.full_name) == value).limit(2).all()
            user = matches[0] if len(matches) == 1 else None
    return begin_admin_login(db, user, response)


@router.post("/admin-email/verify")
def verify_admin_email(body: EmailVerification, request: Request, response: Response, db: Session = Depends(get_db)):
    user = _load_user(db, body.challenge_token, b"admin-email-v3")
    if (not user.admin_otp_digest or not user.admin_otp_sent
            or utcnow() - user.admin_otp_sent >= timedelta(minutes=5)):
        raise HTTPException(401, "Request a new email code.")
    if not hmac.compare_digest(user.admin_otp_digest, email_digest(user, body.code)):
        user.admin_otp_attempts += 1
        if user.admin_otp_attempts >= 5:
            user.admin_otp_digest = None
        record_login(db, request, user.username, "email_rejected", user.role)
        db.commit()
        raise HTTPException(401, "Incorrect email code. Request a new code after five attempts.")
    user.admin_otp_digest = None
    user.admin_otp_attempts = 0
    user.admin_challenge = secrets.token_hex(24)
    result = {"verification_token": _token(user, b"admin-credentials-v3"),
              "new_user": bool(user.gmail_login), "full_name": user.full_name or "",
              "email": admin_inbox(user)}
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return result


@router.post("/login")
def login(req: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    ip = _client_ip(request)
    wait = _check_lockout(ip)
    if wait:
        raise HTTPException(429, f"Try again in {wait} seconds.", headers={"Retry-After": str(wait)})
    user = _load_user(db, req.verification_token, b"admin-credentials-v3")
    username = req.username.strip()
    if user.gmail_login:
        name = " ".join(req.full_name.split())
        if not name or not re.fullmatch(r"[a-zA-Z0-9._-]{3,80}", username):
            raise HTTPException(422, "Enter your full name and a username of 3 to 80 letters, numbers, dots, hyphens or underscores.")
        if len(req.password) < 12 or not req.password.strip():
            raise HTTPException(422, "Choose a password of at least 12 characters.")
        if (username.lower() == settings.ADMIN_USERNAME.lower() or db.query(AdminUser.id).filter(
                func.lower(AdminUser.username) == username.lower()).first()):
            raise HTTPException(409, "That username is already taken.")
        user.full_name = name
        user.username = username
        user.password_hash = hash_password(req.password)
        user.gmail_login = False
        user.session_version = (user.session_version or 0) + 1
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise HTTPException(409, "That username is already taken.") from exc
    else:
        owner_ok = (user.username == settings.ADMIN_USERNAME and normalize_role(user.role) == "OWNER"
                    and hmac.compare_digest(req.password.encode(), settings.ADMIN_PASSWORD.encode()))
        if username != user.username or not (owner_ok or password_matches(req.password, user.password_hash)):
            user.admin_otp_attempts += 1
            if user.admin_otp_attempts >= 3:
                user.admin_challenge = None
            record_login(db, request, user.username, "password_rejected", user.role)
            db.commit()
            left, seconds = _record_fail(ip)
            if seconds:
                raise HTTPException(429, "Too many attempts. Start again in two minutes.", headers={"Retry-After": str(seconds)})
            raise HTTPException(401, f"Invalid credentials ({left} attempts remaining).")
        if owner_ok or not user.password_hash.startswith("pbkdf2_sha256$"):
            user.password_hash = hash_password(req.password)
    session = admin_session(db, user, request, response, method="email")
    _clear_fails(ip)
    return session


def record_login(db, request, username, result, role=None):
    db.add(AdminLoginEvent(
        username=username, role=normalize_role(role) or None, result=result, ip=_client_ip(request)[:80],
        user_agent=request.headers.get("user-agent", "")[:255],
    ))


def admin_session(db, user, request, response, *, method):
    user.admin_challenge = None
    user.admin_otp_sent = None
    user.admin_otp_digest = None
    role = normalize_role(user.role)
    exp = utcnow() + timedelta(minutes=settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES)
    token = jwt.encode({
        "sub": user.username, "role": role, "exp": exp, "kind": "admin", "mfa": method,
        "version": user.session_version or 0,
    }, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    record_login(db, request, user.username, "otp_password_success", role)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        secure=settings.cookie_secure_flag,
        samesite=settings.COOKIE_SAMESITE,
        max_age=settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    return {"access_token": token, "token_type": "bearer", "username": user.username, "role": role}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
    return {"status": "logged_out"}


@router.get("/google/config")
def google_config():
    return {"client_id": settings.GOOGLE_CLIENT_ID or ""}


@router.post("/google")
def google_login(req: GoogleLoginRequest, response: Response, db: Session = Depends(get_db)):
    if not settings.GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=503, detail="Google sign-in is not configured yet.")
    from google.auth.transport import requests as g_req
    from google.oauth2 import id_token
    try:
        claims = id_token.verify_oauth2_token(req.credential, g_req.Request(), settings.GOOGLE_CLIENT_ID)
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Google token could not be verified.") from exc
    email = (claims.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=401, detail="Verified email required.")
    user = db.query(ReaderUser).filter(ReaderUser.email == email).first()
    if not user:
        user = ReaderUser(email=email, name=claims.get("name"), google_sub=claims.get("sub"))
        db.add(user)
        db.commit()
        db.refresh(user)
    tok = jwt.encode({"sub": user.email, "role": "READER", "exp": datetime.utcnow() + timedelta(days=30)}, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    response.set_cookie("kalpit_reader_session", tok, httponly=True, samesite=settings.COOKIE_SAMESITE, max_age=30 * 86400, path="/")
    return {"user": {"id": user.id, "email": user.email, "name": user.name}}


@router.post("/email/send-code")
def send_email_code(req: SendCodeRequest, db: Session = Depends(get_db)):
    email = req.email.strip().lower()
    code = f"{secrets.randbelow(1_000_000):06d}"
    digest = hashlib.sha256(f"{email}:{code}".encode()).hexdigest()
    rec = db.query(EmailLoginCode).filter(EmailLoginCode.email == email).first()
    now = datetime.utcnow()
    if rec:
        rec.code_hash, rec.expires_at, rec.attempts, rec.created_at = digest, now + timedelta(minutes=10), 0, now
    else:
        db.add(EmailLoginCode(email=email, code_hash=digest, expires_at=now + timedelta(minutes=10), attempts=0, created_at=now))
    db.commit()
    return {"status": "code_sent"}


@router.post("/email/verify-code")
def verify_email_code(req: VerifyCodeRequest, response: Response, db: Session = Depends(get_db)):
    email = req.email.strip().lower()
    rec = db.query(EmailLoginCode).filter(EmailLoginCode.email == email).first()
    supplied = hashlib.sha256(f"{email}:{req.code.strip()}".encode()).hexdigest()
    if not rec or rec.expires_at < datetime.utcnow() or not hmac.compare_digest(rec.code_hash, supplied):
        raise HTTPException(status_code=401, detail="Invalid or expired code.")
    db.delete(rec)
    user = db.query(ReaderUser).filter(ReaderUser.email == email).first()
    if not user:
        user = ReaderUser(email=email)
        db.add(user)
    db.commit()
    db.refresh(user)
    tok = jwt.encode({"sub": user.email, "role": "READER", "exp": datetime.utcnow() + timedelta(days=30)}, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    response.set_cookie("kalpit_reader_session", tok, httponly=True, samesite=settings.COOKIE_SAMESITE, max_age=30 * 86400, path="/")
    return {"user": {"id": user.id, "email": user.email, "name": user.name}}


@router.get("/reader/me")
def reader_me(request: Request, response: Response, db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    tok = request.cookies.get("kalpit_reader_session")
    if not tok:
        return {"user": None}
    try:
        claims = jwt.decode(tok, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
    except jwt.PyJWTError:
        claims = {}
    if claims.get("role") == "READER" and claims.get("sub"):
        user = db.query(ReaderUser).filter(ReaderUser.email == claims["sub"]).first()
        if user:
            return {"user": {"id": user.id, "email": user.email, "name": user.name}}
    response.delete_cookie("kalpit_reader_session", path="/")
    return {"user": None}


@router.post("/reader/logout")
def reader_logout(response: Response):
    response.delete_cookie("kalpit_reader_session", path="/")
    return {"status": "logged_out"}


@router.post("/contact")
def footer_contact(req: ContactRequest, db: Session = Depends(get_db)):
    from app.services.newsletter_service import subscribe_email

    try:
        return subscribe_email(db, req.email)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
