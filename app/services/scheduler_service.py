import asyncio
import logging
import os
import uuid
from datetime import timedelta
from typing import Optional

from sqlalchemy import func, or_, update

from app.config import get_settings
from app.database.models import AutomationFailure, AutomationState, NewsArticle
from app.database.session import SessionLocal
from app.services.news_pipeline_service import run_news_cycle_detailed, run_tracked_cycle
from app.services.publishing_settings import cadence_interval, get_publishing_settings
from app.services.platform_notifications import check_publishing_notifications
from app.services.taxonomy import scheduled_category
from app.utils.timeutil import ist_iso, ist_today_start_utc, utcnow

logger = logging.getLogger("kalpit.scheduler")
settings = get_settings()

_scheduler_task: Optional[asyncio.Task] = None
_stop_event: Optional[asyncio.Event] = None
OWNER = f"{os.getpid()}-{uuid.uuid4().hex[:8]}"
LEASE_SECONDS = 240  # shorter than the 5-minute cycle so a crashed worker never blocks for long


def _get_state(db) -> Optional[AutomationState]:
    return db.query(AutomationState).first()


def _try_acquire_lease(db) -> bool:
    """Only one worker/process runs a cycle at a time (safe with gunicorn multi-worker)."""
    now = utcnow()
    state = _get_state(db)
    if state is None:
        return False
    res = db.execute(
        update(AutomationState)
        .where(AutomationState.id == state.id)
        .where(or_(AutomationState.lease_until.is_(None), AutomationState.lease_until < now))
        .where(AutomationState.is_running.is_(True))
        .values(lease_owner=OWNER, lease_until=now + timedelta(seconds=LEASE_SECONDS))
    )
    db.commit()
    return res.rowcount == 1


def _release_lease(db) -> None:
    state = _get_state(db)
    if state and state.lease_owner == OWNER:
        state.lease_owner = None
        state.lease_until = None
        db.commit()


def run_cycle_once() -> dict:
    """One scheduled cycle. Safe to call from a worker thread; never raises."""
    db = SessionLocal()
    try:
        if not _try_acquire_lease(db):
            return {"skipped": "another worker holds the lease"}
        failure_reason = None
        outcome = None
        try:
            state = _get_state(db)
            category = scheduled_category(db, state.total_cycles or 0)
            art, reason = run_tracked_cycle(db, trigger="scheduled", category=category)
            result = f"{art.category}:{reason}:{art.article_code}" if art else f"{category}:{reason}"
            if not art and reason not in {"daily_limit_reached", "no_new_items"}:
                failure_reason = reason
            if art:
                outcome = reason
            error = None
        except Exception as exc:  # noqa: BLE001
            logger.exception("automation cycle crashed")
            db.rollback()
            result, error = "error", type(exc).__name__
            failure_reason = type(exc).__name__
        db.expire_all()
        state = _get_state(db)
        if state:
            state.last_run_at = utcnow()
            publishing = get_publishing_settings(db)
            interval = cadence_interval(state.interval_seconds or publishing["interval_seconds"], publishing["cadence_mode"])
            deadline = utcnow() + timedelta(seconds=interval)
            state.next_run_at = deadline if state.is_running else None
            state.total_cycles = (state.total_cycles or 0) + 1
            state.last_result = result[:200]
            state.last_error = error
            if failure_reason or outcome:
                db.add(AutomationFailure(reason=failure_reason or outcome, outcome=outcome or "failed"))
                db.query(AutomationFailure).filter(
                    AutomationFailure.created_at < utcnow() - timedelta(days=7)
                ).delete()
            db.commit()
        logger.info("automation cycle: %s", result)
        check_publishing_notifications()
        return {"result": result, "error": error}
    finally:
        try:
            _release_lease(db)
        finally:
            db.close()


