import re

from sqlalchemy.exc import IntegrityError

from app.database.models import NewsArticle, NewsCategory
from app.services.news_seed_service import CATEGORIES


def category_slug(name):
    return re.sub(r"[^\w-]+", "-", name.casefold()).strip("-_") or "category"


def list_categories(db):
    return db.query(NewsCategory).order_by(NewsCategory.position, NewsCategory.id).all()


def category_names(db):
    return [row.name for row in list_categories(db)] or CATEGORIES


def seed_categories(db):
    if db.query(NewsCategory.id).first():
        return
    existing = [name for name, in db.query(NewsArticle.category).distinct().all() if name and name not in CATEGORIES]
    for position, name in enumerate([*CATEGORIES, *sorted(existing)]):
        db.add(NewsCategory(
            name=name, slug=category_slug(name), position=position, is_default=position == 0,
            daily_share=(100 // len(CATEGORIES) + int(position < 100 % len(CATEGORIES))) if position < len(CATEGORIES) else 0,
            feed_key=name if name in CATEGORIES else None,
        ))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if not db.query(NewsCategory.id).first():
            raise


def default_category(db):
    category = db.query(NewsCategory).filter_by(is_default=True).first()
    return category.name if category else CATEGORIES[0]


def scheduled_category(db, cycle):
    rows = [row for row in list_categories(db) if row.daily_share > 0]
    if not rows:
        return default_category(db)
    total = sum(row.daily_share for row in rows)
    balances = [0] * len(rows)
    for _ in range(cycle % total + 1):
        for index, row in enumerate(rows):
            balances[index] += row.daily_share
        selected = max(range(len(rows)), key=balances.__getitem__)
        balances[selected] -= total
    return rows[selected].name


def serialize_category(row):
    return {
        "id": row.id, "name": row.name, "slug": row.slug, "parent_id": row.parent_id,
        "position": row.position, "show_in_menu": row.show_in_menu, "is_default": row.is_default,
        "seo_intro": row.seo_intro, "daily_share": row.daily_share,
    }
