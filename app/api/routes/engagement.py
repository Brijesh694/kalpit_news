from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from app.api.routes.auth import require_admin
from app.utils.timeutil import ist_iso
from app.database.models import ArticleComment, NewsArticle
from app.database.session import get_db

router = APIRouter(prefix="/engagement", tags=["Engagement"])


class LikeBody(BaseModel):
    action: str = "like"


class CommentBody(BaseModel):
    author_name: str
    content: str


class VisibilityBody(BaseModel):
    is_hidden: bool


@router.post("/articles/{article_id}/like")
def like_article(article_id: int, body: LikeBody, db: Session = Depends(get_db)):
    art = db.query(NewsArticle).filter(NewsArticle.id == article_id).first()
    if not art:
        raise HTTPException(status_code=404, detail="Article not found.")
    delta = -1 if body.action == "unlike" else 1
    art.likes_count = max(0, (art.likes_count or 0) + delta)
    db.commit()
    return {"likes_count": art.likes_count}


@router.post("/articles/{article_id}/share")
def share_article(article_id: int, db: Session = Depends(get_db)):
    art = db.query(NewsArticle).filter(NewsArticle.id == article_id).first()
    if not art:
        raise HTTPException(status_code=404, detail="Article not found.")
    art.shares_count = (art.shares_count or 0) + 1
    db.commit()
    return {"shares_count": art.shares_count}


@router.get("/articles/{article_id}/comments")
def list_comments(article_id: int, db: Session = Depends(get_db)):
    rows = (
        db.query(ArticleComment)
        .filter(ArticleComment.article_id == article_id, ArticleComment.is_hidden == False)  # noqa: E712
        .order_by(ArticleComment.created_at.desc())
        .all()
    )
    return [
        {
            "id": c.id,
            "article_id": c.article_id,
            "author_name": c.author_name,
            "content": c.content,
            "created_at": ist_iso(c.created_at),
        }
        for c in rows
    ]


@router.post("/articles/{article_id}/comments")
def post_comment(article_id: int, body: CommentBody, db: Session = Depends(get_db)):
    art = db.query(NewsArticle).filter(NewsArticle.id == article_id).first()
    if not art:
        raise HTTPException(status_code=404, detail="Article not found.")
    c = ArticleComment(article_id=article_id, author_name=body.author_name.strip()[:80] or "Reader", content=body.content.strip()[:1000])
    db.add(c)
    db.commit()
    db.refresh(c)
    return {"id": c.id, "author_name": c.author_name, "content": c.content, "created_at": ist_iso(c.created_at)}


@router.get("/admin/comments")
def admin_comments(db: Session = Depends(get_db), _: str = Depends(require_admin)):
    rows = (
        db.query(ArticleComment, NewsArticle.title)
        .join(NewsArticle, NewsArticle.id == ArticleComment.article_id)
        .order_by(ArticleComment.created_at.desc())
        .limit(300)
        .all()
    )
    return [
        {
            "id": c.id,
            "article_id": c.article_id,
            "article_title": title,
            "author_name": c.author_name,
            "content": c.content,
            "is_hidden": c.is_hidden,
            "created_at": ist_iso(c.created_at),
        }
        for c, title in rows
    ]


@router.patch("/admin/comments/{comment_id}/visibility")
def toggle_visibility(comment_id: int, body: VisibilityBody, db: Session = Depends(get_db), _: str = Depends(require_admin)):
    c = db.query(ArticleComment).filter(ArticleComment.id == comment_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Comment not found.")
    c.is_hidden = body.is_hidden
    db.commit()
    return {"id": c.id, "is_hidden": c.is_hidden}


@router.delete("/admin/comments/{comment_id}")
def delete_comment(comment_id: int, db: Session = Depends(get_db), _: str = Depends(require_admin)):
    c = db.query(ArticleComment).filter(ArticleComment.id == comment_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Comment not found.")
    db.delete(c)
    db.commit()
    return {"deleted": True}
