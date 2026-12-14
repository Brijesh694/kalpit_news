"""Replace duplicate, missing, SVG, or icon article images with unique editorial photos.

Usage: python scripts/fix_duplicate_images.py [--apply]
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database.models import NewsArticle  # noqa: E402
from app.database.session import SessionLocal, init_models  # noqa: E402
from app.services.image_service import (  # noqa: E402
    _is_bitmap_photo,
    fetch_news_image,
    url_identity,
)


def main(apply: bool) -> None:
    init_models()
    db = SessionLocal()
    used_identities = set()
    used_urls = set()
    to_fix = []

    try:
        rows = db.query(NewsArticle).order_by(NewsArticle.id.asc()).all()
        for art in rows:
            url = (art.primary_image_url or "").strip()
            ident = url_identity(url)
            is_dup = bool(url) and (url in used_urls or ident in used_identities)
            is_bad = (not url) or (not _is_bitmap_photo(url, allow_graphics=False))
            if is_dup or is_bad:
                reason = "missing" if not url else ("duplicate" if is_dup else "svg_or_icon")
                to_fix.append((art, reason))
            else:
                used_urls.add(url)
                if ident:
                    used_identities.add(ident)

        print(f"Total articles: {len(rows)} | Images needing replacement: {len(to_fix)}")
        for art, reason in to_fix:
            print(f"  [{art.id:3d}] ({art.status:9s}, {reason:11s}) {art.category:13s} | {art.title[:50]}")
            if apply:
                new_url, new_attr = fetch_news_image(art.title, art.category, exclude_urls=used_urls)
                art.primary_image_url = new_url
                art.image_attribution = new_attr
                art.is_ai_image = False
                used_urls.add(new_url)
                ident = url_identity(new_url)
                if ident:
                    used_identities.add(ident)
                print(f"       -> {new_attr}: {new_url[:80]}")

        if apply and to_fix:
            db.commit()
            print("Database updated successfully.")
    finally:
        db.close()


if __name__ == "__main__":
    main(apply="--apply" in sys.argv)