class SchedulerService:
    @staticmethod
    def is_running() -> bool:
        return _scheduler_task is not None and not _scheduler_task.done()

    @staticmethod
    def get_status() -> dict:
        db = SessionLocal()
        try:
            state = _get_state(db)
            count = func.count(AutomationFailure.id)
            failures = (
                db.query(AutomationFailure.reason, count)
                .filter(
                    AutomationFailure.created_at >= utcnow() - timedelta(hours=24),
                    or_(AutomationFailure.outcome.is_(None), AutomationFailure.outcome == "failed"),
                )
                .group_by(AutomationFailure.reason)
                .order_by(count.desc(), AutomationFailure.reason)
                .limit(5)
                .all()
            )
            daily = (
                db.query(func.count(NewsArticle.id))
                .filter(NewsArticle.published_at >= ist_today_start_utc(), NewsArticle.status == "PUBLISHED")
                .scalar()
                or 0
            )
            publishing = get_publishing_settings(db)
            interval = (state.interval_seconds if state else None) or publishing["interval_seconds"]
            return {
                "is_running": bool(state and state.is_running),
                "interval_seconds": interval,
                "effective_interval_seconds": cadence_interval(interval, publishing["cadence_mode"]),
                "cadence_mode": publishing["cadence_mode"],
                "last_run_at": ist_iso(state.last_run_at) if state else None,
                "next_run_at": ist_iso(state.next_run_at) if state else None,
                "total_cycles": state.total_cycles if state else 0,
                "last_result": state.last_result if state else None,
                "last_error": state.last_error if state else None,
                "failure_reasons": [{"reason": reason, "count": total} for reason, total in failures],
                "daily_published": daily,
                "daily_limit": publishing["daily_limit"],
            }
        finally:
            db.close()

    @staticmethod
    async def start_automation(interval_seconds: Optional[int] = None, *, resume_paused: bool = False) -> bool:
        global _scheduler_task, _stop_event
        db = SessionLocal()
        try:
            publishing = get_publishing_settings(db)
            interval = interval_seconds or publishing["interval_seconds"]
            state = _get_state(db)
            if state and state.paused_by_admin and not resume_paused:
                return False
            if SchedulerService.is_running() and state and state.is_running:
                return True
            if not state:
                state = AutomationState(is_running=True, interval_seconds=interval)
                db.add(state)
            state.is_running = True
            state.paused_by_admin = False
            state.interval_seconds = interval
            state.next_run_at = utcnow() + timedelta(seconds=cadence_interval(interval, publishing["cadence_mode"]))
            db.commit()
        finally:
            db.close()
        if not SchedulerService.is_running():
            _stop_event = asyncio.Event()
            _scheduler_task = asyncio.create_task(_automation_loop(interval, _stop_event))
        return True

    @staticmethod
    async def stop_automation(*, persist_pause: bool = False, update_state: bool = True) -> bool:
        global _scheduler_task
        if _stop_event:
            _stop_event.set()
        if _scheduler_task and not _scheduler_task.done():
            _scheduler_task.cancel()
            try:
                await _scheduler_task
            except asyncio.CancelledError:
                pass
        _scheduler_task = None
        if not update_state:
            return True
        db = SessionLocal()
        try:
            state = _get_state(db)
            if not state and persist_pause:
                state = AutomationState(interval_seconds=get_publishing_settings(db)["interval_seconds"])
                db.add(state)
            if state:
                state.is_running = False
                if persist_pause:
                    state.paused_by_admin = True
                state.next_run_at = None
                db.commit()
        finally:
            db.close()
        return True

    @staticmethod
    def generate_brief_article(topic: str, category: str = "India", article_type: str = "REPORT") -> NewsArticle:
        db = SessionLocal()
        try:
            art, reason = run_news_cycle_detailed(db, category=category, topic_override=topic, article_type=article_type)
            if art is None:
                raise RuntimeError(f"Could not generate article ({reason}).")
            return art
        finally:
            db.close()


async def _automation_loop(interval_seconds: int, stop_event: asyncio.Event):
    """Run a cycle every interval (default 5 minutes), forever, until stopped."""
    while not stop_event.is_set():
        with SessionLocal() as db:
            state = _get_state(db)
            if not state or not state.is_running:
                break
        await asyncio.to_thread(run_cycle_once)
        db = SessionLocal()
        try:
            state = _get_state(db)
            interval = cadence_interval(
                (state.interval_seconds if state else None) or interval_seconds,
                get_publishing_settings(db)["cadence_mode"],
            )
        finally:
            db.close()
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval)
        except asyncio.TimeoutError:
            continue
        except asyncio.CancelledError:
            break
