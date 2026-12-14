import re
from datetime import date, datetime, time, timedelta, timezone
from typing import Optional
from urllib.parse import parse_qs, urlsplit
import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy import String, case, func
from sqlalchemy.orm import Session
from app.api.routes.auth import require_admin
from app.config import get_settings
from app.database.models import AutomationFailure, NewsArticle, ReaderUser, TrafficEvent
from app.database.session import get_db
from app.utils.timeutil import IST, ist_iso, ist_today_start_utc, utcnow

router = APIRouter(prefix="/analytics", tags=["Analytics"])


def _visit_display_name(path: str, title: str | None) -> str:
    if title:
        return title
    clean = (path or "/").strip()
    if clean in ("/", "/app", "/app/"):
        return "Home Page"
    if clean == "/latest":
        return "All News"
    if clean.startswith("/category/"):
        slug = clean[len("/category/"):].strip("/")
        return f"Category: {slug.replace('-', ' ').title()}" if slug else "Category"
    return clean


def _signed_in_reader_name(request: Request, db: Session) -> str | None:
    tok = request.cookies.get("kalpit_reader_session")
    if not tok:
        return None
    try:
        claims = jwt.decode(tok, get_settings().JWT_SECRET_KEY, algorithms=[get_settings().JWT_ALGORITHM])
    except jwt.PyJWTError:
        return None
    if claims.get("role") == "READER" and claims.get("sub"):
        user = db.query(ReaderUser).filter(ReaderUser.email == claims["sub"]).first()
        if user:
            return (user.name or user.email or "").strip()[:160] or None
    return None


def referrer_host(value):
    if not value:
        return None
    try:
        return urlsplit(value if "://" in value else "//" + value).hostname
    except ValueError:
        return None


@router.get("/dashboard", dependencies=[Depends(require_admin)])
def dashboard_analytics(db: Session = Depends(get_db)):
    now = utcnow()
    since = now - timedelta(hours=24)
    today = ist_today_start_utc()
    first_day = today - timedelta(days=29)
    starts = [first_day + timedelta(days=index) for index in range(30)]
    bucket = case(*[
        (TrafficEvent.created_at < start + timedelta(days=1), index)
        for index, start in enumerate(starts)
    ])
    traffic = db.query(TrafficEvent).filter(TrafficEvent.device_name != "Bot", TrafficEvent.created_at <= now)
    counts = dict(
        traffic.with_entities(bucket, func.count(TrafficEvent.id))
        .filter(TrafficEvent.created_at >= first_day)
        .group_by(bucket)
        .all()
    )
    daily_visits = [{"date": ist_iso(start)[:10], "visits": counts.get(index, 0)} for index, start in enumerate(starts)]
    recent_traffic = traffic.filter(TrafficEvent.created_at >= since)
    recorded_article_traffic = (
        recent_traffic.join(NewsArticle, NewsArticle.slug == TrafficEvent.article_slug)
        .filter(NewsArticle.status == "PUBLISHED")
    )
    visits = func.count(TrafficEvent.id)
    readers = func.count(func.distinct(func.coalesce(TrafficEvent.session_id, func.cast(TrafficEvent.id, String))))
    avg_read = func.avg(func.nullif(TrafficEvent.duration_seconds, 0))
    total_read = func.coalesce(func.sum(TrafficEvent.duration_seconds), 0)
    top_articles = (
        recorded_article_traffic.with_entities(
            NewsArticle.slug,
            NewsArticle.title,
            NewsArticle.category,
            readers,
            visits,
            avg_read,
            total_read,
        )
        .group_by(NewsArticle.slug, NewsArticle.title, NewsArticle.category)
        .order_by(readers.desc(), visits.desc(), NewsArticle.slug)
        .limit(10)
        .all()
    )
    category_visits = dict(
        recorded_article_traffic.with_entities(NewsArticle.category, visits)
        .group_by(NewsArticle.category)
        .all()
    )
    category_published = dict(
        db.query(NewsArticle.category, func.count(NewsArticle.id))
        .filter(NewsArticle.status == "PUBLISHED", NewsArticle.published_at >= since, NewsArticle.published_at <= now)
        .group_by(NewsArticle.category)
        .all()
    )
    categories = sorted(category_visits.keys() | category_published.keys(), key=lambda name: (-category_visits.get(name, 0), str(name)))
    outcome = func.coalesce(AutomationFailure.outcome, "failed")
    recent_outcomes = db.query(AutomationFailure).filter(AutomationFailure.created_at >= since)
    outcome_counts = dict(recent_outcomes.with_entities(outcome, func.count(AutomationFailure.id)).group_by(outcome).all())
    alerts = (
        recent_outcomes.filter(outcome == "failed")
        .order_by(AutomationFailure.created_at.desc(), AutomationFailure.id.desc())
        .limit(8)
        .all()
    )
    today_rows = (
        traffic.filter(TrafficEvent.created_at >= today)
        .outerjoin(NewsArticle, NewsArticle.slug == TrafficEvent.article_slug)
        .with_entities(
            TrafficEvent.id,
            TrafficEvent.path,
            TrafficEvent.article_slug,
            TrafficEvent.reader_name,
            TrafficEvent.device_name,
            TrafficEvent.source_name,
            TrafficEvent.duration_seconds,
            TrafficEvent.created_at,
            NewsArticle.title,
            NewsArticle.category,
        )
        .order_by(TrafficEvent.created_at.desc(), TrafficEvent.id.desc())
        .limit(100)
        .all()
    )
    return {
        "daily_visits": daily_visits,
        "visits_today": daily_visits[-1]["visits"],
        "today_visits": [
            {
                "id": ev_id,
                "name": _visit_display_name(ev_path, art_title),
                "path": ev_path,
                "article_slug": ev_slug,
                "category": art_cat,
                "reader_name": reader_name,
                "device": device_name,
                "source": source_name,
                "duration_seconds": dur or 0,
                "visited_at": ist_iso(created_at),
            }
            for ev_id, ev_path, ev_slug, reader_name, device_name, source_name, dur, created_at, art_title, art_cat in today_rows
        ],
        "top_articles": [
            {
                "rank": idx,
                "slug": slug,
                "title": title,
                "category": category,
                "readers": reader_count,
                "visits": visit_count,
                "avg_read_seconds": round(avg_sec) if avg_sec else 0,
                "total_read_seconds": int(tot_sec or 0),
            }
            for idx, (slug, title, category, reader_count, visit_count, avg_sec, tot_sec) in enumerate(top_articles, start=1)
        ],
        "category_performance": [
            {"category": name or "Uncategorized", "visits": category_visits.get(name, 0), "published": category_published.get(name, 0)}
            for name in categories
        ],
        "outcomes": {
            "published": outcome_counts.get("published", 0),
            "held": outcome_counts.get("held_for_review", 0),
            "failed": outcome_counts.get("failed", 0),
        },
        "alerts": [{"id": row.id, "reason": row.reason, "time": ist_iso(row.created_at)} for row in alerts],
    }


