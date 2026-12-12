import smtplib
import ssl
from contextlib import contextmanager
from email.message import EmailMessage

from app.config import get_settings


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


def send_plain_email(recipient, subject, body, settings=None):
    settings = settings or get_settings()
    message = EmailMessage()
    message["From"] = settings.SMTP_FROM or settings.SMTP_USER
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(body)
    with smtp_connection(settings) as smtp:
        smtp.send_message(message)
