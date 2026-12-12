from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.routes.auth import require_admin
from app.database.models import NewsArticle, NewsCategory, NewsTag, PipelineSource, PipelineTopic
from app.database.session import get_db
from app.services.taxonomy import category_slug, list_categories, serialize_category

router = APIRouter(prefix="/admin/taxonomy", tags=["Taxonomy"], dependencies=[Depends(require_admin)])


class CategoryForm(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=80)
    parent_id: int | None = None
    show_in_menu: bool = True
    is_default: bool = False
    seo_intro: str = Field(default="", max_length=2000)


class CategoryOrder(BaseModel):
    ids: list[int]


class CategoryShares(BaseModel):
    shares: dict[int, int]


class CategoryRemoval(BaseModel):
    action: Literal["delete", "merge"]
    target_id: int | None = None


class TagForm(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=80, pattern=r"^[^,]+$")


def lock_categories(db):
    return {row.id: row for row in db.query(NewsCategory).order_by(NewsCategory.id).with_for_update().all()}


def get_category(rows, category_id):
    row = rows.get(category_id)
    if not row:
        raise HTTPException(404, "Category not found.")
    return row


def validate_parent(rows, category_id, parent_id):
    while parent_id is not None:
        if parent_id == category_id:
            raise HTTPException(422, "A category cannot be its own ancestor.")
        parent_id = get_category(rows, parent_id).parent_id


def commit(db):
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "The taxonomy changed. Refresh and try again.") from exc


def split_tags(value):
    return [part.strip() for part in (value or "").split(",") if part.strip()]


@router.get("")
def read_taxonomy(db: Session = Depends(get_db)):
    articles = db.query(NewsArticle.category, NewsArticle.tags).filter(NewsArticle.deleted_at.is_(None)).all()
    counts, tags = {}, {}
    for category, article_tags in articles:
        counts[category] = counts.get(category, 0) + 1
        for tag in {tag.casefold(): tag for tag in split_tags(article_tags)}.values():
            record = tags.setdefault(tag.casefold(), {"name": tag, "article_count": 0})
            record["article_count"] += 1
    for tag in db.query(NewsTag).all():
        tags.setdefault(tag.name.casefold(), {"name": tag.name, "article_count": 0})["name"] = tag.name
    return {
        "categories": [{**serialize_category(row), "article_count": counts.get(row.name, 0)} for row in list_categories(db)],
        "tags": sorted(tags.values(), key=lambda tag: tag["name"].casefold()),
    }


def save_category(body, db, category_id=None):
    rows = lock_categories(db)
    validate_parent(rows, category_id, body.parent_id)
    if body.name.casefold() == "all" or any(row.name.casefold() == body.name.casefold() and row.id != category_id for row in rows.values()):
        raise HTTPException(409, "Choose a unique category name.")
    if category_id is None:
        slug = category_slug(body.name)
        used = {row.slug for row in rows.values()}
        if slug in used:
            suffix = 2
            while f"{slug}-{suffix}" in used:
                suffix += 1
            slug = f"{slug}-{suffix}"
        row = NewsCategory(slug=slug, position=max((item.position for item in rows.values()), default=-1) + 1)
        db.add(row)
    else:
        row = get_category(rows, category_id)
        if row.name != body.name:
            db.query(NewsArticle).filter_by(category=row.name).update({NewsArticle.category: body.name}, synchronize_session=False)
            db.query(PipelineSource).filter_by(category=row.name).update({PipelineSource.category: body.name}, synchronize_session=False)
            db.query(PipelineTopic).filter_by(category=row.name).update({PipelineTopic.category: body.name}, synchronize_session=False)
    if body.is_default:
        for item in rows.values():
            item.is_default = False
        row.is_default = True
    row.name = body.name
    row.parent_id = body.parent_id
    row.show_in_menu = body.show_in_menu
    row.seo_intro = body.seo_intro
    commit(db)
    return serialize_category(row)


@router.post("/categories", status_code=201)
def add_category(body: CategoryForm, db: Session = Depends(get_db)):
    return save_category(body, db)


@router.put("/categories/order")
def reorder_categories(body: CategoryOrder, db: Session = Depends(get_db)):
    rows = lock_categories(db)
    if len(body.ids) != len(rows) or set(body.ids) != rows.keys():
        raise HTTPException(422, "Include every category once.")
    for position, category_id in enumerate(body.ids):
        rows[category_id].position = position
    commit(db)
    return {"saved": True}


