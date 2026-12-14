"""Automated CI smoke tests for Kalpit News (offline, isolated temporary SQLite DB).

Usage: python -m scripts.ci_checks
"""
import os
import secrets
import tempfile
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

if __name__ != "__main__":
    raise ImportError("Run this module with: python -m scripts.ci_checks")


def main() -> None:
    with tempfile.TemporaryDirectory() as folder, patch(
        "socket.create_connection", side_effect=RuntimeError("offline")
    ):
        os.environ.update(
            APP_ENV="testing",
            SEED_DEMO_ARTICLES="false",
            DATABASE_URL="sqlite:///" + Path(folder, "ci.db").as_posix(),
            JWT_SECRET_KEY=secrets.token_hex(32),
            ADMIN_PASSWORD="CiTestStrongAdminPassword123!",
            SMTP_HOST="",
            SMTP_USER="",
            SMTP_PASS="",
        )
        from app.database.models import AdminUser, NewsArticle
        from app.database.session import engine
        from app.main import SessionLocal, app, settings
        from app.services.image_service import _is_bitmap_photo, url_identity
        from app.utils.timeutil import utcnow

        with ExitStack() as cleanup:
            cleanup.callback(engine.dispose)
            with TestClient(app, raise_server_exceptions=True) as client:
                with SessionLocal() as db:
                    db.add(
                        NewsArticle(
                            slug="ci-smoke-article",
                            article_code="KN-CI-0001",
                            title="CI Smoke Test Article",
                            content="Body content for CI verification.",
                            summary="Summary for CI verification.",
                            category="India",
                            status="PUBLISHED",
                            published_at=utcnow(),
                        )
                    )
                    db.commit()

                # Public routes and health
                health = client.get("/api/v1/health")
                assert health.status_code == 200 and health.json()["status"] == "ok", health.text
                for path in (
                    "/",
                    "/latest",
                    "/robots.txt",
                    "/sitemap.xml",
                    "/llms.txt",
                    "/api/v1/site-settings",
                    "/api/v1/topics/categories",
                    "/api/v1/publish/feed",
                    "/api/v1/publish/stats",
                    "/api/v1/articles/slug/ci-smoke-article",
                ):
                    res = client.get(path)
                    assert res.status_code == 200, f"{path} returned {res.status_code}"

                # Protected admin endpoints require auth
                for protected in (
                    "/api/v1/health/admin",
                    "/api/v1/articles?status=ALL",
                    "/api/v1/analytics/dashboard",
                    "/api/v1/admin/users",
                ):
                    assert client.get(protected).status_code == 401, protected

                import re
                mail = cleanup.enter_context(patch("app.api.routes.auth.send_email"))
                cleanup.enter_context(patch("app.api.routes.auth.smtp_configured", return_value=True))
                cleanup.enter_context(patch.object(settings, "SMTP_USER", "owner@example.com"))
                send = "/api/v1/auth/admin-email/send"
                verify = "/api/v1/auth/admin-email/verify"
                login = "/api/v1/auth/login"
                users = "/api/v1/admin/users"

                def email_step(identifier, address, new=False, invite=None):
                    client.cookies.clear()
                    count = mail.call_count
                    body = {"identifier": identifier}
                    start = (client.post("/api/v1/auth/invites/accept", json={"token": invite, "email": address})
                             if invite else client.post(send, json=body))
                    assert start.status_code == 200, start.status_code
                    assert mail.call_count == count + 1 and mail.call_args.args[0] == address
                    assert start.json()["already_sent"] is False
                    assert client.post(send, json=body).json()["already_sent"] is True and mail.call_count == count + 1
                    assert client.get(users).status_code == 401
                    token = start.json()["challenge_token"]
                    code = re.search(r"[0-9]{6}", mail.call_args.args[2])[0]
                    payload = {"challenge_token": token, "code": code}
                    assert client.post(verify, json={**payload, "code": f"{(int(code)+1)%1000000:06d}"}).status_code == 401
                    verified = client.post(verify, json=payload).json()
                    assert verified["new_user"] == new and "access_token" not in verified
                    assert client.post(verify, json=payload).status_code == 401
                    assert client.get(users).status_code == 401
                    return verified["verification_token"]

                owner = {"username": settings.ADMIN_USERNAME, "password": settings.ADMIN_PASSWORD}
                assert client.post(login, json=owner).status_code == 422
                for new in (True, False):
                    missing = client.post(send, json={"identifier": "unknown@gmail.com", "new_user": new})
                    assert missing.status_code == 403 and "challenge_token" not in missing.json()
                assert not mail.called
                assert not client.cookies.get("kalpit_news_admin_session")
                proof = email_step(settings.ADMIN_USERNAME, "owner@example.com")
                assert client.post(login, json={**owner, "verification_token": proof}).status_code == 200
                assert client.post(login, json={**owner, "verification_token": proof}).status_code == 401
                assert client.get("/api/v1/analytics/dashboard").status_code == 200
                assert client.get(users).status_code == 200

                track = client.post(
                    "/api/v1/analytics/track",
                    json={"path": "/news/ci-smoke-article", "article_slug": "ci-smoke-article", "session_id": "ci-1"},
                )
                assert track.status_code == 200 and track.json()["recorded"] is True

                users = "/api/v1/admin/users"
                assert client.post(users, json={"email": "new@example.com"}).status_code == 422
                account = client.post(users, json={"email": "New.Viewer@Gmail.com"})
                assert account.status_code == 201 and account.json()["role"] == "VIEWER"
                assert client.post(users, json={"email": "new.viewer@gmail.com"}).status_code == 409
                # Viewer role remains read-only
                for invalid in ("ci@example.com", "ci@gmail.com.example.org", "ci@fakegmail.com"):
                    assert client.post("/api/v1/admin/users/invites", json={
                        "email": invalid, "role": "VIEWER",
                    }).status_code == 422
                invitation = client.post("/api/v1/admin/users/invites", json={
                    "email": "ci.viewer@Gmail.com", "role": "VIEWER", "full_name": "Test Viewer",
                }).json()
                client.cookies.clear()
                address = "new.viewer@gmail.com"
                with patch("app.api.routes.auth.send_email", side_effect=OSError("offline")):
                    failed = client.post(send, json={"identifier": address, "new_user": True})
                    assert failed.status_code == 503 and "challenge_token" not in failed.json()
                proof = email_step(address, address, new=True)
                profile = {"full_name": "Test Member", "username": "test.member", "password": secrets.token_hex(16)}
                assert client.post(login, json={**profile, "password": "short", "verification_token": proof}).status_code == 422
                assert client.post(login, json={**profile, "verification_token": proof}).status_code == 200
                assert client.post(users, json={"email": "blocked@gmail.com"}).status_code == 403
                with SessionLocal() as db:
                    member = db.query(AdminUser).filter_by(email=address).one()
                    assert member.full_name == profile["full_name"] and member.username == profile["username"]
                    assert not member.gmail_login and member.password_hash != profile["password"]
                proof = email_step("Test Member", address)
                assert client.post(login, json={**owner, "verification_token": proof}).status_code == 401
                assert client.post(login, json={**profile, "verification_token": proof}).status_code == 200
                assert client.get(users).status_code == 200
                proof = email_step("ci.viewer@gmail.com", "ci.viewer@gmail.com", True, invitation["token"])
                assert client.post(login, json={**profile, "username": "invited", "verification_token": proof}).status_code == 200
                assert client.post("/api/v1/admin/users/invites", json={"email": "x@gmail.com", "role": "VIEWER"}).status_code == 403

                # Image service filters SVGs and deduplicates identities
                assert not _is_bitmap_photo("https://upload.wikimedia.org/wikipedia/commons/5/55/Emblem_of_India.svg?utm_source=x")
                assert url_identity("https://upload.wikimedia.org/wikipedia/commons/8/8e/Sabarmati_riverside.jpg?utm_source=x") == url_identity(
                    "https://upload.wikimedia.org/wikipedia/commons/thumb/8/8e/Sabarmati_riverside.jpg/1200px-Sabarmati_riverside.jpg"
                )

    print("CI checks passed.")


if __name__ == "__main__":
    main()
