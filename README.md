# Kalpit News — backend

FastAPI backend and prebuilt React admin/reader app (`frontend/dist`).

## Run

```bash
pip install -r requirements.txt
cp .env.example .env          # then fill in keys and change ADMIN_PASSWORD / JWT_SECRET_KEY
uvicorn app.main:app --host 0.0.0.0 --port 8089
# or production:
gunicorn -w 2 -k uvicorn.workers.UvicornWorker app.main:app --bind 0.0.0.0:8089
```

The automation scheduler is safe with multiple workers: a database lease ensures only one
worker runs each cycle.

## Automation

- One cycle every `AUTOMATION_INTERVAL_SECONDS` (default 300 = 5 minutes).
- Each cycle publishes up to `ARTICLES_PER_CYCLE` (default 1) article.
- At most `DAILY_ARTICLE_LIMIT` (default 200) articles per **India Standard Time** day.
- Headlines are deduplicated by exact key and by story similarity (see `app/services/dedupe.py`),
  both against stored articles and against the rewritten title.
- If the LLM is unavailable or returns invalid output, the candidate is skipped. No placeholder
  or template text is published.
- Each cycle records `last_result` and `last_error` in `/api/v1/automation/status`.

## Time zone

Timestamps are stored as UTC (unchanged), and every API response returns them with the
`+05:30` offset, so the dashboard shows India time. "Today" and the daily limit use the IST day.

## SEO and AEO (no UI change)

- `/news/{slug}`: server-side `<title>`, description, canonical, Open Graph, Twitter card, and
  JSON-LD (`NewsArticle`, `FAQPage`, `BreadcrumbList`). Missing or unpublished slugs get `noindex`.
- `/` and `/latest`: `NewsMediaOrganization` and `WebSite` JSON-LD.
- `/admin`: `noindex`, and disallowed in `robots.txt`.
- `/sitemap.xml`: all published articles with IST `lastmod` and image entries.
- `/llms.txt`: short site summary and latest articles for answer engines.

## Maintenance

- `python scripts/cleanup_articles.py` previews duplicate and templated-article cleanup;
  add `--apply` to execute. The report is written to `reports/cleanup_report.json`.
- Schema changes are applied automatically at startup (`_add_missing_columns`), which adds
  missing columns to the existing SQLite or Postgres database.

## Security notes

- Generate unique values for `JWT_SECRET_KEY` and `ADMIN_PASSWORD`; startup rejects missing,
  short, or published example values. Do not ship `.env`.
- Admin passwords are currently stored as unsalted SHA-256. Moving to bcrypt or argon2 is recommended
  next; it needs a password reset for existing admin users.