class TrackRequest(BaseModel):
    path: str = "/"
    search: Optional[str] = ""
    referrer: Optional[str] = ""
    article_slug: Optional[str] = None
    timezone: Optional[str] = ""
    session_id: Optional[str] = None
    is_heartbeat: bool = False


_SOCIAL_DOMAINS = {
    "facebook.com": "Facebook",
    "fb.com": "Facebook",
    "instagram.com": "Instagram",
    "t.co": "X",
    "twitter.com": "X",
    "x.com": "X",
    "linkedin.com": "LinkedIn",
    "lnkd.in": "LinkedIn",
    "youtube.com": "YouTube",
    "youtu.be": "YouTube",
    "whatsapp.com": "WhatsApp",
    "wa.me": "WhatsApp",
    "t.me": "Telegram",
    "telegram.org": "Telegram",
    "reddit.com": "Reddit",
    "threads.net": "Threads",
    "pinterest.com": "Pinterest",
}
_SOCIAL_TOKENS = {
    "facebook": "Facebook",
    "fb": "Facebook",
    "instagram": "Instagram",
    "ig": "Instagram",
    "twitter": "X",
    "x": "X",
    "linkedin": "LinkedIn",
    "youtube": "YouTube",
    "whatsapp": "WhatsApp",
    "telegram": "Telegram",
    "reddit": "Reddit",
    "threads": "Threads",
    "pinterest": "Pinterest",
    "social": "Social Media",
}
_SEARCH_TOKENS = {
    "google": "Google",
    "bing": "Bing",
    "duckduckgo": "DuckDuckGo",
    "yahoo": "Yahoo",
    "brave": "Brave Search",
}
_EMAIL_DOMAINS = ("mail.google.com", "outlook.live.com", "outlook.office.com", "mail.yahoo.com", "mail.proton.me")


