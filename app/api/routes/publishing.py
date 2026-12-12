from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session, defer
from app.api.routes.articles import _serialize
from app.api.routes.auth import require_admin
from app.database.models import NewsArticle
from app.database.session import get_db

router = APIRouter(prefix="/publish", tags=["Publishing"])


@router.get("/feed")
def public_feed(
    response: Response,
    category: Optional[str] = Query(None),
    region: Optional[str] = Query(None),
    include_content: bool = Query(False),
    limit: int = Query(60, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    response.headers["Cache-Control"] = "public, max-age=15, stale-while-revalidate=60"
    q = db.query(NewsArticle).filter(NewsArticle.status == "PUBLISHED")
    if not include_content:
        q = q.options(defer(NewsArticle.content))
    if category and category != "All":
        q = q.filter(NewsArticle.category == category)
    if region and region != "All":
        q = q.filter(NewsArticle.region == region)
    total = q.count()
    items = q.order_by(NewsArticle.is_pinned.desc(), NewsArticle.published_at.desc()).offset(offset).limit(limit).all()
    return {"total": total, "limit": limit, "offset": offset, "items": [_serialize(a, include_content=include_content) for a in items]}


@router.get("/post/{slug}")
def public_post(slug: str, response: Response, db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "public, max-age=15, stale-while-revalidate=60"
    art = db.query(NewsArticle).filter(NewsArticle.slug == slug, NewsArticle.status == "PUBLISHED").first()
    if not art:
        raise HTTPException(status_code=404, detail="Article not found")
    return _serialize(art, include_content=True)


@router.get("/review-queue", dependencies=[Depends(require_admin)])
def review_queue(db: Session = Depends(get_db)):
    items = (
        db.query(NewsArticle)
        .options(defer(NewsArticle.content))
        .filter(NewsArticle.status == "IN_REVIEW")
        .order_by(NewsArticle.created_at.desc())
        .all()
    )
    return {"total": len(items), "items": [_serialize(a, include_content=False) for a in items]}
