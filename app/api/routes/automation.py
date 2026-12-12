import asyncio
import json
import logging
from threading import BoundedSemaphore, Event
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, StringConstraints

from app.api.routes.articles import _serialize
from app.api.routes.auth import require_admin
from app.database.session import SessionLocal
from app.services.news_pipeline_service import run_tracked_cycle
from app.database.session import get_db
from app.services.taxonomy import category_names
from app.services.platform_settings import get_section
from app.services.scheduler_service import SchedulerService

router = APIRouter(tags=["Automation & Workflow"])
logger = logging.getLogger(__name__)
generation_slots = BoundedSemaphore(2)

class GenerateBriefs(BaseModel):
    briefs: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]] = Field(min_length=1, max_length=50)
    category: str
    language: str = "en"
    mode: Literal["publish", "buffer", "draft"] = "draft"
    article_type: Literal["REPORT", "BREAKING", "EXPLAINER"] = "REPORT"


class StartBody(BaseModel):
    interval_seconds: int | None = None


class WorkflowBody(BaseModel):
    name: str = ""
    category: str = ""
    article_type: str = "REPORT"


@router.get("/automation/status")
def automation_status(_: str = Depends(require_admin)):
    return SchedulerService.get_status()


@router.post("/automation/start")
async def automation_start(body: StartBody = StartBody(), _: str = Depends(require_admin)):
    interval = max(60, body.interval_seconds) if body.interval_seconds is not None else None
    await SchedulerService.start_automation(interval_seconds=interval, resume_paused=True)
    return SchedulerService.get_status()


@router.post("/automation/stop")
async def automation_stop(_: str = Depends(require_admin)):
    await SchedulerService.stop_automation(persist_pause=True)
    return SchedulerService.get_status()


@router.post("/workflow/run")
def run_workflow(body: WorkflowBody, _: str = Depends(require_admin)):
    db = SessionLocal()
    try:
        art, reason = run_tracked_cycle(
            db,
            trigger="manual",
            category=body.category or None,
            topic_override=body.name.strip() or None,
            article_type=body.article_type,
        )
        if not art:
            return {"status": "no_new_items", "reason": reason}
        return {"status": art.status.lower(), "id": art.id, "slug": art.slug, "article_code": art.article_code}
    finally:
        db.close()


@router.post("/workflow/generate", dependencies=[Depends(require_admin)])
async def generate_briefs(body: GenerateBriefs, db=Depends(get_db)):
    if body.category not in category_names(db) or body.language not in get_section(db, "languages").enabled:
        raise HTTPException(422, "Select a valid category and language.")
    if not generation_slots.acquire(blocking=False):
        raise HTTPException(429, "The generation engine is busy. Try again when a job finishes.")

    events: asyncio.Queue[dict | None] = asyncio.Queue()
    loop = asyncio.get_running_loop()
    stopped = Event()

    def emit(event):
        if not stopped.is_set():
            loop.call_soon_threadsafe(events.put_nowait, event)

    def work():
        try:
            for index, brief in enumerate(body.briefs):
                if stopped.is_set():
                    break
                try:
                    with SessionLocal() as db:
                        article, reason = run_tracked_cycle(
                            db,
                            trigger="generate",
                            category=body.category,
                            topic_override=brief,
                            article_type=body.article_type,
                            language=body.language,
                            mode=body.mode,
                            progress=lambda stage: emit({"type": "progress", "index": index, "stage": stage}),
                        )
                        if article is not None:
                            emit({"type": "result", "index": index, "article": _serialize(article, include_content=True)})
                        else:
                            emit({"type": "error", "index": index, "reason": reason})
                except Exception:
                    logger.exception("Admin article generation failed")
                    emit({"type": "error", "index": index, "reason": "generation_failed"})
        finally:
            generation_slots.release()
            emit(None)

    async def response_body():
        worker = asyncio.create_task(asyncio.to_thread(work))
        try:
            while True:
                try:
                    event = await asyncio.wait_for(events.get(), timeout=10)
                except asyncio.TimeoutError:
                    yield "\n"
                    continue
                if event is None:
                    await worker
                    yield '{"type":"done"}\n'
                    break
                yield json.dumps(event, ensure_ascii=False) + "\n"
        finally:
            stopped.set()

    return StreamingResponse(response_body(), media_type="application/x-ndjson", headers={
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
    })
