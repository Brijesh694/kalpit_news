import json
import logging
import re
from datetime import timedelta
from typing import Callable, Dict, List, Optional, Tuple
from uuid import uuid4
from urllib.parse import quote_plus

import feedparser
import httpx
from app.services.provider_health import record_provider_response
from app.services.publishing_settings import get_publishing_settings
from sqlalchemy import func, null
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database.models import NewsArticle, NewsCategory, PipelineSource, PipelineTopic
from app.services.dedupe import dedupe_key, is_near_duplicate, normalize_title, title_tokens
from app.services.image_service import fetch_news_image, get_used_image_urls
from app.services.newsletter_service import notify_subscribers_async
from app.services.pipeline_observability import record_dedup, record_stage, record_tokens, track_cycle
from app.services.pipeline_sources import FeedError, feed_entries, fetch_public_feed
from app.services.news_seed_service import slugify
from app.services.taxonomy import default_category
from app.utils.timeutil import ist_date_str, ist_today_start_utc, utcnow

logger = logging.getLogger("kalpit.pipeline")
settings = get_settings()

GOOGLE_NEWS_FEEDS: Dict[str, str] = {
    "India": "https://news.google.com/rss/headlines/section/TOPIC/NATION?hl=en-IN&gl=IN&ceid=IN:en",
    "Gujarat": "https://news.google.com/rss/search?q=Gujarat+when:1d&hl=en-IN&gl=IN&ceid=IN:en",
    "World": "https://news.google.com/rss/headlines/section/TOPIC/WORLD?hl=en-IN&gl=IN&ceid=IN:en",
    "Business": "https://news.google.com/rss/headlines/section/TOPIC/BUSINESS?hl=en-IN&gl=IN&ceid=IN:en",
    "Tech": "https://news.google.com/rss/headlines/section/TOPIC/TECHNOLOGY?hl=en-IN&gl=IN&ceid=IN:en",
    "Sports": "https://news.google.com/rss/headlines/section/TOPIC/SPORTS?hl=en-IN&gl=IN&ceid=IN:en",
    "Entertainment": "https://news.google.com/rss/headlines/section/TOPIC/ENTERTAINMENT?hl=en-IN&gl=IN&ceid=IN:en",
    "Science": "https://news.google.com/rss/headlines/section/TOPIC/SCIENCE?hl=en-IN&gl=IN&ceid=IN:en",
    "Health": "https://news.google.com/rss/headlines/section/TOPIC/HEALTH?hl=en-IN&gl=IN&ceid=IN:en",
}

PIB_RSS_URL = "https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3"
GDELT_DOC_URL = "https://api.gdeltproject.org/api/v2/doc/doc?query=India%20OR%20Gujarat&mode=artlist&maxrecords=15&format=json"

SENSITIVE_RE = re.compile(r"\b(riot|communal|sectarian|sexual assault|rape|minor|juvenile|election day|death toll)\b", re.I)


def _clean_headline(raw: str) -> str:
    # Strip trailing " - Outlet Name" from Google News RSS titles
    return re.sub(r"\s+-\s+[^-]+$", "", (raw or "").strip()).strip()


def _strip_html(text: str) -> str:
    return re.sub(r"<[^>]+>", " ", text or "").strip()


