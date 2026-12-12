import smtplib
from urllib.parse import urlsplit

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.routes.auth import require_admin
from app.config import get_settings
from app.database.models import AdminUser, ArticleSourceReference, ArticleSourceRequest, NewsArticle
from app.database.session import get_db
from app.services.mail import send_plain_email, smtp_configured
from app.services.platform_notifications import notify
from app.utils.timeutil import ist_iso

router = APIRouter(tags=["Article source requests"])


class ReaderSourceRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    article_code: str = Field(min_length=1, max_length=40)
    email: str = Field(max_length=320, pattern=r"^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$")


class RejectSourceRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    reason: str = Field(min_length=1, max_length=1000)


class SourceEmail(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    subject: str = Field(min_length=1, max_length=250, pattern=r"^[^\r\n]+$")
    message: str = Field(min_length=1, max_length=12000)


def article_sources(article, references):
    if not article:
        return []
    sources = []
    seen = set()
    for url, label in [
        (article.source_url, "Original recorded source"),
        *((row.url, row.label) for row in references),
    ]:
        if not url or url in seen:
            continue
        try:
            parsed = urlsplit(url)
        except ValueError:
            continue
        if parsed.scheme in {"https", "http"} and parsed.hostname and not parsed.username and not parsed.password:
            sources.append({"url": url, "label": label, "host": parsed.hostname})
            seen.add(url)
    return sources


def source_email(article, sources):
    if not article or not sources:
        return None
    links = "\n\n".join(f"{source['label']}:\n{source['url']}" for source in sources)
    return {
        "subject": f"Kalpit News sources for {article.article_code}",
        "message": f"Hello,\n\nThank you for requesting the sources for “{article.title}”.\n\n{links}\n\nKalpit News Desk",
    }


def serialize_request(item: ArticleSourceRequest, article: NewsArticle | None, references=()):
    sources = article_sources(article, references)
    settings = get_settings()
    return {
        "id": item.id,
        "email": item.email,
        "requester_name": item.requester_name,
        "url": item.request_url,
        "notes": item.notes,
        "article_code": item.article_code,
        "article_title": article.title if article else None,
        "article_slug": article.slug if article and article.status == "PUBLISHED" and not article.deleted_at else None,
        "article_category": article.category if article else None,
        "article_summary": article.summary if article else None,
        "article_published_at": ist_iso(article.published_at) if article else None,
        "source_url": article.source_url if article else None,
        "sources": sources,
        "email_template": source_email(article, sources),
        "email_delivery_available": bool(settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASS),
        "request_kind": item.request_kind or "reader",
        "status": item.status,
        "rejection_reason": item.rejection_reason,
        "created_at": ist_iso(item.created_at),
    }


@router.post("/source-requests", status_code=201)
def submit_request(body: ReaderSourceRequest, background: BackgroundTasks, db: Session = Depends(get_db)):
    article = db.query(NewsArticle).filter(
        func.lower(NewsArticle.article_code) == body.article_code.lower(),
        NewsArticle.status == "PUBLISHED",
    ).first()
    if article is None:
        raise HTTPException(404, "No published article matches that code.")
    item = ArticleSourceRequest(article_code=article.article_code, email=body.email)
    db.add(item)
    db.commit()
    background.add_task(notify, "source_request", f"Article: {item.article_code}\nRequester: {item.email}", key=str(item.id))
    return {"status": "received"}


@router.get("/admin/article-source-requests", dependencies=[Depends(require_admin)])
def list_inbox(db: Session = Depends(get_db)):
    rows = (
        db.query(ArticleSourceRequest, NewsArticle)
        .outerjoin(NewsArticle, NewsArticle.article_code == ArticleSourceRequest.article_code)
        .order_by(ArticleSourceRequest.id.desc())
        .all()
    )
    ids = {article.id for _, article in rows if article}
    references = {}
    if ids:
        for row in db.query(ArticleSourceReference).filter(ArticleSourceReference.article_id.in_(ids)).order_by(ArticleSourceReference.id):
            references.setdefault(row.article_id, []).append(row)
    return [serialize_request(item, article, references.get(article.id, []) if article else []) for item, article in rows]


def pending_request(db: Session, request_id: int):
    item = db.query(ArticleSourceRequest).filter_by(id=request_id).with_for_update().first()
    if item is None:
        raise HTTPException(404, "Source request not found.")
    if item.status != "Pending":
        raise HTTPException(409, "This source request has already been resolved.")
    article = db.query(NewsArticle).filter_by(article_code=item.article_code).first()
    return item, article


def require_source_editor(username: str = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.query(AdminUser).filter_by(username=username).first()
    if not user or user.role.upper() not in {"SUPER_ADMIN", "OWNER", "EDITOR"}:
        raise HTTPException(403, "An owner or editor must resolve source requests.")


class StaffSourceRequest(ReaderSourceRequest):
    article_code: str = Field(default="", max_length=40)
    requester_name: str = Field(default="", max_length=160)
    url: str = Field(default="", max_length=2048, pattern=r"^$|^https?://[^\s/]+")
    notes: str = Field(default="", max_length=4000)


@router.post("/admin/article-source-requests", status_code=201, dependencies=[Depends(require_source_editor)])
def log_request(body: StaffSourceRequest, db: Session = Depends(get_db)):
    article = None
    references = []
    if body.article_code:
        article = db.query(NewsArticle).filter_by(article_code=body.article_code).first()
        if not article:
            raise HTTPException(404, "Article not found.")
        references = db.query(ArticleSourceReference).filter_by(article_id=article.id).all()
    elif not (body.url or body.notes):
        raise HTTPException(422, "Select an article or provide a URL or request details.")
    item = ArticleSourceRequest(
        article_code=body.article_code, email=body.email, request_kind="staff",
        requester_name=body.requester_name, request_url=body.url, notes=body.notes,
    )
    db.add(item)
    db.commit()
    return serialize_request(item, article, references)


@router.post("/admin/article-source-requests/{request_id}/send", dependencies=[Depends(require_source_editor)])
def send_sources(request_id: int, body: SourceEmail | None = None, db: Session = Depends(get_db)):
    item, article = pending_request(db, request_id)
    references = db.query(ArticleSourceReference).filter_by(article_id=article.id).order_by(ArticleSourceReference.id).all() if article else []
    sources = article_sources(article, references)
    template = source_email(article, sources)
    if not template:
        raise HTTPException(409, "This article has no stored source URL.")
    if body and not any(source["url"] in body.message for source in sources):
        raise HTTPException(422, "Keep at least one stored source link in the email.")
    settings = get_settings()
    if not smtp_configured(settings):
        raise HTTPException(503, "SMTP is not configured. The request is still pending.")

    try:
        send_plain_email(item.email, body.subject if body else template["subject"], body.message if body else template["message"], settings)
    except (OSError, smtplib.SMTPException) as exc:
        raise HTTPException(502, "Email delivery failed. The request is still pending.") from exc
    item.status = "Sent"
    db.commit()
    return serialize_request(item, article, references)


@router.post("/admin/article-source-requests/{request_id}/reject", dependencies=[Depends(require_source_editor)])
def reject_request(request_id: int, body: RejectSourceRequest, db: Session = Depends(get_db)):
    item, article = pending_request(db, request_id)
    item.status = "Rejected"
    item.rejection_reason = body.reason
    db.commit()
    references = db.query(ArticleSourceReference).filter_by(article_id=article.id).order_by(ArticleSourceReference.id).all() if article else []
    return serialize_request(item, article, references)
