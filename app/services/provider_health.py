import logging

from sqlalchemy.exc import SQLAlchemyError

from app.config import get_settings
from app.database.models import ProviderHealth
from app.database.session import SessionLocal
from app.utils.timeutil import ist_iso, utcnow

logger = logging.getLogger(__name__)


def provider_status(db, *, masked=False):
    settings = get_settings()
    keys = {
        "NVIDIA NIM": settings.NVIDIA_API_KEY, "Tavily": settings.TAVILY_API_KEY,
        "Pexels": settings.PEXELS_API_KEY, "Unsplash": settings.UNSPLASH_ACCESS_KEY,
        "Pixabay": settings.PIXABAY_API_KEY, "OpenAI Images": settings.OPENAI_API_KEY,
    }
    observations = {row.name: row for row in db.query(ProviderHealth).all()}
    providers = []
    for name, raw_key in keys.items():
        key = raw_key.strip()
        configured = bool(key and "placeholder" not in key.lower())
        row = observations.get(name)
        provider = {
            "name": name, "configured": configured, "checked_at": ist_iso(row.checked_at) if row else None,
            "status_code": row.status_code if row else None,
        }
        if masked:
            provider["masked_key"] = ("••••" + (key[-4:] if len(key) > 4 else "")) if configured else None
        providers.append(provider)
    return providers


def record_provider_response(name: str, status_code: int | None) -> None:
    try:
        with SessionLocal.begin() as db:
            db.merge(ProviderHealth(name=name, status_code=status_code, checked_at=utcnow()))
    except SQLAlchemyError:
        logger.warning("Could not record provider health for %s", name)