def discover_free_news(category: Optional[str] = None, feed_key: str | None = None, sources=()) -> List[dict]:
    items: List[dict] = []
    disabled = {source.key for source in sources if not source.enabled}
    custom = [source for source in sources if source.enabled and source.url and source.category == category]
    for source in custom:
        try:
            for item in feed_entries(fetch_public_feed(source.url))[:15]:
                headline = _clean_headline(item.get("title", ""))
                if headline:
                    items.append({
                        "title": headline, "category": category, "region": category if category in {"Gujarat", "World"} else "India",
                        "raw_summary": _strip_html(item.get("summary", ""))[:500],
                        "source": source.name, "source_url": item.get("link"),
                    })
        except FeedError:
            logger.warning("Custom RSS source %s could not be read", source.id)
    if category:
        feed = GOOGLE_NEWS_FEEDS.get(feed_key or category) or (
            f"https://news.google.com/rss/search?q={quote_plus(category)}+when:1d&hl=en-IN&gl=IN&ceid=IN:en"
        )
        targets = {category: feed}
    else:
        targets = GOOGLE_NEWS_FEEDS

    with httpx.Client(timeout=12.0, follow_redirects=True, headers={"User-Agent": "KalpitNewsBot/1.0"}) as client:
        for cat, url in targets.items() if "google" not in disabled else ():
            try:
                resp = client.get(url)
                if resp.status_code != 200:
                    logger.warning("feed %s returned HTTP %s", cat, resp.status_code)
                    continue
                for entry in feedparser.parse(resp.text).entries[:30]:
                    title = _clean_headline(entry.get("title", ""))
                    if len(title) > 20:
                        items.append({
                            "title": title,
                            "category": cat,
                            "region": "Gujarat" if cat == "Gujarat" else ("World" if cat == "World" else "India"),
                            "raw_summary": _strip_html(entry.get("summary", ""))[:500],
                            "source": "Google News RSS",
                            "source_url": entry.get("link"),
                        })
            except Exception:
                logger.exception("feed fetch failed: %s", cat)

        if "pib" not in disabled and (not category or (feed_key or category) == "India"):
            try:
                pib = client.get(PIB_RSS_URL)
                if pib.status_code == 200:
                    for entry in feedparser.parse(pib.text).entries[:5]:
                        title = _clean_headline(entry.get("title", ""))
                        if len(title) > 20:
                            items.append({
                                "title": title,
                                "category": category or "India",
                                "region": "India",
                                "raw_summary": _strip_html(entry.get("summary", ""))[:500],
                                "source": "PIB RSS",
                                "source_url": entry.get("link"),
                            })
            except Exception:
                logger.exception("PIB feed fetch failed")

        try:
            # This feed only searches India/Gujarat; never label it as another topic.
            if "gdelt" in disabled or (feed_key or category) not in (None, "India", "Gujarat"):
                return items
            gd = client.get(GDELT_DOC_URL)
            if gd.status_code == 200:
                for art in (gd.json().get("articles") or [])[:6]:
                    title = _clean_headline(art.get("title", ""))
                    if len(title) > 20:
                        items.append({
                            "title": title,
                            "category": category or "India",
                            "region": "India" if "india" in title.lower() else "World",
                            "raw_summary": "",
                            "source": "GDELT 2.0",
                            "source_url": art.get("url"),
                        })
        except Exception:
            logger.exception("GDELT fetch failed")

    return items


def _fetch_tavily_research(query: str) -> tuple[str, str | None]:
    if not settings.TAVILY_API_KEY:
        return "", None
    try:
        r = httpx.post(
            "https://api.tavily.com/search",
            json={"api_key": settings.TAVILY_API_KEY, "query": query, "search_depth": "basic", "max_results": 3},
            timeout=15.0,
        )
        record_provider_response("Tavily", r.status_code)
        if r.status_code == 200:
            results = [result for result in r.json().get("results", []) if result.get("content")]
            snippets = [result["content"][:500] for result in results]
            return "\n".join(snippets), next((result["url"] for result in results if result.get("url")), None)
        logger.warning("tavily HTTP %s", r.status_code)
    except httpx.RequestError:
        record_provider_response("Tavily", None)
        logger.exception("tavily request failed")
    except Exception:
        logger.exception("tavily request failed")
    return "", None


def _fetch_tavily_context(query: str) -> str:
    return _fetch_tavily_research(query)[0]


def _research_brief(headline: str, category: str, feed_key: str | None = None, sources=()) -> tuple[str, str | None]:
    context, url = _fetch_tavily_research(headline)
    if context:
        return context, url
    terms = title_tokens(headline)
    matches = [
        candidate for candidate in discover_free_news(category, feed_key, sources)
        if title_tokens(candidate["title"]) & terms
    ]
    matches.sort(key=lambda candidate: len(title_tokens(candidate["title"]) & terms), reverse=True)
    if not matches or len(title_tokens(matches[0]["title"]) & terms) < min(2, len(terms)):
        return "", None
    match = matches[0]
    return "\n".join(filter(None, [match["title"], match.get("raw_summary")])), match.get("source_url")


def _parse_llm_json(content: str) -> Optional[dict]:
    content = (content or "").strip()
    content = re.sub(r"^```(?:json)?|```$", "", content, flags=re.M).strip()
    try:
        return json.loads(content)
    except Exception:
        match = re.search(r"\{.*\}", content, re.S)
        if match:
            try:
                return json.loads(match.group(0))
            except Exception:
                return None
    return None


NVIDIA_FALLBACK_MODELS: Tuple[str, ...] = (
    "nvidia/nemotron-3.5-lightning-30b-a3b",
    "nvidia/nemotron-3.5-super-vl-120b-a12b",
)


