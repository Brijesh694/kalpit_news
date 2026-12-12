from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.api.routes.auth import require_admin
from app.database.models import NewsArticle
from app.database.session import get_db
from app.services.scheduler_service import SchedulerService
from app.services.publishing_settings import get_publishing_settings

router = APIRouter(prefix="/workflow", tags=["Workflow"])


@router.get("/status", dependencies=[Depends(require_admin)])
def workflow_status(db: Session = Depends(get_db)):
    return {
        "scheduler_running": SchedulerService.is_running(),
        "interval_seconds": get_publishing_settings(db)["interval_seconds"],
        "stages": ["Discover (RSS/GDELT/PIB)", "Research (Tavily)", "Draft (NVIDIA NIM)", "Image (Commons/Stock)", "Sensitivity Gate", "Publish"],
        "counts": {
            "published": db.query(NewsArticle).filter(NewsArticle.status == "PUBLISHED").count(),
            "ready": db.query(NewsArticle).filter(NewsArticle.status == "READY").count(),
            "held": db.query(NewsArticle).filter(NewsArticle.status == "IN_REVIEW").count(),
            "rejected": db.query(NewsArticle).filter(NewsArticle.status == "REJECTED").count(),
        },
    }
