import logging
from contextvars import ContextVar
from uuid import uuid4

from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError

from app.database.models import PipelineRun
from app.database.session import SessionLocal
from app.utils.timeutil import utcnow

logger = logging.getLogger(__name__)
current_run = ContextVar("pipeline_run", default=None)
STAGES = {
    "queued": "Starting", "discover": "Discovery", "research": "Research", "write": "Writing",
    "gate": "Quality gate", "image": "Images", "store": "Saving", "publish": "Publishing",
}
DEDUP_COUNTS = ("source_duplicates", "story_duplicates", "draft_duplicates", "slug_fixes")
SKIPPED = {"daily_limit_reached", "no_new_items", "duplicate_after_draft"}


def _update(**changes):
    run_id = current_run.get()
    if run_id is None:
        return
    try:
        with SessionLocal.begin() as db:
            db.query(PipelineRun).filter_by(id=run_id).update({
                **changes, "updated_at": utcnow(),
            }, synchronize_session=False)
    except SQLAlchemyError:
        logger.warning("Could not update pipeline run telemetry")


def record_stage(stage, topic=None):
    _update(**({"stage": stage, "topic": topic[:500]} if topic else {"stage": stage}))


def record_tokens(provider_response):
    usage = provider_response.get("usage")
    if isinstance(usage, dict):
        counts = {}
        for column, key in (("input_tokens", "prompt_tokens"), ("output_tokens", "completion_tokens")):
            value = usage.get(key)
            if isinstance(value, int) and 0 <= value < 100_000_000:
                counts[column] = func.coalesce(getattr(PipelineRun, column), 0) + value
        if counts:
            _update(**counts)


def record_dedup(column):
    if column in DEDUP_COUNTS:
        _update(**{column: getattr(PipelineRun, column) + 1})


def track_cycle(run, *, trigger, category, brief):
    run_id = uuid4().hex
    try:
        with SessionLocal.begin() as db:
            db.add(PipelineRun(id=run_id, trigger=trigger, category=category, topic=brief, stage="queued", status="running"))
    except SQLAlchemyError:
        logger.warning("Could not start pipeline run telemetry")
        return run()
    token = current_run.set(run_id)
    try:
        article, reason = run()
        finished = utcnow()
        if article:
            _update(status="completed", result=reason, article_code=article.article_code, category=article.category, finished_at=finished)
        elif reason in SKIPPED:
            _update(status="skipped", result=reason, finished_at=finished)
        else:
            _update(status="failed", result=reason, error=reason.replace("_", " "), finished_at=finished)
        return article, reason
    except Exception as error:
        _update(status="failed", result="pipeline_error", error=type(error).__name__, finished_at=utcnow())
        raise
    finally:
        current_run.reset(token)
