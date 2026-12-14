import logging
import smtplib
import ssl
from contextlib import contextmanager
from email.message import EmailMessage

from app.config import get_settings

logger = logging.getLogger(__name__)


def smtp_configured(settings):
    return bool(settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASS)


@contextmanager
def smtp_connection(settings):
    if not smtp_configured(settings):
        raise RuntimeError("SMTP is not configured.")
    context = ssl.create_default_context()
    if settings.SMTP_PORT == 465:
        connection = smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10, context=context)
    else:
        connection = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10)
    with connection as smtp:
        if settings.SMTP_PORT != 465:
            smtp.starttls(context=context)
        smtp.login(settings.SMTP_USER, settings.SMTP_PASS)
        yield smtp


def build_email_message(recipient, subject, body, *, html_body=None, settings=None):
    settings = settings or get_settings()
    message = EmailMessage()
    message["From"] = settings.SMTP_FROM or settings.SMTP_USER
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(body)
    if html_body:
        message.add_alternative(html_body, subtype="html")
    return message


def send_plain_email(recipient, subject, body, settings=None):
    send_email(recipient, subject, body, settings=settings)


def send_email(recipient, subject, body, *, html_body=None, settings=None):
    settings = settings or get_settings()
    message = build_email_message(recipient, subject, body, html_body=html_body, settings=settings)
    with smtp_connection(settings) as smtp:
        smtp.send_message(message)


def send_bulk_emails(items, settings=None):
    """Send multiple (recipient, subject, body, html_body) emails over a shared SMTP session."""
    settings = settings or get_settings()
    items = list(items)
    if not items:
        return {"sent": [], "failed": []}
    sent = []
    failed = []
    with smtp_connection(settings) as smtp:
        for recipient, subject, body, html_body in items:
            message = build_email_message(recipient, subject, body, html_body=html_body, settings=settings)
            try:
                smtp.send_message(message)
                sent.append(recipient)
            except smtplib.SMTPServerDisconnected:
                logger.warning("SMTP disconnected while sending to %s; reconnecting", recipient)
                try:
                    with smtp_connection(settings) as retry_smtp:
                        retry_smtp.send_message(message)
                    sent.append(recipient)
                except (OSError, smtplib.SMTPException):
                    logger.warning("Failed sending newsletter email to %s after reconnect", recipient)
                    failed.append(recipient)
            except (OSError, smtplib.SMTPException):
                logger.warning("Failed sending newsletter email to %s", recipient)
                failed.append(recipient)
    return {"sent": sent, "failed": failed}