def _write_with_nvidia(headline: str, category: str, context_text: str, language: str = "en", article_type: str = "REPORT") -> Optional[dict]:
    if not settings.NVIDIA_API_KEY or "placeholder" in settings.NVIDIA_API_KEY:
        logger.warning("NVIDIA_API_KEY missing; cannot draft articles")
        return None
    prompt = (
        f"You are a senior editor at Kalpit News. Write an original factual news report in language {language}.\n"
        f"Headline topic: {headline}\nCategory: {category}\nEditorial format: {article_type}\n"
        f"Context facts:\n{context_text[:2500]}\n\n"
        "Rules: Use only facts present in the context. Do not invent quotes, figures, names or dates. "
        "If the context is thin, keep the report short and say what is not yet known. "
        "Never name news outlets, websites, or journalists. No URLs. Neutral factual tone. "
        "Return strict JSON only with keys: title, summary (2-3 sentences), body_markdown "
        "(with ## headings), key_takeaways (array of 3), faq (array of 2 objects {q,a}), tags (array of 4)."
    )
    models_to_try = list(dict.fromkeys(m for m in (settings.NVIDIA_MODEL_NAME, *NVIDIA_FALLBACK_MODELS) if m))
    url = f"{settings.NVIDIA_BASE_URL.rstrip('/')}/chat/completions"
    headers = {"Authorization": f"Bearer {settings.NVIDIA_API_KEY}", "Content-Type": "application/json"}
    for model_name in models_to_try:
        try:
            r = httpx.post(
                url,
                headers=headers,
                json={
                    "model": model_name,
                    "messages": [{"role": "user", "content": prompt}],
                    "temperature": settings.LLM_TEMPERATURE,
                    "max_tokens": settings.LLM_MAX_TOKENS,
                },
                timeout=float(settings.LLM_TIMEOUT),
            )
            record_provider_response("NVIDIA NIM", r.status_code)
            if r.status_code != 200:
                logger.warning("LLM HTTP %s (%s): %s", r.status_code, model_name, r.text[:200])
                if r.status_code in (401, 403):
                    return None
                continue
            payload = r.json()
            record_tokens(payload)
            parsed = _parse_llm_json(payload["choices"][0]["message"].get("content") or "")
            if parsed:
                return parsed
            logger.warning("LLM returned unparseable JSON (%s)", model_name)
        except httpx.RequestError:
            record_provider_response("NVIDIA NIM", None)
            logger.exception("LLM request failed (%s)", model_name)
        except Exception:
            logger.exception("LLM request failed (%s)", model_name)
    return None


def completeness_score(body: str, summary: str, takeaways: list, faq: list, has_context: bool) -> float:
    """Transparent checklist score (0-10), not a model rating."""
    score = 5.0
    words = len(body.split())
    if words >= 500:
        score += 1.5
    elif words >= 250:
        score += 0.75
    if 80 <= len(summary) <= 400:
        score += 1.0
    if len(takeaways) >= 3:
        score += 1.0
    if len(faq) >= 2:
        score += 1.0
    if has_context:
        score += 0.5
    return round(min(score, 10.0), 1)


def _published_today_count(db: Session) -> int:
    return (
        db.query(func.count(NewsArticle.id))
        .filter(NewsArticle.published_at >= ist_today_start_utc(), NewsArticle.status == "PUBLISHED")
        .scalar()
        or 0
    )


def _recent_token_sets(db: Session) -> list:
    rows = (
        db.query(NewsArticle.title)
        .filter(NewsArticle.created_at >= utcnow() - timedelta(hours=72))
        .all()
    )
    return [title_tokens(r[0]) for r in rows]


