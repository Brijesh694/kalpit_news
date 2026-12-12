from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.database.models import NewsArticle
from app.database.session import get_db
from app.services.taxonomy import category_names

router = APIRouter(prefix="/topics", tags=["Topics"])


@router.get("")
def list_topics(db: Session = Depends(get_db)):
    rows = (
        db.query(NewsArticle.category, func.count(NewsArticle.id))
        .filter(NewsArticle.status == "PUBLISHED")
        .group_by(NewsArticle.category)
        .all()
    )
    counts = {cat: cnt for cat, cnt in rows}
    return {
        "categories": [{"name": c, "count": counts.get(c, 0)} for c in category_names(db)],
        "regions": ["India", "Gujarat", "World"],
    }