def _match_domain(host: str, domain: str) -> bool:
    return host == domain or host.endswith("." + domain)


def classify_source(ref: str = "", ua: str = "", search: str = "", site_host: str = ""):
    r = (referrer_host(ref) or "").lower()
    if site_host and r == site_host.split(":", 1)[0].lower():
        r = ""
    u = (ua or "").lower()
    if "gptbot" in u or "oai-searchbot" in u:
        return "ChatGPT (AI Crawler)", "ai_crawler"
    if "perplexitybot" in u:
        return "Perplexity (AI Crawler)", "ai_crawler"
    if "claudebot" in u:
        return "Claude (AI Crawler)", "ai_crawler"
    if "googlebot" in u:
        return "Googlebot", "search_crawler"
    if "bingbot" in u:
        return "Bingbot", "search_crawler"

    params = parse_qs((search or "").lstrip("?"))
    utm_source = (params.get("utm_source", [""])[0] or "").strip().lower()
    utm_medium = (params.get("utm_medium", [""])[0] or "").strip().lower()
    if utm_medium in {"email", "e-mail", "newsletter"} or utm_source in {"email", "newsletter", "mailchimp", "sendgrid", "brevo"} or "mc_cid" in params:
        return "Email", "email"
    if utm_source in _SOCIAL_TOKENS or utm_medium in {"social", "social-media", "social_media", "sm"} or "fbclid" in params or "igshid" in params:
        return _SOCIAL_TOKENS.get(utm_source, "Social Media"), "social"
    if utm_source in _SEARCH_TOKENS or utm_medium in {"organic", "cpc", "search"} or "gclid" in params:
        return _SEARCH_TOKENS.get(utm_source, "Google"), "search_engine"
    if utm_source in {"chatgpt", "openai"}:
        return "ChatGPT", "ai_search"
    if utm_source == "perplexity":
        return "Perplexity", "ai_search"
    if utm_source == "claude":
        return "Claude", "ai_search"
    if utm_medium == "referral" or utm_source:
        return "Referral", "referral"

    if r in {"chatgpt.com", "chat.openai.com", "openai.com"} or r.endswith((".chatgpt.com", ".openai.com")):
        return "ChatGPT", "ai_search"
    if r == "perplexity.ai" or r.endswith(".perplexity.ai"):
        return "Perplexity", "ai_search"
    if r == "claude.ai" or r.endswith(".claude.ai"):
        return "Claude", "ai_search"
    if any(_match_domain(r, dom) for dom in _EMAIL_DOMAINS):
        return "Email", "email"
    for dom, label in _SOCIAL_DOMAINS.items():
        if _match_domain(r, dom):
            return label, "social"
    if re.search(r"(?:^|\.)google\.[a-z]{2,}(?:\.[a-z]{2})?$", r):
        return "Google", "search_engine"
    for domain, brand in (("bing.com", "Bing"), ("duckduckgo.com", "DuckDuckGo"), ("search.yahoo.com", "Yahoo"), ("search.brave.com", "Brave Search")):
        if _match_domain(r, domain):
            return brand, "search_engine"
    if r:
        return "Referral", "referral"
    return "Direct", "direct"


def detect_device(ua: str = "") -> str:
    u = (ua or "").lower()
    if "bot" in u or "crawler" in u:
        return "Bot"
    if "ipad" in u or "tablet" in u or ("android" in u and "mobile" not in u):
        return "Tablet"
    if "mobile" in u or "android" in u or "iphone" in u:
        return "Mobile"
    return "Desktop"


