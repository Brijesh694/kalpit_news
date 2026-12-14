import json
from datetime import datetime, timedelta, timezone
from typing import List, Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import String, func
from sqlalchemy.orm import Session, defer
from app.api.routes.auth import admin_bearer, require_admin
from app.database.models import NewsArticle, TrafficEvent
from app.database.session import get_db
from app.services.taxonomy import category_names, list_categories, serialize_category
from app.services.newsletter_service import notify_subscribers_async
from app.services.publishing_settings import get_publishing_settings
from app.utils.timeutil import IST, ist_iso, ist_today_start_utc, utcnow

router = APIRouter(tags=["Articles & Publishing"])


class StatusUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    status: Literal["PUBLISHED", "READY", "DRAFT", "IN_REVIEW", "REJECTED", "ARCHIVED"]
    reason: str = Field(default="", max_length=1000)


class BatchPublish(BaseModel):
    article_ids: List[int]


def _serialize(a: NewsArticle, include_content: bool = False) -> dict:
    d = {
        "id": a.id,
        "slug": a.slug,
        "article_code": a.article_code,
        "title": a.title,
        "summary": a.summary,
        "category": a.category,
        "article_type": a.article_type,
        "region": a.region,
        "status": a.status,
        "language": a.language or "en",
        "removal_reason": a.removal_reason,
        "quality_score": a.quality_score,
        "word_count": a.word_count,
        "primary_image_url": a.primary_image_url,
        "image_attribution": a.image_attribution,
        "image_alt_text": a.image_alt_text,
        "is_ai_image": a.is_ai_image,
        "is_pinned": a.is_pinned,
        "pinned_at": ist_iso(a.pinned_at),
        "tags": a.tags,
        "likes_count": a.likes_count or 0,
        "shares_count": a.shares_count or 0,
        "views_count": a.views_count or 0,
        "published_at": ist_iso(a.published_at),
        "created_at": ist_iso(a.created_at),
        "source_url": a.source_url,
    }
    if include_content:
        d["content"] = a.content
        d["key_takeaways"] = json.loads(a.key_takeaways) if a.key_takeaways else []
        d["faq"] = json.loads(a.faq) if a.faq else []
        if a.generation_report:
            d["generation_report"] = json.loads(a.generation_report)
    return d


def restrict_unpublished_list(
    request: Request,
    status: str = Query("PUBLISHED"),
    creds: Optional[HTTPAuthorizationCredentials] = Depends(admin_bearer),
    db: Session = Depends(get_db),
):
    if status != "PUBLISHED":
        require_admin(request, creds, db)


