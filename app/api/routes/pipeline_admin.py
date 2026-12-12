import json
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, HttpUrl
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.routes.auth import require_admin
from app.database.models import PipelineRun, PipelineSource, PipelineTopic
from app.database.session import get_db
from app.services.dedupe import normalize_title
from app.services.news_pipeline_service import GDELT_DOC_URL, GOOGLE_NEWS_FEEDS, PIB_RSS_URL
from app.services.pipeline_observability import DEDUP_COUNTS, STAGES
from app.services.pipeline_sources import FeedError, feed_entries, fetch_public_feed, validate_feed_url
from app.services.publishing_settings import cadence_interval
from app.services.scheduler_service import SchedulerService
from app.services.taxonomy import category_names
from app.utils.timeutil import ist_iso, ist_today_start_utc, utcnow

router = APIRouter(prefix="/admin/pipeline", tags=["Pipeline admin"], dependencies=[Depends(require_admin)])
TEST_URLS = {"google": GOOGLE_NEWS_FEEDS["India"], "pib": PIB_RSS_URL, "gdelt": GDELT_DOC_URL}
ANGLES = {"REPORT": "News report", "EXPLAINER": "Explainer", "BREAKING": "Breaking"}
STALE_AFTER = timedelta(hours=1)


class SourceForm(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=120)
    url: HttpUrl
    category: str


class SourceState(BaseModel):
    enabled: bool


