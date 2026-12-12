# Changes in this build

## Automation
- Cycle every 5 minutes (`AUTOMATION_INTERVAL_SECONDS=300`), one article per cycle.
- Hard daily cap of 200 published articles per IST day (`DAILY_ARTICLE_LIMIT`), enforced before drafting.
- DB lease so only one worker/process runs a cycle (safe with gunicorn workers).
- Errors and the last result are stored and returned by `/api/v1/automation/status`.
- LLM failures skip the candidate. Template text is no longer published as news.
- Completeness score (0-10) replaces the fixed 8.7/8.2 value. Word count is the real count.

## Duplicates
- Exact dedupe key (normalized headline hash) stored per article.
- Story-similarity check (shared meaningful words, Jaccard/overlap) against the last 72 hours.
- Rechecked after drafting, so a rewritten title can't reintroduce a duplicate.
- Source URL stored and checked.
- Existing data cleaned: 10 duplicate articles removed, 11 templated demo articles set to ARCHIVED.
  Details in reports/cleanup_report.json.

## India time
- Storage stays UTC. All API timestamps include +05:30. "Today" and daily counts use the IST day.
- Article codes use the IST date.

## SEO / AEO (frontend UI unchanged)
- Per-article title, description, canonical, Open Graph, Twitter, article:* meta.
- JSON-LD: NewsArticle, FAQPage, BreadcrumbList; Organization and WebSite on home.
- /sitemap.xml, /llms.txt, robots.txt points to the real sitemap.
- /admin is noindex; unknown article slugs are noindex.

## Security and ops
- CORS restricted to configured origins (was "*" with credentials).
- Demo seed articles only when SEED_DEMO_ARTICLES=true.
- Automatic additive schema migration on startup.