@router.post("/track")
def track(payload: TrackRequest, request: Request, db: Session = Depends(get_db)):
    ua = request.headers.get("user-agent", "")
    sname, stype = classify_source(payload.referrer or "", ua, payload.search or "", request.headers.get("host", ""))
    session_id = (payload.session_id or "")[:120] or None
    path = (payload.path or "/").split("?", 1)[0].split("#", 1)[0][:300] or "/"
    now = utcnow()
    if payload.is_heartbeat:
        if not session_id:
            return {"recorded": False}
        ev = (
            db.query(TrafficEvent)
            .filter(TrafficEvent.session_id == session_id, TrafficEvent.path == path)
            .order_by(TrafficEvent.created_at.desc(), TrafficEvent.id.desc())
            .with_for_update()
            .first()
        )
        if not ev or not ev.last_seen_at:
            return {"recorded": False}
        elapsed = (now - ev.last_seen_at).total_seconds()
        if elapsed < 3:
            return {"recorded": False}
        ev.duration_seconds = min(3600, (ev.duration_seconds or 0) + min(60, max(1, int(round(elapsed)))))
        ev.last_seen_at = now
        db.commit()
        return {"recorded": True, "duration_seconds": ev.duration_seconds}

    country = city = None
    if get_settings().ANALYTICS_TRUST_GEO_HEADERS:
        code = request.headers.get("cf-ipcountry", "").strip().upper()
        if len(code) == 2 and code.isascii() and code.isalpha() and code not in {"XX", "T1"}:
            country = code
            city = request.headers.get("cf-ipcity", "").strip()[:100] or None
            if city:
                try:
                    city = city.encode("latin-1").decode("utf-8")
                except UnicodeError:
                    pass
    ev = TrafficEvent(
        source_name=sname,
        source_type=stype,
        referrer=(referrer_host(payload.referrer) or "")[:253] or None,
        user_agent=ua[:300] or None,
        path=path,
        article_slug=(payload.article_slug or "")[:500] or None,
        device_name=detect_device(ua),
        location=country or "Unknown",
        country_code=country,
        city=city,
        session_id=session_id,
        reader_name=_signed_in_reader_name(request, db),
    )
    db.add(ev)
    db.commit()
    return {"recorded": True, "source_name": sname, "source_type": stype}


@router.get("/traffic")
def get_traffic(
    days: int = Query(30, ge=1, le=365),
    limit: int = Query(100, ge=1, le=200),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    db: Session = Depends(get_db),
    _: str = Depends(require_admin),
):
    if start_date and end_date and start_date > end_date:
        raise HTTPException(status_code=422, detail="Start date must be on or before end date.")
    filters = []
    if start_date:
        start = datetime.combine(start_date, time.min, IST).astimezone(timezone.utc).replace(tzinfo=None)
        filters.append(TrafficEvent.created_at >= start)
    elif not end_date:
        filters.append(TrafficEvent.created_at >= utcnow() - timedelta(days=days))
    if end_date:
        end = datetime.combine(end_date, time.max, IST).astimezone(timezone.utc).replace(tzinfo=None)
        filters.append(TrafficEvent.created_at <= end)
    total_visits = db.query(func.count(TrafficEvent.id)).filter(*filters).scalar() or 0
    active_sessions = (
        db.query(func.count(func.distinct(TrafficEvent.session_id)))
        .filter(TrafficEvent.last_seen_at >= utcnow() - timedelta(seconds=90), TrafficEvent.device_name != "Bot")
        .scalar()
        or 0
    )
    read_seconds = (
        db.query(func.avg(TrafficEvent.duration_seconds))
        .filter(*filters, TrafficEvent.article_slug.isnot(None), TrafficEvent.duration_seconds > 0, TrafficEvent.device_name != "Bot")
        .scalar()
    )
    src_rows = (
        db.query(TrafficEvent.source_name, TrafficEvent.source_type, func.count(TrafficEvent.id))
        .filter(*filters)
        .group_by(TrafficEvent.source_name, TrafficEvent.source_type)
        .order_by(func.count(TrafficEvent.id).desc())
        .all()
    )
    recent_rows = (
        db.query(TrafficEvent)
        .filter(*filters)
        .order_by(TrafficEvent.created_at.desc())
        .limit(limit)
        .all()
    )
    ai_visits = sum(c for _, st, c in src_rows if st in ("ai_search", "ai_crawler", "search_crawler"))
    search_visits = sum(c for _, st, c in src_rows if st in ("search_engine", "search_crawler"))
    return {
        "days": days,
        "total_visits": total_visits,
        "active_sessions": active_sessions,
        "summary": {"avg_duration_seconds": round(read_seconds) if read_seconds is not None else None},
        "ai_visits": ai_visits,
        "search_visits": search_visits,
        "sources": [{"source_name": n, "source_type": st, "count": c} for n, st, c in src_rows],
        "recent_events": [
            {
                "id": ev.id,
                "source_name": ev.source_name,
                "source_type": ev.source_type,
                "path": ev.path,
                "article_slug": ev.article_slug,
                "device_name": ev.device_name,
                "location": ev.location,
                "duration_seconds": ev.duration_seconds or 0,
                "created_at": ist_iso(ev.created_at),
            }
            for ev in recent_rows
        ],
    }