class TopicForm(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    entity: str = Field(min_length=2, max_length=150)
    category: str
    angle: Literal["REPORT", "EXPLAINER", "BREAKING"]


def run_data(row):
    now = utcnow()
    status = row.status
    if status == "running" and row.updated_at < now - STALE_AFTER:
        status = "interrupted"
    return {
        "id": row.id, "trigger": row.trigger, "category": row.category, "topic": row.topic,
        "stage": row.stage, "status": status, "result": row.result, "article_code": row.article_code,
        "error": row.error or ("No recent engine update." if status == "interrupted" else None),
        "input_tokens": row.input_tokens, "output_tokens": row.output_tokens,
        "started_at": ist_iso(row.started_at),
        "latency_ms": max(0, int(((row.finished_at or (now if status == "running" else row.updated_at)) - row.started_at).total_seconds() * 1000)),
    }


@router.get("/overview")
def overview(db: Session = Depends(get_db)):
    now = utcnow()
    day = ist_today_start_utc()
    end = day + timedelta(days=1)
    runs = db.query(PipelineRun)
    active = runs.filter_by(status="running").filter(PipelineRun.updated_at >= now - STALE_AFTER).order_by(PipelineRun.started_at).all()
    totals = runs.with_entities(*[func.sum(getattr(PipelineRun, column)) for column in DEDUP_COUNTS]).filter(
        PipelineRun.started_at >= now - timedelta(hours=24)
    ).one()
    scheduler = SchedulerService.get_status()
    cadence = max(60, scheduler["interval_seconds"] or 300)
    next_slot = None
    if scheduler["is_running"] and scheduler["next_run_at"]:
        next_slot = datetime.fromisoformat(scheduler["next_run_at"]).astimezone(timezone.utc).replace(tzinfo=None)
    expected = int(scheduler["daily_limit"] * max(0, (now - day).total_seconds()) / 86400)
    slots = []
    if next_slot is not None:
        slot = max(now, next_slot)
        while slot < end:
            slots.append(ist_iso(slot))
            slot += timedelta(seconds=cadence_interval(cadence, scheduler.get("cadence_mode"), slot))
    scheduled_runs = (
        runs.filter_by(trigger="scheduled").filter(PipelineRun.started_at >= day, PipelineRun.started_at < end)
        .order_by(PipelineRun.started_at.desc()).all()
    )
    remaining = max(0, scheduler["daily_limit"] - scheduler["daily_published"])
    behind = max(0, expected - scheduler["daily_published"])
    return {
        "scheduler": scheduler,
        "stages": [{"id": key, "label": label, "active": sum(row.stage == key for row in active)} for key, label in STAGES.items()],
        "active": [run_data(row) for row in active],
        "dedup": dict(zip(DEDUP_COUNTS, (value or 0 for value in totals))),
        "schedule": {
            "runs": [run_data(row) for row in scheduled_runs], "upcoming": slots,
            "behind": behind, "remaining_to_target": remaining,
            "catch_up": (
                "Paused" if not scheduler["is_running"] else "Target reached" if not remaining else
                "Target exceeds remaining slots" if remaining > len(slots) else "Behind pace" if behind else "On track"
            ),
        },
    }


@router.get("/runs")
def list_runs(q: str = Query("", max_length=120), offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    query = db.query(PipelineRun)
    if q.strip():
        term = f"%{q.strip()}%"
        query = query.filter(or_(*(column.ilike(term) for column in (
            PipelineRun.topic, PipelineRun.category, PipelineRun.stage, PipelineRun.status,
            PipelineRun.result, PipelineRun.error, PipelineRun.article_code, PipelineRun.trigger,
        ))))
    total = query.count()
    rows = query.order_by(PipelineRun.started_at.desc(), PipelineRun.id.desc()).offset(offset).limit(50).all()
    return {"total": total, "runs": [run_data(row) for row in rows]}


def source_data(row):
    return {
        "id": row.id, "name": row.name, "url": row.url, "category": row.category, "enabled": row.enabled,
        "last_test_at": ist_iso(row.last_test_at), "last_test_result": row.last_test_result,
    }


def get_source(db, source_id):
    row = db.get(PipelineSource, source_id)
    if not row:
        raise HTTPException(404, "Feed not found.")
    return row


@router.get("/sources")
def list_sources(db: Session = Depends(get_db)):
    return [source_data(row) for row in db.query(PipelineSource).order_by(PipelineSource.id).all()]


@router.post("/sources", status_code=201)
def add_source(body: SourceForm, db: Session = Depends(get_db)):
    if body.category not in category_names(db):
        raise HTTPException(422, "Select a valid category.")
    url = str(body.url)
    if len(url) > 2048:
        raise HTTPException(422, "Feed URL is too long.")
    try:
        validate_feed_url(url)
    except FeedError as error:
        raise HTTPException(422, str(error)) from error
    row = PipelineSource(name=body.name, url=url, category=body.category)
    db.add(row)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, "This feed has already been added.") from error
    return source_data(row)


@router.patch("/sources/{source_id}")
def set_source_state(source_id: int, body: SourceState, db: Session = Depends(get_db)):
    row = get_source(db, source_id)
    row.enabled = body.enabled
    db.commit()
    return source_data(row)


@router.post("/sources/{source_id}/test")
def test_source(source_id: int, db: Session = Depends(get_db)):
    row = get_source(db, source_id)
    try:
        contents = fetch_public_feed(row.url or TEST_URLS[row.key])
        count = len(json.loads(contents).get("articles", [])) if row.key == "gdelt" else len(feed_entries(contents))
        row.last_test_result = f"Reachable · {count} entries"
    except (FeedError, ValueError, AttributeError) as error:
        row.last_test_result = str(error)[:200] if isinstance(error, FeedError) else "The source did not return the expected format."
    row.last_test_at = utcnow()
    db.commit()
    return source_data(row)


@router.get("/topics")
def list_topics(db: Session = Depends(get_db)):
    rows = db.query(PipelineTopic).order_by(PipelineTopic.id.desc()).all()
    return {
        "angles": [{"id": angle, "name": label,
                    "open": sum(row.angle == angle and row.used_at is None for row in rows),
                    "used": sum(row.angle == angle and row.used_at is not None for row in rows)}
                   for angle, label in ANGLES.items()],
        "entities": [{"id": row.id, "entity": row.entity, "category": row.category, "angle": row.angle,
                      "used_at": ist_iso(row.used_at), "article_code": row.article_code} for row in rows],
    }


@router.post("/topics", status_code=201)
def add_topic(body: TopicForm, db: Session = Depends(get_db)):
    if body.category not in category_names(db) or not normalize_title(body.entity):
        raise HTTPException(422, "Enter an entity and choose a valid category.")
    existing = db.query(PipelineTopic).filter(
        func.lower(PipelineTopic.entity) == body.entity.lower(), PipelineTopic.angle == body.angle,
        PipelineTopic.category == body.category, PipelineTopic.used_at.is_(None),
    ).first()
    if existing:
        raise HTTPException(409, "This entity and angle are already open in that category.")
    db.add(PipelineTopic(entity=body.entity, category=body.category, angle=body.angle))
    db.commit()
    return {"added": True}
