import shutil
from pathlib import Path

import psutil
from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.config import get_settings
from app.api.routes.auth import require_admin
from app.database.session import engine, get_db
from app.services.provider_health import provider_status

router = APIRouter(tags=["Health"])
settings = get_settings()


@router.get("/health")
def health_check(db: Session = Depends(get_db)):
    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_ok = False
    return {
        "status": "ok" if db_ok else "degraded",
        "service": settings.APP_NAME,
        "database": "connected" if db_ok else "error",
    }


@router.get("/health/admin", dependencies=[Depends(require_admin)])
def admin_health(db: Session = Depends(get_db)):
    database = health_check(db)["database"]
    pool = engine.pool
    database_path = engine.url.database
    disk_path = Path.cwd()
    if engine.url.get_backend_name() == "sqlite" and database_path and database_path != ":memory:":
        disk_path = Path(database_path).resolve().parent
    disk = shutil.disk_usage(disk_path)
    return {
        "cpu_percent": psutil.cpu_percent(interval=0.15),
        "ram_percent": psutil.virtual_memory().percent,
        "disk_percent": round(disk.used * 100 / disk.total, 1),
        "database": database,
        "db_pool": {
            "checked_out": pool.checkedout(),
            "size": pool.size(),
        } if hasattr(pool, "checkedout") else None,
        "providers": provider_status(db) if database == "connected" else [],
    }
