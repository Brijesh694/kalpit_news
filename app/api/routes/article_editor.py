import base64
import binascii
import json
from typing import Literal
from uuid import uuid4

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.routes.articles import _serialize
from app.api.routes.auth import admin_bearer, require_admin
from app.config import get_settings
from app.database.models import ArticleImage, NewsArticle
from app.database.session import get_db
from app.services.image_service import fetch_news_image, get_used_image_urls
from app.services.provider_health import record_provider_response
from app.services.news_pipeline_service import SENSITIVE_RE, _write_with_nvidia, completeness_score
from app.services.taxonomy import category_names
from app.utils.timeutil import utcnow

router = APIRouter(tags=["Article editor"])
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_IMAGE_BASE64_LENGTH = ((MAX_IMAGE_BYTES + 2) // 3) * 4


class ArticleEdit(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=300)
    summary: str = Field(max_length=800)
    content: str = Field(min_length=1, max_length=100000)
    category: str
    language: str = Field(pattern=r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$")


class ImageChange(BaseModel):
    mode: Literal["stock", "upload", "ai"]
    prompt: str = Field(default="", max_length=1500)
    data: str = Field(default="", max_length=MAX_IMAGE_BASE64_LENGTH)


class BulkEdit(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    article_ids: list[int] = Field(min_length=1, max_length=500)
    action: Literal["archive", "category"]
    category: str = ""
    reason: str = Field(default="", max_length=1000)


def get_article(db: Session, article_id: int, *, lock: bool = False):
    query = db.query(NewsArticle).filter(NewsArticle.id == article_id, NewsArticle.deleted_at.is_(None))
    article = (query.with_for_update() if lock else query).first()
    if not article:
        raise HTTPException(404, "Article not found.")
    return article


def save_content(article, *, title, summary, content):
    article.title = title
    article.summary = summary
    article.content = content
    article.word_count = len(content.split())


def hold_sensitive_revision(article):
    if article.status == "PUBLISHED" and SENSITIVE_RE.search(f"{article.title} {article.content}"):
        article.status = "IN_REVIEW"
        article.is_pinned = False
        article.pinned_at = None


@router.patch("/admin/articles/{article_id}", dependencies=[Depends(require_admin)])
def edit_article(article_id: int, body: ArticleEdit, db: Session = Depends(get_db)):
    if body.category not in category_names(db):
        raise HTTPException(422, "Select a valid category.")
    article = get_article(db, article_id, lock=True)
    save_content(article, title=body.title, summary=body.summary, content=body.content)
    article.category = body.category
    article.language = body.language
    article.quality_score = completeness_score(
        article.content, article.summary, json.loads(article.key_takeaways or "[]"),
        json.loads(article.faq or "[]"), bool(article.source_url),
    )
    hold_sensitive_revision(article)
    db.commit()
    return _serialize(article, include_content=True)


@router.post("/admin/articles/bulk-edit", dependencies=[Depends(require_admin)])
def bulk_edit(body: BulkEdit, db: Session = Depends(get_db)):
    if body.action == "category" and body.category not in category_names(db):
        raise HTTPException(422, "Select a valid category.")
    if body.action == "archive" and not body.reason:
        raise HTTPException(422, "An archive reason is required.")
    ids = set(body.article_ids)
    rows = (
        db.query(NewsArticle).filter(NewsArticle.id.in_(ids), NewsArticle.deleted_at.is_(None))
        .order_by(NewsArticle.id).with_for_update().all()
    )
    if len(rows) != len(ids):
        raise HTTPException(409, "One or more selected articles are no longer available. Refresh the list.")
    for article in rows:
        if body.action == "category":
            article.category = body.category
        else:
            article.status = "ARCHIVED"
            article.removal_reason = body.reason
            article.is_pinned = False
            article.pinned_at = None
    db.commit()
    return {"updated": len(rows)}


@router.post("/admin/articles/{article_id}/pin", dependencies=[Depends(require_admin)])
def toggle_pin(article_id: int, db: Session = Depends(get_db)):
    article = get_article(db, article_id, lock=True)
    if article.status != "PUBLISHED":
        raise HTTPException(409, "Publish the article before pinning it to the hero.")
    article.is_pinned = not article.is_pinned
    article.pinned_at = utcnow() if article.is_pinned else None
    db.commit()
    return {"is_pinned": article.is_pinned}


@router.post("/admin/articles/{article_id}/regenerate", dependencies=[Depends(require_admin)])
def regenerate_article(article_id: int, db: Session = Depends(get_db)):
    article = get_article(db, article_id, lock=True)
    context = f"{article.summary or ''}\n{article.content}".strip()
    draft = _write_with_nvidia(article.title, article.category, context, language=article.language or "en")
    if not isinstance(draft, dict):
        raise HTTPException(502, "The writing service did not return a new draft.")
    content = str(draft.get("body_markdown") or "").strip()
    summary = str(draft.get("summary") or "").strip()[:800]
    if not content or not summary:
        raise HTTPException(502, "The new draft was incomplete.")
    title = str(draft.get("title") or article.title).strip()[:300] or article.title
    takeaways = draft.get("key_takeaways")
    takeaways = [item for item in takeaways if isinstance(item, str) and item.strip()][:5] if isinstance(takeaways, list) else []
    faq = draft.get("faq")
    faq = [
        {"q": item["q"], "a": item["a"]}
        for item in faq if isinstance(item, dict) and isinstance(item.get("q"), str) and isinstance(item.get("a"), str)
    ][:5] if isinstance(faq, list) else []
    save_content(article, title=title, summary=summary, content=content)
    article.key_takeaways = json.dumps(takeaways)
    article.faq = json.dumps(faq)
    article.quality_score = completeness_score(content, summary, takeaways, faq, bool(context))
    hold_sensitive_revision(article)
    db.commit()
    return _serialize(article, include_content=True)


def decode_image(encoded: str):
    try:
        data = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise HTTPException(422, "Invalid image data.") from exc
    if not data or len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(422, "Image must be between 1 byte and 5 MB.")
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return data, "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return data, "image/jpeg"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return data, "image/webp"
    raise HTTPException(422, "Upload a PNG, JPEG, or WebP image.")


def store_article_image(db, article_id: int, encoded: str) -> str:
    content, media_type = decode_image(encoded)
    image = ArticleImage(id=uuid4().hex, article_id=article_id, content=content, media_type=media_type)
    db.add(image)
    return f"/api/v1/article-images/{image.id}"


def generate_image(prompt: str):
    settings = get_settings()
    if not settings.OPENAI_API_KEY:
        raise HTTPException(503, "Set OPENAI_API_KEY to enable AI image generation.")
    if not prompt.strip():
        raise HTTPException(422, "Enter a prompt for the AI illustration.")
    try:
        response = httpx.post(
            "https://api.openai.com/v1/images/generations",
            headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
            json={
                "model": settings.OPENAI_IMAGE_MODEL,
                "prompt": f"Create a clearly illustrative editorial image, not documentary photography. {prompt.strip()}",
                "size": "1536x1024", "output_format": "jpeg", "quality": "medium",
            },
            timeout=120,
        )
        record_provider_response("OpenAI Images", response.status_code)
        response.raise_for_status()
        return response.json()["data"][0]["b64_json"]
    except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as exc:
        raise HTTPException(502, "The AI image provider did not return an image.") from exc


@router.post("/admin/articles/{article_id}/image", dependencies=[Depends(require_admin)])
def replace_image(article_id: int, body: ImageChange, db: Session = Depends(get_db)):
    article = get_article(db, article_id, lock=True)
    if body.mode == "stock":
        article.primary_image_url, article.image_attribution = fetch_news_image(
            body.prompt.strip() or article.title,
            article.category,
            exclude_urls=get_used_image_urls(db),
        )
    else:
        encoded = generate_image(body.prompt) if body.mode == "ai" else body.data
        article.primary_image_url = store_article_image(db, article.id, encoded)
        article.image_attribution = "AI-generated illustration" if body.mode == "ai" else "Kalpit News editorial upload"
    article.is_ai_image = body.mode == "ai"
    article.image_alt_text = None
    db.commit()
    return _serialize(article)


@router.get("/article-images/{image_id}")
def get_image(
    image_id: str,
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(admin_bearer),
    db: Session = Depends(get_db),
):
    image = db.get(ArticleImage, image_id)
    if image is None:
        raise HTTPException(404, "Image not found.")
    usages = db.query(NewsArticle.id).filter(
        NewsArticle.primary_image_url == f"/api/v1/article-images/{image_id}",
        NewsArticle.deleted_at.is_(None),
    )
    if usages.filter(NewsArticle.status == "PUBLISHED").first() is None:
        if usages.first() is None:
            raise HTTPException(404, "Image not found.")
        require_admin(request, creds, db)
    return Response(image.content, media_type=image.media_type, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})
