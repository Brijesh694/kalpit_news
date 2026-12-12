import logging
import shutil
from datetime import timedelta

import psutil
from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError

from app.config import get_settings
from app.database.models import AutomationFailure, NewsArticle, SystemSetting
from app.database.session import SessionLocal
from app.services.mail import send_plain_email, smtp_configured
from app.services.platform_settings import get_section
from app.services.provider_health import provider_status
from app.services.publishing_settings import get_publishing_settings
from app.utils.timeutil import ist_now, ist_today_start_utc, utcnow

logger = logging.getLogger(__name__)


def notify(event, message, *, key=None, once_today=False):
    settings = get_settings()
    if not smtp_configured(settings):
        return
    now = utcnow()
    name = f"notice_{event}_{key or 'site'}"
    try:
        with SessionLocal.begin() as db:
            recipients = get_section(db, "notifications").recipients.get(event, [])
            if not recipients:
                return
            site = get_section(db, "general").site_name
            row = db.query(SystemSetting).filter_by(key=name).with_for_update().first()
            cutoff = ist_today_start_utc() if once_today else now - timedelta(minutes=30)
            if row and row.value >= cutoff.isoformat():
                return
            if row is None:
                row = SystemSetting(key=name)
                db.add(row)
            row.value = now.isoformat()
    except SQLAlchemyError:
        logger.warning("Could not reserve settings notification %s", event)
        return
    subject = f"{site} · {event.replace('_', ' ').capitalize()}"
    for recipient in recipients:
        try:
            send_plain_email(recipient, subject, message, settings)
        except Exception:
            logger.warning("Could not deliver settings notification %s", event)


def check_publishing_notifications():
    if not smtp_configured(get_settings()):
        return
    try:
        with SessionLocal() as db:
            rules = get_section(db, "notifications")
            active = {key for key, recipients in rules.recipients.items() if recipients}
            if not active:
                return
            now = utcnow()
            local = ist_now()
            target = get_publishing_settings(db)["daily_limit"]
            published = db.query(func.count(NewsArticle.id)).filter(
                NewsArticle.status == "PUBLISHED", NewsArticle.published_at >= ist_today_start_utc(),
            ).scalar() or 0
            ready = db.query(func.count(NewsArticle.id)).filter_by(status="READY").scalar() or 0
            outcomes = func.coalesce(AutomationFailure.outcome, "failed")
            counts = dict(db.query(outcomes, func.count(AutomationFailure.id))
                          .filter(AutomationFailure.created_at >= now - timedelta(hours=2)).group_by(outcomes).all())
            total = sum(counts.values())
            pass_rate = round(100 * counts.get("published", 0) / total) if total else None
            providers = provider_status(db) if "provider_error" in active else []
            failure = db.query(AutomationFailure).filter(
                AutomationFailure.created_at >= now - timedelta(minutes=30),
                outcomes == "failed",
            ).order_by(AutomationFailure.created_at.desc()).first()
            reason = failure.reason if failure else None
        expected = round(target * (local.hour * 60 + local.minute) / 1440)
        if "pipeline_error" in active and reason:
            notify("pipeline_error", f"The latest failed pipeline run reported: {reason}.")
        if "buffer_low" in active and ready < rules.buffer_below:
            notify("buffer_low", f"{ready} articles are ready to publish. The threshold is {rules.buffer_below}.")
        if "behind_target" in active and expected - published >= rules.behind_by:
            notify("behind_target", f"{published} published today, against {expected} expected by this time.")
        if "quality_low" in active and pass_rate is not None and pass_rate < rules.pass_rate_below:
            notify("quality_low", f"The publishing pass rate over the last two hours is {pass_rate}% ({total} outcomes).")
        for provider in providers:
            if provider["configured"] and provider["status_code"] in {401, 403, 429}:
                notify("provider_error", f"{provider['name']} last returned HTTP {provider['status_code']}.", key=provider["name"])
        if "server_warning" in active:
            disk = shutil.disk_usage(".")
            disk_pct = round(disk.used * 100 / disk.total)
            ram = psutil.virtual_memory().percent
            if disk_pct >= rules.disk_above or ram >= rules.ram_above:
                notify("server_warning", f"Server disk usage: {disk_pct}%. RAM usage: {ram}%.")
        if "daily_report" in active and local.hour >= 21:
            notify("daily_report", f"Published today: {published}/{target}. Ready buffer: {ready}. Pass rate (2h): {pass_rate if pass_rate is not None else 'Unavailable'}.", once_today=True)
    except Exception:
        logger.warning("Could not evaluate publishing notifications")
