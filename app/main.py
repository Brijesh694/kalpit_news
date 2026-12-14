import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from app.config import get_settings
from fastapi import Depends
from app.database.session import SessionLocal, get_db, init_models
from app.services.news_seed_service import seed_initial_news
from app.services.taxonomy import seed_categories
from app.services.pipeline_sources import seed_pipeline_sources
from app.services.scheduler_service import SchedulerService
from app.services import seo
from app.database.models import NewsArticle, NewsCategory
from app.api.routes import admin, admin_users, analytics, analytics_reports, article_editor, articles, auth, automation, engagement, health, media, newsletter, pipeline_admin, platform_settings, source_requests, taxonomy, topics, workflow
from app.services.platform_settings import get_section

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_models()
    db = SessionLocal()
    try:
        seed_initial_news(db)
        seed_categories(db)
        seed_pipeline_sources(db)
    finally:
        db.close()
    if settings.APP_ENV != "testing":
        await SchedulerService.start_automation()
    try:
        yield
    finally:
        if SchedulerService.is_running():
            await SchedulerService.stop_automation(update_state=False)


app = FastAPI(
    title=settings.APP_NAME,
    description="Kalpit News — India & the world, every minute.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(GZipMiddleware, minimum_size=500, compresslevel=5)

API_PREFIX = "/api/v1"
app.include_router(auth.router, prefix=API_PREFIX)
app.include_router(admin.router, prefix=API_PREFIX)
app.include_router(admin_users.router, prefix=API_PREFIX)
app.include_router(platform_settings.router, prefix=API_PREFIX)
app.include_router(platform_settings.admin_router, prefix=API_PREFIX)
app.include_router(taxonomy.router, prefix=API_PREFIX)
app.include_router(pipeline_admin.router, prefix=API_PREFIX)
app.include_router(source_requests.router, prefix=API_PREFIX)
app.include_router(articles.router, prefix=API_PREFIX)
app.include_router(article_editor.router, prefix=API_PREFIX)
app.include_router(media.router, prefix=API_PREFIX)
app.include_router(topics.router, prefix=API_PREFIX)
app.include_router(engagement.router, prefix=API_PREFIX)
app.include_router(analytics.router, prefix=API_PREFIX)
app.include_router(analytics_reports.router, prefix=API_PREFIX)
app.include_router(automation.router, prefix=API_PREFIX)
app.include_router(workflow.router, prefix=API_PREFIX)
app.include_router(health.router, prefix=API_PREFIX)
app.include_router(newsletter.router, prefix=API_PREFIX)


@app.get("/robots.txt", include_in_schema=False)
def robots():
    return Response(
        content=f"User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: {settings.SITE_URL.rstrip('/')}/sitemap.xml\n",
        media_type="text/plain",
    )


@app.get("/sitemap.xml", include_in_schema=False)
def sitemap(db=Depends(get_db)):
    languages = get_section(db, "languages")
    rows = (
        db.query(NewsArticle)
        .filter(NewsArticle.status == "PUBLISHED")
        .filter((NewsArticle.language == "en") | NewsArticle.language.is_(None) | NewsArticle.language.in_(languages.enabled if languages.indexing_enabled else []))
        .order_by(NewsArticle.published_at.desc())
        .limit(5000)
        .all()
    )
    return Response(content=seo.build_sitemap(rows, db.query(NewsCategory.slug).all()), media_type="application/xml",
                    headers={"Cache-Control": "public, no-cache"})


@app.get("/ads.txt", include_in_schema=False)
def ads_txt(db=Depends(get_db)):
    return Response(get_section(db, "ads").ads_txt, media_type="text/plain", headers={"Cache-Control": "public, no-cache"})


@app.get("/llms.txt", include_in_schema=False)
def llms_txt(db=Depends(get_db)):
    rows = (
        db.query(NewsArticle)
        .filter(NewsArticle.status == "PUBLISHED")
        .order_by(NewsArticle.published_at.desc())
        .limit(100)
        .all()
    )
    return Response(content=seo.build_llms_txt(rows), media_type="text/plain; charset=utf-8",
                    headers={"Cache-Control": "public, max-age=300"})


dist_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "frontend", "dist")
assets_dir = os.path.join(dist_dir, "assets")
brand_dir = os.path.join(dist_dir, "brand")