@router.put("/categories/shares")
def update_shares(body: CategoryShares, db: Session = Depends(get_db)):
    rows = lock_categories(db)
    if body.shares.keys() != rows.keys() or any(not 0 <= share <= 100 for share in body.shares.values()) or sum(body.shares.values()) != 100:
        raise HTTPException(422, "Set a share for every category and make the total 100%.")
    for category_id, share in body.shares.items():
        rows[category_id].daily_share = share
    commit(db)
    return {"saved": True}


@router.put("/categories/{category_id}")
def update_category(category_id: int, body: CategoryForm, db: Session = Depends(get_db)):
    return save_category(body, db, category_id)


@router.post("/categories/{category_id}/remove")
def remove_category(category_id: int, body: CategoryRemoval, db: Session = Depends(get_db)):
    rows = lock_categories(db)
    row = get_category(rows, category_id)
    if len(rows) == 1:
        raise HTTPException(422, "Keep at least one category.")
    target = get_category(rows, body.target_id) if body.target_id is not None else None
    if target and target.id == row.id:
        raise HTTPException(422, "Select a different destination category.")
    article_query = db.query(NewsArticle).filter_by(category=row.name)
    source_query = db.query(PipelineSource).filter_by(category=row.name)
    topic_query = db.query(PipelineTopic).filter_by(category=row.name)
    children = [item for item in rows.values() if item.parent_id == row.id]
    if not target and (body.action == "merge" or article_query.first() or source_query.first() or topic_query.first() or children or row.is_default):
        raise HTTPException(422, "Select a destination to reassign articles, child categories, feeds, or topics.")
    if target:
        validate_parent(rows, row.id, target.id)
        article_query.update({NewsArticle.category: target.name}, synchronize_session=False)
        source_query.update({PipelineSource.category: target.name}, synchronize_session=False)
        topic_query.update({PipelineTopic.category: target.name}, synchronize_session=False)
        for child in children:
            child.parent_id = target.id
        target.is_default = target.is_default or row.is_default
    remaining_default = next((item for item in rows.values() if item.id != row.id and item.is_default), None)
    recipient = target or remaining_default
    if recipient:
        recipient.daily_share += row.daily_share
    db.flush()
    db.delete(row)
    commit(db)
    return {"removed": True}


@router.post("/tags", status_code=201)
def add_tag(body: TagForm, db: Session = Depends(get_db)):
    if db.query(NewsTag.id).filter(func.lower(NewsTag.name) == body.name.lower()).first():
        raise HTTPException(409, "This tag already exists.")
    db.add(NewsTag(name=body.name))
    commit(db)
    return {"name": body.name}


def change_tag(db, name, replacement=None):
    tag = db.query(NewsTag).filter(func.lower(NewsTag.name) == name.lower()).first()
    articles = db.query(NewsArticle).filter(NewsArticle.tags.isnot(None)).all()
    if replacement and replacement.casefold() != name.casefold():
        if db.query(NewsTag.id).filter(func.lower(NewsTag.name) == replacement.lower()).first() or any(
            replacement.casefold() in {item.casefold() for item in split_tags(article.tags)} for article in articles
        ):
            raise HTTPException(409, "This tag already exists.")
    found = tag is not None
    for article in articles:
        original = split_tags(article.tags)
        if not any(item.casefold() == name.casefold() for item in original):
            continue
        found = True
        updated = [replacement if item.casefold() == name.casefold() else item for item in original]
        value = ", ".join(dict.fromkeys(filter(None, updated)))
        if len(value) > 500:
            raise HTTPException(422, "The new tag would exceed an article’s tag limit.")
        article.tags = value
    if not found:
        raise HTTPException(404, "Tag not found.")
    if tag and replacement:
        tag.name = replacement
    elif tag:
        db.delete(tag)
    commit(db)
    return {"saved": True}


@router.put("/tags/{name:path}")
def rename_tag(name: str, body: TagForm, db: Session = Depends(get_db)):
    return change_tag(db, name, body.name)


@router.delete("/tags/{name:path}")
def delete_tag(name: str, db: Session = Depends(get_db)):
    return change_tag(db, name)