@router.get("/articles", dependencies=[Depends(restrict_unpublished_list)])
def list_articles(
    response: Response = None,
    category: Optional[str] = Query(None),
    region: Optional[str] = Query(None),
    article_type: Optional[str] = Query(None),
    date: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    status: Optional[str] = Query("PUBLISHED"),
    include_content: bool = Query(False),
    limit: int = Query(50, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    if status == "PUBLISHED" and response is not None:
        response.headers["Cache-Control"] = "public, max-age=15, stale-while-revalidate=60"
    q = db.query(NewsArticle).filter(NewsArticle.deleted_at.is_(None))
    if not include_content and status != "ALL":
        q = q.options(defer(NewsArticle.content))
    if status != "ALL":
        q = q.filter(NewsArticle.status == status)
    if category and category != "All":
        q = q.filter(NewsArticle.category == category)
    if region and region != "All":
        q = q.filter(NewsArticle.region == region)
    if article_type and article_type != "All":
        q = q.filter(NewsArticle.article_type == article_type)
    if search and search.strip():
        term = f"%{search.strip()}%"
        q = q.filter(
            (NewsArticle.title.ilike(term)) |
            (NewsArticle.summary.ilike(term)) |
            (NewsArticle.category.ilike(term)) |
            (NewsArticle.article_code.ilike(term))
        )
    if date:
        try:
            start_ist = datetime.strptime(date, "%Y-%m-%d").replace(tzinfo=IST)
            end_ist = start_ist + timedelta(days=1)
            q = q.filter(
                NewsArticle.published_at >= start_ist.astimezone(timezone.utc).replace(tzinfo=None),
                NewsArticle.published_at < end_ist.astimezone(timezone.utc).replace(tzinfo=None),
            )
        except ValueError:
            pass

    total = q.count()
    rows = q.order_by(
        NewsArticle.is_pinned.desc(),
        func.coalesce(NewsArticle.pinned_at, NewsArticle.published_at).desc().nulls_last(),
        NewsArticle.id.desc(),
    ).offset(offset).limit(limit).all()
    read_stats = {}
    if status == "ALL" and rows:
        stats_rows = (
            db.query(
                TrafficEvent.article_slug,
                func.count(func.distinct(func.coalesce(TrafficEvent.session_id, func.cast(TrafficEvent.id, String)))),
                func.avg(func.nullif(TrafficEvent.duration_seconds, 0)),
                func.coalesce(func.sum(TrafficEvent.duration_seconds), 0),
            )
            .filter(
                TrafficEvent.article_slug.in_([article.slug for article in rows]),
                TrafficEvent.device_name != "Bot",
            )
            .group_by(TrafficEvent.article_slug)
            .all()
        )
        read_stats = {
            slug: (readers_cnt, avg_sec, tot_sec)
            for slug, readers_cnt, avg_sec, tot_sec in stats_rows
        }
    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "articles": [
            {
                **_serialize(a, include_content=include_content or status == "ALL"),
                **(
                    {
                        "readers_count": read_stats[a.slug][0] if a.slug in read_stats else 0,
                        "avg_read_seconds": round(read_stats[a.slug][1]) if a.slug in read_stats and read_stats[a.slug][1] is not None else None,
                        "total_read_seconds": int(read_stats[a.slug][2] or 0) if a.slug in read_stats else 0,
                    }
                    if status == "ALL"
                    else {}
                ),
            }
            for a in rows
        ],
    }


@router.get("/articles/slug/{slug}")
def get_by_slug(
    slug: str,
    request: Request,
    response: Response,
    creds: Optional[HTTPAuthorizationCredentials] = Depends(admin_bearer),
    db: Session = Depends(get_db),
):
    art = db.query(NewsArticle).filter(NewsArticle.slug == slug).first()
    if not art:
        raise HTTPException(status_code=404, detail="Article not found.")
    if art.deleted_at:
        raise HTTPException(status_code=410, detail="This article has been removed.")
    if art.status != "PUBLISHED":
        try:
            require_admin(request, creds, db)
        except HTTPException as exc:
            if art.status == "ARCHIVED":
                raise HTTPException(410, "This article has been archived.") from exc
            raise
        response.headers["Cache-Control"] = "no-store"
    else:
        art.views_count = (art.views_count or 0) + 1
        db.commit()
    return {"article": _serialize(art, include_content=True)}


@router.patch("/articles/{article_id}/status")
def update_status(article_id: int, body: StatusUpdate, db: Session = Depends(get_db), _: str = Depends(require_admin)):
    art = db.query(NewsArticle).filter(NewsArticle.id == article_id, NewsArticle.deleted_at.is_(None)).with_for_update().first()
    if not art:
        raise HTTPException(status_code=404, detail="Article not found.")
    was_published = art.status == "PUBLISHED"
    art.status = body.status
    if body.status != "PUBLISHED":
        art.is_pinned = False
        art.pinned_at = None
    if body.status == "ARCHIVED":
        if not body.reason:
            raise HTTPException(status_code=422, detail="An archive reason is required.")
        art.removal_reason = body.reason
    elif body.status == "PUBLISHED":
        art.removal_reason = None
    if body.status == "PUBLISHED" and not art.published_at:
        art.published_at = utcnow()
    db.commit()
    if body.status == "PUBLISHED" and not was_published:
        notify_subscribers_async([art.id], respect_cooldown=False)
    return {"status": "ok", "article_status": art.status}


class RemovalReason(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    reason: str = Field(min_length=1, max_length=1000)


@router.delete("/articles/{article_id}")
def delete_article(article_id: int, body: RemovalReason, db: Session = Depends(get_db), _: str = Depends(require_admin)):
    art = db.query(NewsArticle).filter(NewsArticle.id == article_id, NewsArticle.deleted_at.is_(None)).with_for_update().first()
    if not art:
        raise HTTPException(status_code=404, detail="Article not found.")
    art.deleted_at = utcnow()
    art.status = "ARCHIVED"
    art.removal_reason = body.reason
    art.is_pinned = False
    art.pinned_at = None
    db.commit()
    return {"deleted": True}


@router.get("/publish/feed")
def public_feed(
    response: Response,
    category: Optional[str] = Query(None),
    region: Optional[str] = Query(None),
    article_type: Optional[str] = Query(None),
    date: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    limit: int = Query(30, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return list_articles(
        response=response,
        category=category,
        region=region,
        article_type=article_type,
        date=date,
        search=search,
        status="PUBLISHED",
        include_content=False,
        limit=limit,
        offset=offset,
        db=db,
    )


@router.get("/publish/review-queue", dependencies=[Depends(require_admin)])
def review_queue(limit: int = Query(100, le=200), offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    q = db.query(NewsArticle).filter(NewsArticle.status == "IN_REVIEW")
    total = q.count()
    rows = q.order_by(NewsArticle.created_at.desc()).offset(offset).limit(limit).all()
    return {"total": total, "articles": [_serialize(a) for a in rows]}


@router.post("/publish/batch")
def batch_publish(req: BatchPublish, db: Session = Depends(get_db), _: str = Depends(require_admin)):
    target_ids = [
        row[0]
        for row in db.query(NewsArticle.id)
        .filter(NewsArticle.id.in_(req.article_ids), NewsArticle.status != "PUBLISHED", NewsArticle.deleted_at.is_(None))
        .all()
    ]
    updated = 0
    if target_ids:
        updated = (
            db.query(NewsArticle)
            .filter(NewsArticle.id.in_(target_ids))
            .update({
                NewsArticle.status: "PUBLISHED",
                NewsArticle.published_at: func.coalesce(NewsArticle.published_at, utcnow()),
                NewsArticle.removal_reason: None,
            }, synchronize_session=False)
        )
        db.commit()
        notify_subscribers_async(target_ids, respect_cooldown=False)
    return {"published_count": updated}


@router.get("/publish/stats")
def publishing_stats(db: Session = Depends(get_db)):
    total = db.query(func.count(NewsArticle.id)).filter(NewsArticle.deleted_at.is_(None)).scalar() or 0
    pub = db.query(func.count(NewsArticle.id)).filter(NewsArticle.status == "PUBLISHED").scalar() or 0
    held = db.query(func.count(NewsArticle.id)).filter(NewsArticle.status == "IN_REVIEW").scalar() or 0
    avg_q = db.query(func.avg(NewsArticle.quality_score)).filter(NewsArticle.deleted_at.is_(None)).scalar() or 0
    today_start_utc = ist_today_start_utc()
    today_pub = (
        db.query(func.count(NewsArticle.id))
        .filter(NewsArticle.status == "PUBLISHED", NewsArticle.published_at >= today_start_utc)
        .scalar()
        or 0
    )
    return jsonable_encoder({
        "total_articles": total,
        "published_count": pub,
        "daily_published": today_pub,
        "daily_limit": get_publishing_settings(db)["daily_limit"],
        "in_review_count": held,
        "average_score": round(float(avg_q), 2),
        "categories": category_names(db),
    })


@router.get("/topics/categories")
def get_categories(db: Session = Depends(get_db)):
    return {
        "categories": category_names(db), "menu": [serialize_category(row) for row in list_categories(db)],
        "regions": ["India", "Gujarat", "World"],
    }
