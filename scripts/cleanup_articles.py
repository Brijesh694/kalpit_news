"""One-time cleanup: remove duplicate articles, archive templated demo seeds.

Usage:  python scripts/cleanup_articles.py [--apply]
Without --apply it only prints what would change. A JSON report is written to
reports/cleanup_report.json either way.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database.session import SessionLocal, init_models  # noqa: E402
from app.database.models import ArticleComment, NewsArticle  # noqa: E402
from app.services.dedupe import dedupe_key, title_tokens, same_story, jaccard  # noqa: E402
from app.utils.timeutil import utcnow  # noqa: E402
from app.config import get_settings  # noqa: E402

TEMPLATE_MARK = "Officials and sector analysts reviewed the latest developments"


def main(apply: bool) -> None:
    init_models()
    threshold = get_settings().NEAR_DUPLICATE_THRESHOLD
    db = SessionLocal()
    report = {"run_at": utcnow().isoformat(), "applied": apply, "archived_templated": [], "deleted_duplicates": []}
    try:
        rows = db.query(NewsArticle).order_by(NewsArticle.id.asc()).all()

        # 1) templated demo bodies -> ARCHIVED (kept, not deleted, so it can be restored)
        for a in rows:
            if TEMPLATE_MARK in (a.content or "") and a.status != "ARCHIVED":
                report["archived_templated"].append({"id": a.id, "title": a.title})
                if apply:
                    a.status = "ARCHIVED"

        # 2) duplicates: keep the earliest of each cluster, delete the rest
        kept = []  # list of (article, tokens)
        for a in rows:
            if a.status == "ARCHIVED":
                continue
            toks = title_tokens(a.title)
            match = None
            for k, ktoks in kept:
                if dedupe_key(k.title) == dedupe_key(a.title):
                    match = (k, "exact")
                    break
                if same_story(toks, ktoks, threshold):
                    match = (k, f"near jaccard={jaccard(toks, ktoks):.2f}")
                    break
            if match:
                keeper, why = match
                report["deleted_duplicates"].append({"id": a.id, "title": a.title, "kept_id": keeper.id, "match": why})
                if apply:
                    db.query(ArticleComment).filter(ArticleComment.article_id == a.id).delete()
                    db.delete(a)
            else:
                kept.append((a, toks))

        # 3) backfill dedupe keys for remaining rows
        if apply:
            for a in rows:
                if a.status != "ARCHIVED" and not a.dedupe_key:
                    a.dedupe_key = dedupe_key(a.title)
            db.commit()
    finally:
        db.close()

    os.makedirs("reports", exist_ok=True)
    with open("reports/cleanup_report.json", "w", encoding="utf-8") as fh:
        json.dump(report, fh, ensure_ascii=False, indent=2)
    print(f"archived templated: {len(report['archived_templated'])}")
    print(f"duplicates {'deleted' if apply else 'to delete'}: {len(report['deleted_duplicates'])}")


if __name__ == "__main__":
    main(apply="--apply" in sys.argv)
