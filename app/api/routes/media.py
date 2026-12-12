from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.routes.article_editor import MAX_IMAGE_BASE64_LENGTH, store_article_image
from app.api.routes.auth import require_admin
from app.database.models import NewsArticle
from app.database.session import get_db

router = APIRouter(prefix="/admin/media", tags=["Media"], dependencies=[Depends(require_admin)])


class AltTextEdit(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    expected_url: str = Field(min_length=1, max_length=1000)
    alt_text: str = Field(max_length=300)


class FileReplacement(AltTextEdit):
    data: str = Field(min_length=1, max_length=MAX_IMAGE_BASE64_LENGTH)


def linked_articles(db, article_id, expected_url):
    rows = (
        db.query(NewsArticle)
        .filter(NewsArticle.primary_image_url == expected_url, NewsArticle.deleted_at.is_(None))
        .order_by(NewsArticle.id).with_for_update().all()
    )
    if not any(row.id == article_id for row in rows):
        raise HTTPException(409, "The image changed. Refresh the Media Library and try again.")
    return rows


@router.patch("/{article_id}/alt")
def update_alt(article_id: int, body: AltTextEdit, db: Session = Depends(get_db)):
    rows = linked_articles(db, article_id, body.expected_url)
    for row in rows:
        row.image_alt_text = body.alt_text or None
    db.commit()
    return {"updated": len(rows)}


@router.post("/{article_id}/replace")
def replace_file(article_id: int, body: FileReplacement, db: Session = Depends(get_db)):
    rows = linked_articles(db, article_id, body.expected_url)
    url = store_article_image(db, article_id, body.data)
    for row in rows:
        row.primary_image_url = url
        row.image_alt_text = body.alt_text or None
        row.image_attribution = "Kalpit News editorial upload"
        row.is_ai_image = False
    db.commit()
    return {"updated": len(rows), "url": url}