def _draft_and_store(
    db: Session, cand: dict, article_type: str, topic_override: Optional[str], recent_sets: list,
    *, language: str = "en", mode: str | None = None, progress: Callable[[str], None] | None = None,
) -> Tuple[Optional[NewsArticle], str]:
    cat = cand["category"]
    headline = cand["title"]
    record_stage("research", headline)
    if progress:
        progress("research")
    if mode:
        tavily_ctx, research_url = _research_brief(headline, cat, cand.get("feed_key"), cand.get("sources", ()))
    else:
        tavily_ctx, research_url = _fetch_tavily_context(headline), None
    raw_ctx = cand.get("raw_summary", "")
    combined_ctx = f"{raw_ctx}\n{tavily_ctx}".strip()

    record_stage("write")
    if progress:
        progress("write")
    llm_out = _write_with_nvidia(
        headline, cat, combined_ctx or "No corroborating source was found. Treat the submitted brief as unverified.",
        language=language, article_type=cand.get("topic_angle") or article_type,
    )
    if not isinstance(llm_out, dict) or not llm_out.get("body_markdown") or not llm_out.get("summary"):
        return None, "llm_failed"

    record_stage("gate")
    if progress:
        progress("gate")
    final_title = str(llm_out.get("title") or headline).strip()[:300] or headline[:300]
    # The rewritten title can collide with an article already published from another feed item.
    if db.query(NewsArticle.id).filter(NewsArticle.dedupe_key == dedupe_key(final_title)).first():
        record_dedup("draft_duplicates")
        return None, "duplicate_after_draft"
    if is_near_duplicate(final_title, recent_sets, settings.NEAR_DUPLICATE_THRESHOLD):
        record_dedup("draft_duplicates")
        return None, "duplicate_after_draft"
    summary = str(llm_out["summary"]).strip()[:800]
    body = str(llm_out["body_markdown"]).strip()
    raw_takeaways = llm_out.get("key_takeaways")
    raw_faq = llm_out.get("faq")
    raw_tags = llm_out.get("tags")
    takeaways = [t.strip() for t in raw_takeaways if isinstance(t, str) and t.strip()][:5] if isinstance(raw_takeaways, list) else []
    faq = [
        {"q": str(f.get("q", "")).strip(), "a": str(f.get("a", "")).strip()}
        for f in (raw_faq if isinstance(raw_faq, list) else [])
        if isinstance(f, dict) and f.get("q") and f.get("a")
    ][:5]
    tags_list = [t.strip() for t in raw_tags if isinstance(t, str) and t.strip()][:6] if isinstance(raw_tags, list) else []
    tags_list = tags_list or [cat, "Kalpit News"]

    if not body or not summary:
        return None, "llm_failed"
    score = completeness_score(body, summary, takeaways, faq, bool(combined_ctx))
    sensitive = bool(SENSITIVE_RE.search(f"{headline} {final_title} {body}"))
    checks = {
        "research_found": bool(combined_ctx),
        "minimum_score_met": score >= settings.DEFAULT_QUALITY_THRESHOLD,
        "sensitivity_check_passed": not sensitive,
    }
    status = "IN_REVIEW" if sensitive else "PUBLISHED"
    if mode == "draft":
        status = "DRAFT"
    elif mode and not all(checks.values()):
        status = "IN_REVIEW"
    elif mode == "buffer":
        status = "READY"

    slug = slugify(final_title)
    if db.query(NewsArticle.id).filter(NewsArticle.slug == slug).first():
        slug = f"{slug}-{uuid4().hex[:8]}"
        record_dedup("slug_fixes")

    record_stage("image")
    if progress:
        progress("image")
    img_url, img_attr = fetch_news_image(final_title, cat, exclude_urls=get_used_image_urls(db))
    record_stage("store")
    now = utcnow()
    if cand.get("category_id"):
        category_row = (
            db.query(NewsCategory).filter_by(id=cand["category_id"])
            .populate_existing().with_for_update().first()
        )
        cat = category_row.name if category_row else default_category(db)

    art = NewsArticle(
        slug=slug,
        article_code=uuid4().hex,
        title=final_title,
        summary=summary,
        content=body,
        category=cat,
        article_type=cand.get("topic_angle") or (article_type if topic_override else ("BREAKING" if "breaking" in final_title.lower() else "REPORT")),
        region=cand.get("region", "India"),
        status=status,
        language=language,
        quality_score=score,
        generation_report=json.dumps({
            "score": score, "threshold": settings.DEFAULT_QUALITY_THRESHOLD, "checks": checks,
        }) if mode else None,
        word_count=len(body.split()),
        primary_image_url=img_url,
        image_attribution=img_attr,
        key_takeaways=json.dumps(takeaways),
        faq=json.dumps(faq),
        tags=", ".join(tags_list)[:450],
        source_url=(cand.get("source_url") or research_url or None),
        dedupe_key=dedupe_key(headline),
        published_at=now if status == "PUBLISHED" else null(),
        created_at=now,
    )
    db.add(art)
    db.flush()
    art.article_code = f"KN-{ist_date_str(now)}-{art.id:04d}"
    if cand.get("topic_id"):
        db.query(PipelineTopic).filter_by(id=cand["topic_id"], used_at=None).update({
            PipelineTopic.used_at: now, PipelineTopic.article_code: art.article_code,
        }, synchronize_session=False)
    db.commit()
    db.refresh(art)
    if status == "PUBLISHED":
        notify_subscribers_async([art.id], respect_cooldown=True)
    return art, {
        "PUBLISHED": "published", "IN_REVIEW": "held_for_review", "READY": "ready", "DRAFT": "draft",
    }[status]