if os.path.exists(dist_dir) and os.path.exists(assets_dir):
    app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")
    app.mount("/app/assets", StaticFiles(directory=assets_dir), name="app-assets")
    if os.path.exists(brand_dir):
        app.mount("/brand", StaticFiles(directory=brand_dir), name="brand")
        app.mount("/app/brand", StaticFiles(directory=brand_dir), name="app-brand")

    @app.get("/favicon.ico", include_in_schema=False)
    @app.get("/app/favicon.ico", include_in_schema=False)
    async def serve_favicon():
        for c in (os.path.join(dist_dir, "favicon.ico"), os.path.join(brand_dir, "favicon.ico")):
            if os.path.exists(c):
                return FileResponse(c, media_type="image/x-icon")
        return Response(status_code=404)

    @app.get("/site.webmanifest", include_in_schema=False)
    @app.get("/app/site.webmanifest", include_in_schema=False)
    async def serve_manifest():
        for c in (os.path.join(dist_dir, "site.webmanifest"), os.path.join(brand_dir, "site.webmanifest")):
            if os.path.exists(c):
                return FileResponse(c, media_type="application/manifest+json")
        return Response(status_code=404)

    @app.get("/", tags=["Frontend"])
    @app.get("/app", tags=["Frontend"])
    @app.get("/latest", tags=["Frontend"])
    @app.get("/privacy-policy", tags=["Frontend"])
    @app.get("/admin", tags=["Frontend"])
    @app.get("/news/{slug}", tags=["Frontend"])
    @app.get("/category/{category_slug}", tags=["Frontend"])
    @app.get("/app/{full_path:path}", tags=["Frontend"])
    async def serve_spa(request: Request, full_path: str = "", slug: str = "", category_slug: str = ""):
        if full_path:
            dist_real = os.path.realpath(dist_dir)
            candidate = os.path.realpath(os.path.join(dist_dir, full_path.lstrip("/")))
            if candidate.startswith(dist_real + os.sep) and os.path.isfile(candidate):
                return FileResponse(candidate)
        with open(os.path.join(dist_dir, "index.html"), encoding="utf-8") as fh:
            page = fh.read()
        path = request.url.path
        if path.startswith("/admin"):
            return HTMLResponse(seo.noindex_head(page, f"Admin | {settings.APP_NAME}"))
        if path == "/privacy-policy":
            with SessionLocal() as db:
                return HTMLResponse(seo.privacy_head(page, get_section(db, "general")))
        if category_slug:
            with SessionLocal() as db:
                category = db.query(NewsCategory).filter_by(slug=category_slug).first()
                if category:
                    return HTMLResponse(seo.category_head(page, category, get_section(db, "general")))
            return HTMLResponse(seo.noindex_head(page, f"Category not found | {settings.APP_NAME}"), status_code=404)
        if slug:
            db = SessionLocal()
            try:
                art = db.query(NewsArticle).filter(NewsArticle.slug == slug).first()
                if art and (art.deleted_at or art.status == "ARCHIVED"):
                    return HTMLResponse(seo.noindex_head(page, f"Article removed | {settings.APP_NAME}"), status_code=410)
                if art and art.status == "PUBLISHED":
                    languages = get_section(db, "languages")
                    index = art.language in (None, "en") or (languages.indexing_enabled and art.language in languages.enabled)
                    return HTMLResponse(seo.article_head(page, art, get_section(db, "general"), index))
            finally:
                db.close()
            return HTMLResponse(seo.noindex_head(page, f"Article not found | {settings.APP_NAME}"))
        with SessionLocal() as db:
            return HTMLResponse(seo.home_head(page, get_section(db, "general")))
else:
    @app.get("/")
    def root_info():
        return {"service": settings.APP_NAME, "status": "api_ready"}
