from datetime import date, datetime, time, timedelta, timezone
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import AuthorizedSession
from google.oauth2.service_account import Credentials
from requests import RequestException
from sqlalchemy import String, case, func, or_, text
from sqlalchemy.orm import Session

from app.api.routes.analytics import referrer_host
from app.api.routes.auth import require_admin
from app.config import get_settings
from app.database.models import NewsArticle, TrafficEvent
from app.database.session import get_db
from app.utils.timeutil import IST, ist_iso, ist_now, utcnow

router = APIRouter(prefix="/analytics/reports", tags=["Analytics reports"], dependencies=[Depends(require_admin)])
View = Literal["overview", "articles", "pages", "categories", "languages", "referrers", "search_engines", "ai_traffic", "devices", "locations", "keywords", "realtime"]


def date_range(days, start_date, end_date):
    today = ist_now().date()
    end = end_date or today
    start = start_date or end - timedelta(days=days - 1)
    if not 0 <= (end - start).days < 366 or end > today:
        raise HTTPException(422, "Choose a date range of up to 366 days ending today or earlier.")
    return start, end


def day_start(day):
    return datetime.combine(day, time.min, IST).astimezone(timezone.utc).replace(tzinfo=None)


def average_read():
    return func.avg(func.nullif(TrafficEvent.duration_seconds, 0))


def group_visits(query, label):
    visits = func.count(TrafficEvent.id)
    return [
        {"name": name, "visits": count}
        for name, count in query.with_entities(label, visits).group_by(label).order_by(visits.desc(), label).all()
    ]


def overview(db, visits, start, end):
    if db.get_bind().dialect.name == "postgresql":
        day = func.date(TrafficEvent.created_at + text("interval '330 minutes'"))
    else:
        day = func.date(TrafficEvent.created_at, "+330 minutes")
    count = func.count(TrafficEvent.id)
    grouped = {
        str(key): (total, sessions)
        for key, total, sessions in visits.with_entities(day, count, func.count(func.distinct(TrafficEvent.session_id))).group_by(day).all()
    }
    rows = []
    for offset in range((end - start).days + 1):
        key = (start + timedelta(days=offset)).isoformat()
        total, sessions = grouped.get(key, (0, 0))
        rows.append({"date": key, "visits": total, "sessions": sessions})
    total, sessions = visits.with_entities(count, func.count(func.distinct(TrafficEvent.session_id))).one()
    read_time = visits.filter(TrafficEvent.article_slug.isnot(None), TrafficEvent.device_name != "Bot").with_entities(average_read()).scalar()
    return {"rows": rows, "summary": {"visits": total, "sessions": sessions, "avg_read_seconds": round(read_time) if read_time else None}}


def article_report(visits):
    human_visits = visits.filter(TrafficEvent.article_slug.isnot(None), TrafficEvent.device_name != "Bot")
    count = func.count(TrafficEvent.id)
    readers = func.count(func.distinct(func.coalesce(TrafficEvent.session_id, func.cast(TrafficEvent.id, String))))
    total_read = func.coalesce(func.sum(TrafficEvent.duration_seconds), 0)
    rows = (
        human_visits
        .outerjoin(NewsArticle, NewsArticle.slug == TrafficEvent.article_slug)
        .with_entities(
            TrafficEvent.article_slug,
            NewsArticle.title,
            NewsArticle.category,
            readers,
            count,
            average_read(),
            total_read,
        )
        .group_by(TrafficEvent.article_slug, NewsArticle.title, NewsArticle.category)
        .order_by(readers.desc(), count.desc(), TrafficEvent.article_slug)
        .all()
    )
    report_rows = [
        {
            "rank": idx,
            "article": title or slug,
            "category": category or "—",
            "slug": slug,
            "readers": reader_count,
            "visits": total,
            "avg_read_seconds": round(avg) if avg else 0,
            "total_read_seconds": int(tot_sec or 0),
        }
        for idx, (slug, title, category, reader_count, total, avg, tot_sec) in enumerate(rows, start=1)
    ]
    unique_readers = human_visits.with_entities(readers).scalar() or 0
    total_article_visits = human_visits.with_entities(count).scalar() or 0
    avg_article_read = human_visits.with_entities(average_read()).scalar()
    return {
        "rows": report_rows,
        "summary": {
            "articles": len(report_rows),
            "readers": unique_readers,
            "visits": total_article_visits,
            "avg_read_seconds": round(avg_article_read) if avg_article_read else 0,
        },
    }


def referrer_report(visits, view):
    if view == "search_engines":
        visits = visits.filter(TrafficEvent.source_type.in_(("search_engine", "search_crawler")))
    elif view == "ai_traffic":
        visits = visits.filter(TrafficEvent.source_type.in_(("ai_search", "ai_crawler")))
    columns = (TrafficEvent.source_name, TrafficEvent.source_type, TrafficEvent.referrer)
    grouped = {}
    for source, kind, referrer, count in visits.with_entities(*columns, func.count(TrafficEvent.id)).group_by(*columns):
        key = (source or "Unknown", kind or "unknown", referrer_host(referrer) or "—")
        grouped[key] = grouped.get(key, 0) + count
    return [
        {"source": source, "type": kind, "referrer": host, "visits": count}
        for (source, kind, host), count in sorted(grouped.items(), key=lambda entry: (-entry[1], entry[0]))
    ]


