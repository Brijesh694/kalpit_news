import re
from datetime import date, datetime, time, timedelta, timezone
from typing import Optional
from urllib.parse import urlsplit
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy import case, func
from sqlalchemy.orm import Session
from app.api.routes.auth import require_admin
from app.config import get_settings
from app.database.models import AutomationFailure, NewsArticle, TrafficEvent
from app.database.session import get_db
from app.utils.timeutil import IST, ist_iso, ist_today_start_utc, utcnow

router = APIRouter(prefix="/analytics", tags=["Analytics"])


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
    top_articles = (
        recorded_article_traffic.with_entities(NewsArticle.slug, NewsArticle.title, NewsArticle.category, visits)
        .group_by(NewsArticle.slug, NewsArticle.title, NewsArticle.category)
        .order_by(visits.desc(), NewsArticle.slug)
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
    return {
        "daily_visits": daily_visits,
        "visits_today": daily_visits[-1]["visits"],
        "top_articles": [{"slug": slug, "title": title, "category": category, "visits": count} for slug, title, category, count in top_articles],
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
    referrer: Optional[str] = ""
    article_slug: Optional[str] = None
    timezone: Optional[str] = ""
    session_id: Optional[str] = None
    is_heartbeat: bool = False


def classify_source(ref: str = "", ua: str = ""):
    r = referrer_host(ref) or ""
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
    if r in {"chatgpt.com", "chat.openai.com", "openai.com"} or r.endswith((".chatgpt.com", ".openai.com")):
        return "ChatGPT", "ai_search"
    if r == "perplexity.ai" or r.endswith(".perplexity.ai"):
        return "Perplexity", "ai_search"
    if re.search(r"(?:^|\.)google\.[a-z]{2,}(?:\.[a-z]{2})?$", r):
        return "Google", "search_engine"
    for domain, brand in (("bing.com", "Bing"), ("duckduckgo.com", "DuckDuckGo"), ("search.yahoo.com", "Yahoo"), ("search.brave.com", "Brave Search")):
        if r == domain or r.endswith("." + domain):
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
    sname, stype = classify_source(payload.referrer or "", ua)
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
        if elapsed < 20:
            return {"recorded": False}
        ev.duration_seconds = min(3600, (ev.duration_seconds or 0) + min(30, int(elapsed)))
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
