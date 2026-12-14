import html

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.routes.auth import require_admin
from app.config import get_settings
from app.database.models import NewsletterSubscriber
from app.database.session import get_db
from app.services.mail import smtp_configured
from app.services.newsletter_service import (
    broadcast_latest_headlines,
    subscribe_email,
    unsubscribe_by_token,
)
from app.utils.timeutil import ist_iso

router = APIRouter(tags=["Newsletter"])


class SubscribeRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)


class BroadcastRequest(BaseModel):
    limit: int = Field(default=5, ge=1, le=20)


@router.post("/newsletter/subscribe")
def subscribe_newsletter(req: SubscribeRequest, db: Session = Depends(get_db)):
    try:
        return subscribe_email(db, req.email)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/newsletter/unsubscribe", response_class=HTMLResponse, include_in_schema=False)
def unsubscribe_newsletter(token: str = Query(..., min_length=8), db: Session = Depends(get_db)):
    email = unsubscribe_by_token(db, token)
    if not email:
        return HTMLResponse(
            "<html><body style='font-family:Arial,sans-serif;max-width:520px;margin:48px auto;padding:24px;'>"
            "<h2>Invalid or expired unsubscribe link</h2>"
            "<p>We could not find an active subscription matching this link.</p>"
            "</body></html>",
            status_code=404,
        )
    return HTMLResponse(
        "<html><body style='font-family:Arial,sans-serif;max-width:520px;margin:48px auto;padding:24px;'>"
        "<h2>Unsubscribed from Kalpit News</h2>"
        f"<p><strong>{html.escape(email)}</strong> has been unsubscribed from future headline emails.</p>"
        "</body></html>"
    )


@router.get("/admin/newsletter/subscribers", dependencies=[Depends(require_admin)])
def list_subscribers(db: Session = Depends(get_db)):
    rows = db.query(NewsletterSubscriber).order_by(NewsletterSubscriber.subscribed_at.desc(), NewsletterSubscriber.id.desc()).all()
    active_count = sum(1 for row in rows if row.is_active)
    return {
        "total": len(rows),
        "active": active_count,
        "smtp_configured": smtp_configured(get_settings()),
        "subscribers": [
            {
                "id": row.id,
                "email": row.email,
                "is_active": row.is_active,
                "subscribed_at": ist_iso(row.subscribed_at),
                "unsubscribed_at": ist_iso(row.unsubscribed_at),
                "welcome_sent_at": ist_iso(row.welcome_sent_at),
                "last_sent_at": ist_iso(row.last_sent_at),
                "last_article_id": row.last_article_id,
            }
            for row in rows
        ],
    }


@router.post("/admin/newsletter/send-latest", dependencies=[Depends(require_admin)])
def send_latest_newsletter(req: BroadcastRequest | None = None, db: Session = Depends(get_db)):
    limit = req.limit if req else 5
    result = broadcast_latest_headlines(db, limit=limit, respect_cooldown=False)
    if not result.get("smtp_configured"):
        raise HTTPException(status_code=503, detail="SMTP is not configured. Add SMTP_HOST, SMTP_USER, and SMTP_PASS to .env.")
    return result