def real_time(db):
    now = utcnow()
    active = db.query(TrafficEvent).filter(
        TrafficEvent.session_id.isnot(None),
        TrafficEvent.device_name != "Bot",
        TrafficEvent.last_seen_at >= now - timedelta(seconds=90),
        TrafficEvent.last_seen_at <= now,
    )
    sessions = active.with_entities(func.count(func.distinct(TrafficEvent.session_id))).scalar() or 0
    ranks = active.with_entities(
        TrafficEvent.path, TrafficEvent.device_name, TrafficEvent.source_name, TrafficEvent.last_seen_at,
        func.row_number().over(
            partition_by=TrafficEvent.session_id, order_by=(TrafficEvent.last_seen_at.desc(), TrafficEvent.id.desc()),
        ).label("rank"),
    ).subquery()
    rows = db.query(ranks).filter(ranks.c.rank == 1).order_by(ranks.c.last_seen_at.desc()).limit(100).all()
    return {
        "summary": {"active_sessions": sessions},
        "rows": [{"page": row.path, "device": row.device_name, "source": row.source_name, "last_seen": ist_iso(row.last_seen_at)} for row in rows],
        "time_zone": "IST",
    }


def search_keywords(start, end):
    settings = get_settings()
    if not settings.SEARCH_CONSOLE_SITE_URL or not settings.SEARCH_CONSOLE_CREDENTIALS_FILE:
        return {"rows": [], "notice": "Search Console is not configured.", "time_zone": "Pacific Time"}
    try:
        credentials = Credentials.from_service_account_file(
            settings.SEARCH_CONSOLE_CREDENTIALS_FILE, scopes=["https://www.googleapis.com/auth/webmasters.readonly"],
        )
        site = quote(settings.SEARCH_CONSOLE_SITE_URL, safe="")
        with AuthorizedSession(credentials) as client:
            response = client.post(
                f"https://www.googleapis.com/webmasters/v3/sites/{site}/searchAnalytics/query",
                json={"startDate": start.isoformat(), "endDate": end.isoformat(), "dimensions": ["query"], "type": "web", "rowLimit": 25000},
                timeout=12,
            )
            response.raise_for_status()
            rows = response.json().get("rows", [])
    except (OSError, ValueError, GoogleAuthError, RequestException) as error:
        raise HTTPException(502, "Search Console could not load keywords. Check the property and service account access.") from error
    return {
        "rows": [
            {"query": item["keys"][0], "clicks": item["clicks"], "impressions": item["impressions"],
             "ctr": round(item["ctr"] * 100, 2), "position": round(item["position"], 2)}
            for item in rows if item.get("keys")
        ],
        "time_zone": "Pacific Time",
    }


@router.get("/{view}")
def report(view: View, days: int = Query(30, ge=1, le=366), start_date: date | None = None, end_date: date | None = None, db: Session = Depends(get_db)):
    if view == "realtime":
        return real_time(db)
    start, end = date_range(days, start_date, end_date)
    period = {"start_date": start.isoformat(), "end_date": end.isoformat(), "time_zone": "IST"}
    if view == "keywords":
        return {**period, **search_keywords(start, end)}
    visits = db.query(TrafficEvent).filter(
        TrafficEvent.created_at >= day_start(start), TrafficEvent.created_at < day_start(end + timedelta(days=1)),
    )
    if view == "overview":
        return {**period, **overview(db, visits, start, end)}
    if view == "articles":
        return {**period, **article_report(visits)}
    elif view in {"referrers", "search_engines", "ai_traffic"}:
        rows = referrer_report(visits, view)
    elif view == "locations":
        country = func.coalesce(TrafficEvent.country_code, "Unknown")
        city = func.coalesce(TrafficEvent.city, "Unknown")
        count = func.count(TrafficEvent.id)
        rows = [{"country": c, "city": town, "visits": total} for c, town, total in (
            visits.with_entities(country, city, count).group_by(country, city).order_by(count.desc(), country, city).all()
        )]
    else:
        if view in {"categories", "languages"}:
            visits = visits.join(NewsArticle, NewsArticle.slug == TrafficEvent.article_slug)
            label = func.coalesce(NewsArticle.category, "Uncategorized") if view == "categories" else func.coalesce(NewsArticle.language, "en")
        elif view == "pages":
            label = case(
                (or_(TrafficEvent.article_slug.isnot(None), TrafficEvent.path.like("/news/%")), "Article"),
                (TrafficEvent.path.like("/category/%"), "Category"),
                (TrafficEvent.path == "/latest", "Archive"),
                (TrafficEvent.path.in_(("/", "/app", "/app/")), "Home"),
                (TrafficEvent.path.like("/admin%"), "Admin"),
                else_="Other",
            )
        else:
            label = func.coalesce(TrafficEvent.device_name, "Unknown")
        rows = group_visits(visits, label)
    return {**period, "rows": rows}
