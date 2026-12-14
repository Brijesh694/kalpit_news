import html
import logging
import re
import secrets
import smtplib
import threading
from datetime import timedelta
from typing import Iterable, Optional

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database.models import NewsArticle, NewsletterSubscriber
from app.database.session import SessionLocal
from app.services.mail import send_bulk_emails, send_email, smtp_configured
from app.services.platform_settings import get_section
from app.utils.timeutil import ist_iso, utcnow

logger = logging.getLogger("kalpit.newsletter")

EMAIL_RE = re.compile(r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$")


def normalize_email(raw_email: str) -> str:
    """Validate and normalize an email address for newsletter subscriptions."""
    email = (raw_email or "").strip().lower()
    if not email or len(email) > 320 or not EMAIL_RE.match(email):
        raise ValueError("Please enter a valid email address.")
    return email


def latest_published_headlines(db: Session, limit: int = 5) -> list[NewsArticle]:
    """Return the most recent published, non-deleted articles."""
    return (
        db.query(NewsArticle)
        .filter(NewsArticle.status == "PUBLISHED", NewsArticle.deleted_at.is_(None))
        .order_by(NewsArticle.published_at.desc(), NewsArticle.id.desc())
        .limit(limit)
        .all()
    )


def _site_branding(db: Session) -> tuple[str, str]:
    settings = get_settings()
    site_name = settings.APP_NAME
    try:
        site_name = get_section(db, "general").site_name or site_name
    except Exception:
        pass
    return site_name, settings.SITE_URL.rstrip("/")


def _format_headline_email(
    subscriber: NewsletterSubscriber,
    articles: list[NewsArticle],
    site_name: str,
    site_url: str,
    *,
    is_welcome: bool,
) -> tuple[str, str, str]:
    """Build (subject, plain_text, html_body) for welcome or headline alert emails."""
    unsubscribe_url = f"{site_url}/api/v1/newsletter/unsubscribe?token={subscriber.unsubscribe_token}"
    if is_welcome:
        subject = f"Thanks for subscribing to {site_name} — Latest News Headlines"
        intro_text = (
            f"Thanks for subscribing to {site_name}!\n\n"
            "You will now receive our latest news headlines directly in your inbox.\n"
        )
        intro_html = (
            f"<h2 style=\"margin:0 0 8px;color:#0C399C;\">Thanks for subscribing to {html.escape(site_name)}!</h2>"
            "<p style=\"margin:0 0 16px;color:#374151;\">"
            "You're on the list for factual dispatches and the latest news headlines."
            "</p>"
        )
    elif len(articles) == 1:
        subject = f"{site_name}: {articles[0].title[:120]}"
        intro_text = f"Latest headline from {site_name}:\n"
        intro_html = (
            f"<h2 style=\"margin:0 0 12px;color:#0C399C;\">Latest News from {html.escape(site_name)}</h2>"
        )
    else:
        subject = f"{site_name}: Latest News Headlines ({len(articles)} stories)"
        intro_text = f"Here are the latest news headlines from {site_name}:\n"
        intro_html = (
            f"<h2 style=\"margin:0 0 12px;color:#0C399C;\">Latest News Headlines from {html.escape(site_name)}</h2>"
        )

    plain_lines = [intro_text]
    html_items = []
    if articles:
        if is_welcome:
            plain_lines.append("Latest News Headlines:")
            html_items.append("<h3 style=\"margin:16px 0 10px;color:#111827;\">Latest News Headlines</h3>")
        for idx, art in enumerate(articles, 1):
            article_url = f"{site_url}/news/{art.slug}"
            summary = (art.summary or "").strip()
            category = (art.category or "News").strip()
            published = ist_iso(art.published_at) or ""
            plain_lines.append(f"{idx}. [{category}] {art.title}")
            if summary:
                plain_lines.append(f"   {summary}")
            plain_lines.append(f"   Read more: {article_url}\n")

            meta = f"{html.escape(category)}" + (f" · {html.escape(published)}" if published else "")
            html_items.append(
                "<div style=\"padding:12px 0;border-bottom:1px solid #E5E7EB;\">"
                f"<div style=\"font-size:11px;font-weight:700;text-transform:uppercase;color:#0C399C;\">{meta}</div>"
                f"<a href=\"{html.escape(article_url)}\" style=\"display:inline-block;margin:4px 0;font-size:16px;font-weight:700;color:#111827;text-decoration:none;\">"
                f"{html.escape(art.title)}</a>"
                + (f"<p style=\"margin:4px 0 0;font-size:13px;color:#4B5563;line-height:1.5;\">{html.escape(summary)}</p>" if summary else "")
                + "</div>"
            )
    else:
        plain_lines.append("No published headlines are available yet — we will send updates as soon as new stories go live.\n")
        html_items.append(
            "<p style=\"color:#4B5563;\">No published headlines are available yet — we will send updates as soon as new stories go live.</p>"
        )

    plain_lines.append(f"---\nTo unsubscribe, visit: {unsubscribe_url}\n")
    html_body = (
        "<div style=\"font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#FFFFFF;color:#111827;\">"
        f"{intro_html}"
        f"{''.join(html_items)}"
        "<p style=\"margin:20px 0 0;font-size:12px;color:#6B7280;\">"
        f"Receiving updates from {html.escape(site_name)}. "
        f"<a href=\"{html.escape(unsubscribe_url)}\" style=\"color:#0C399C;\">Unsubscribe</a>"
        "</p></div>"
    )
    return subject, "\n".join(plain_lines), html_body


def subscribe_email(db: Session, raw_email: str) -> dict:
    """Register or reactivate a subscriber and deliver a welcome + latest headlines email."""
    email = normalize_email(raw_email)
    now = utcnow()
    sub = db.query(NewsletterSubscriber).filter(NewsletterSubscriber.email == email).first()

    if sub and sub.is_active:
        return _send_welcome(db, sub)

    if sub:
        sub.is_active = True
        sub.unsubscribed_at = None
        sub.subscribed_at = now
        if not sub.unsubscribe_token:
            sub.unsubscribe_token = secrets.token_urlsafe(32)
    else:
        sub = NewsletterSubscriber(
            email=email,
            is_active=True,
            unsubscribe_token=secrets.token_urlsafe(32),
            subscribed_at=now,
        )
        db.add(sub)
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            sub = db.query(NewsletterSubscriber).filter(NewsletterSubscriber.email == email).first()
            if sub and sub.is_active:
                return _send_welcome(db, sub)
            if not sub:
                raise
            sub.is_active = True
            sub.unsubscribed_at = None
            sub.subscribed_at = now

    db.commit()
    return _send_welcome(db, sub, new_signup=True)


_welcome_lock = threading.Lock()
_welcome_pending = set()


def _send_welcome(db, sub, new_signup=False):
    result = dict(status="subscribed" if new_signup else "already_subscribed",
                  email=sub.email, email_sent=False, headlines_included=0)
    settings = get_settings()
    if not smtp_configured(settings):
        return {**result, "message": "You're subscribed, but email delivery is currently unavailable. No email was sent."}

    # Retry missed welcomes without sending duplicates on repeated clicks.
    key = sub.id
    with _welcome_lock:
        if key in _welcome_pending:
            return {**result, "message": "Your welcome email is already being sent."}
        _welcome_pending.add(key)
    try:
        db.refresh(sub)
        if not sub.is_active:
            return {**result, "message": "Subscription inactive. Please subscribe again."}
        if sub.welcome_sent_at and sub.welcome_sent_at >= sub.subscribed_at:
            return {**result, "message": "You're already subscribed. Your welcome email was sent earlier. Check your spam folder."}
        return _deliver_welcome(db, sub, settings, result)
    finally:
        with _welcome_lock:
            _welcome_pending.discard(key)


def _deliver_welcome(db, sub, settings, result):
    articles = latest_published_headlines(db, limit=5)
    site_name, site_url = _site_branding(db)
    subject, plain_body, html_body = _format_headline_email(
        sub, articles, site_name, site_url, is_welcome=True,
    )
    try:
        send_email(sub.email, subject, plain_body, html_body=html_body, settings=settings)
        sent_at = utcnow()
        sub.welcome_sent_at = sent_at
        sub.last_sent_at = sent_at
        if articles:
            sub.last_article_id = articles[0].id
        db.commit()
        return {
            **result,
            "email_sent": True,
            "headlines_included": len(articles),
            "message": "Thanks for subscribing! Welcome message and latest headlines sent to your email.",
        }
    except (OSError, smtplib.SMTPException):
        logger.warning("Failed to send welcome email to %s", sub.email)
        return {
            **result,
            "email_sent": False,
            "headlines_included": len(articles),
            "message": "You're subscribed, but delivery failed. Submit your email again to retry.",
        }


def unsubscribe_by_token(db: Session, token: str) -> Optional[str]:
    """Unsubscribe a reader by their unique token. Returns the email if found."""
    clean = (token or "").strip()
    if not clean:
        return None
    sub = db.query(NewsletterSubscriber).filter(NewsletterSubscriber.unsubscribe_token == clean).first()
    if not sub:
        return None
    if sub.is_active:
        sub.is_active = False
        sub.unsubscribed_at = utcnow()
        db.commit()
    return sub.email


def broadcast_latest_headlines(
    db: Session,
    *,
    article_ids: Optional[Iterable[int]] = None,
    limit: int = 5,
    respect_cooldown: bool = False,
) -> dict:
    """Send latest news headlines to all active subscribers, handling multiple recipients safely."""
    settings = get_settings()
    if not smtp_configured(settings):
        return {"recipients": 0, "sent": 0, "failed": 0, "skipped": 0, "smtp_configured": False}

    subscribers = (
        db.query(NewsletterSubscriber)
        .filter(NewsletterSubscriber.is_active.is_(True))
        .order_by(NewsletterSubscriber.id)
        .all()
    )
    if not subscribers:
        return {"recipients": 0, "sent": 0, "failed": 0, "skipped": 0, "smtp_configured": True}

    ids = [int(aid) for aid in article_ids] if article_ids else []
    if ids:
        articles = (
            db.query(NewsArticle)
            .filter(NewsArticle.id.in_(ids), NewsArticle.status == "PUBLISHED", NewsArticle.deleted_at.is_(None))
            .order_by(NewsArticle.published_at.desc(), NewsArticle.id.desc())
            .all()
        )
    else:
        articles = latest_published_headlines(db, limit=limit)

    if not articles:
        return {"recipients": len(subscribers), "sent": 0, "failed": 0, "skipped": len(subscribers), "smtp_configured": True}

    site_name, site_url = _site_branding(db)
    now = utcnow()
    cooldown = timedelta(minutes=max(0, settings.NEWSLETTER_COOLDOWN_MINUTES)) if respect_cooldown else timedelta(0)

    items = []
    sub_by_email: dict[str, tuple[NewsletterSubscriber, int]] = {}
    skipped = 0
    for sub in subscribers:
        if respect_cooldown and sub.last_sent_at and (now - sub.last_sent_at) < cooldown:
            skipped += 1
            continue
        target_articles = [art for art in articles if art.id != sub.last_article_id] if ids else articles
        if not target_articles:
            skipped += 1
            continue
        subject, plain_body, html_body = _format_headline_email(
            sub, target_articles, site_name, site_url, is_welcome=False,
        )
        items.append((sub.email, subject, plain_body, html_body))
        sub_by_email[sub.email] = (sub, target_articles[0].id)

    if not items:
        return {"recipients": len(subscribers), "sent": 0, "failed": 0, "skipped": skipped, "smtp_configured": True}

    result = send_bulk_emails(items, settings=settings)
    sent_at = utcnow()
    for recipient in result["sent"]:
        sub, top_article_id = sub_by_email[recipient]
        sub.last_sent_at = sent_at
        sub.last_article_id = top_article_id
    if result["sent"]:
        db.commit()

    return {
        "recipients": len(subscribers),
        "sent": len(result["sent"]),
        "failed": len(result["failed"]),
        "skipped": skipped,
        "smtp_configured": True,
    }


def notify_subscribers_async(
    article_ids: Optional[Iterable[int]] = None,
    *,
    respect_cooldown: bool = True,
) -> None:
    """Dispatch a background multi-subscriber headline broadcast when new articles are published."""
    settings = get_settings()
    if settings.APP_ENV == "testing" or not settings.NEWSLETTER_AUTO_SEND_ON_PUBLISH:
        return
    if not smtp_configured(settings):
        return
    ids = [int(aid) for aid in article_ids] if article_ids else []

    def _run() -> None:
        db = SessionLocal()
        try:
            summary = broadcast_latest_headlines(db, article_ids=ids or None, respect_cooldown=respect_cooldown)
            if summary["sent"] or summary["failed"]:
                logger.info(
                    "Newsletter broadcast finished: sent=%s failed=%s skipped=%s",
                    summary["sent"], summary["failed"], summary["skipped"],
                )
        except Exception:
            logger.exception("Background newsletter broadcast failed")
        finally:
            db.close()

    threading.Thread(target=_run, daemon=True).start()