def run_news_cycle_detailed(
    db: Session,
    category: Optional[str] = None,
    topic_override: Optional[str] = None,
    article_type: str = "REPORT",
    *,
    language: str = "en",
    mode: str | None = None,
    progress: Callable[[str], None] | None = None,
) -> Tuple[Optional[NewsArticle], str]:
    """Run one discovery+draft cycle. Returns (article or None, reason)."""
    if not topic_override:
        if _published_today_count(db) >= get_publishing_settings(db)["daily_limit"]:
            return None, "daily_limit_reached"
        ready = (
            db.query(NewsArticle).filter(NewsArticle.status == "READY", NewsArticle.deleted_at.is_(None))
            .order_by(NewsArticle.created_at, NewsArticle.id).with_for_update(skip_locked=True).first()
        )
        if ready:
            record_stage("publish", ready.title)
            ready.status = "PUBLISHED"
            ready.published_at = utcnow()
            db.commit()
            db.refresh(ready)
            notify_subscribers_async([ready.id], respect_cooldown=True)
            return ready, "published"

    taxonomy_category = db.query(NewsCategory).filter_by(name=category).first() if category else None
    if not taxonomy_category:
        category = default_category(db)
        taxonomy_category = db.query(NewsCategory).filter_by(name=category).first()
    feed_key = taxonomy_category.feed_key if taxonomy_category else None
    sources = db.query(PipelineSource).order_by(PipelineSource.id).all()
    if topic_override:
        candidates = [{
            "title": topic_override.strip(),
            "category": category,
            "region": "India",
            "raw_summary": "",
            "source_url": None,
        }]
    else:
        record_stage("discover")
        candidates = discover_free_news(category=category, feed_key=feed_key, sources=sources)
        topics = (
            db.query(PipelineTopic).filter_by(category=category, used_at=None)
            .order_by(PipelineTopic.id).limit(100).all()
        )
        for candidate in candidates:
            headline = f" {normalize_title(candidate['title'])} "
            matched = next((topic for topic in topics if f" {normalize_title(topic.entity)} " in headline), None)
            if matched:
                candidate.update(topic_id=matched.id, topic_angle=matched.angle)
        candidates.sort(key=lambda candidate: "topic_id" not in candidate)

    existing_keys = {r[0] for r in db.query(NewsArticle.dedupe_key).filter(NewsArticle.dedupe_key.isnot(None)).all()}
    recent_sets = _recent_token_sets(db)
    threshold = settings.NEAR_DUPLICATE_THRESHOLD
    attempts = 0
    last_reason = "no_new_items"

    for cand in candidates:
        cand["category_id"] = taxonomy_category.id if taxonomy_category else None
        cand["feed_key"] = feed_key
        cand["sources"] = sources
        if attempts >= settings.MAX_CANDIDATES_PER_CYCLE:
            break
        title = cand["title"]
        key = dedupe_key(title)
        if cand.get("source_url") and db.query(NewsArticle.id).filter(NewsArticle.source_url == cand["source_url"]).first():
            record_dedup("source_duplicates")
            continue
        if key in existing_keys or is_near_duplicate(title, recent_sets, threshold):
            record_dedup("story_duplicates")
            continue

        attempts += 1
        art, reason = _draft_and_store(
            db, cand, article_type, topic_override, recent_sets, language=language, mode=mode, progress=progress,
        )
        if art is not None:
            recent_sets.append(title_tokens(art.title))
            return art, reason
        logger.info("candidate skipped (%s): %s", reason, title[:80])
        last_reason = reason
        existing_keys.add(key)  # don't retry the same headline in this cycle

    return None, last_reason if attempts else "no_new_items"


def run_news_cycle(
    db: Session,
    category: Optional[str] = None,
    topic_override: Optional[str] = None,
    article_type: str = "REPORT",
) -> Optional[NewsArticle]:
    art, _ = run_news_cycle_detailed(db, category=category, topic_override=topic_override, article_type=article_type)
    return art


def run_tracked_cycle(db, *, trigger, category=None, topic_override=None, **options):
    return track_cycle(
        lambda: run_news_cycle_detailed(db, category=category, topic_override=topic_override, **options),
        trigger=trigger, category=category, brief=topic_override,
    )
