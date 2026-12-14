from datetime import datetime
from app.utils.timeutil import utcnow
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint
from app.database.session import Base


class NewsArticle(Base):
    __tablename__ = "news_articles"

    id = Column(Integer, primary_key=True, index=True)
    slug = Column(String(255), unique=True, nullable=False, index=True)
    article_code = Column(String(40), unique=True, nullable=False, index=True)
    title = Column(String(320), nullable=False)
    summary = Column(Text, nullable=True)
    content = Column(Text, nullable=False)
    category = Column(String(80), default="India", index=True)
    article_type = Column(String(40), default="REPORT", index=True)  # BREAKING | REPORT | EXPLAINER
    region = Column(String(80), default="India", index=True)
    status = Column(String(40), default="PUBLISHED", index=True)  # PUBLISHED | READY | IN_REVIEW | REJECTED | ARCHIVED
    language = Column(String(12), default="en")
    removal_reason = Column(Text, nullable=True)
    deleted_at = Column(DateTime, nullable=True)
    generation_report = Column(Text, nullable=True)
    quality_score = Column(Float, default=8.8)
    word_count = Column(Integer, default=1020)
    primary_image_url = Column(String(1000), nullable=True)
    image_attribution = Column(String(300), nullable=True)
    image_alt_text = Column(String(300), nullable=True)
    is_ai_image = Column(Boolean, default=False)
    is_pinned = Column(Boolean, default=False)
    pinned_at = Column(DateTime, nullable=True)
    key_takeaways = Column(Text, nullable=True)  # JSON array
    faq = Column(Text, nullable=True)  # JSON array of {q, a}
    tags = Column(String(500), nullable=True)
    source_url = Column(String(1000), nullable=True)
    dedupe_key = Column(String(64), nullable=True, index=True)
    likes_count = Column(Integer, default=0)
    shares_count = Column(Integer, default=0)
    views_count = Column(Integer, default=0)
    published_at = Column(DateTime, default=utcnow, index=True)
    created_at = Column(DateTime, default=utcnow, index=True)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow)


class NewsCategory(Base):
    __tablename__ = "news_categories"

    id = Column(Integer, primary_key=True)
    name = Column(String(80), nullable=False, unique=True)
    slug = Column(String(100), nullable=False, unique=True)
    parent_id = Column(Integer, ForeignKey("news_categories.id"), nullable=True)
    position = Column(Integer, nullable=False)
    show_in_menu = Column(Boolean, nullable=False, default=True)
    is_default = Column(Boolean, nullable=False, default=False)
    seo_intro = Column(Text, nullable=False, default="")
    daily_share = Column(Integer, nullable=False, default=0)
    feed_key = Column(String(80), nullable=True)


class NewsTag(Base):
    __tablename__ = "news_tags"

    id = Column(Integer, primary_key=True)
    name = Column(String(80), nullable=False, unique=True)


class ArticleImage(Base):
    __tablename__ = "article_images"

    id = Column(String(32), primary_key=True)
    article_id = Column(Integer, ForeignKey("news_articles.id", ondelete="CASCADE"), nullable=False, index=True)
    media_type = Column(String(30), nullable=False)
    content = Column(LargeBinary, nullable=False)


class ArticleComment(Base):
    __tablename__ = "article_comments"

    id = Column(Integer, primary_key=True, index=True)
    article_id = Column(Integer, ForeignKey("news_articles.id", ondelete="CASCADE"), nullable=False, index=True)
    author_name = Column(String(120), nullable=False)
    content = Column(Text, nullable=False)
    is_hidden = Column(Boolean, default=False)
    created_at = Column(DateTime, default=utcnow, index=True)


class TrafficEvent(Base):
    __tablename__ = "traffic_events"

    id = Column(Integer, primary_key=True, index=True)
    source_name = Column(String(120), default="Direct", index=True)
    source_type = Column(String(60), default="direct", index=True)
    referrer = Column(String(1000), nullable=True)
    user_agent = Column(String(500), nullable=True)
    path = Column(String(500), default="/")
    article_slug = Column(String(500), nullable=True, index=True)
    device_name = Column(String(80), default="Desktop")
    location = Column(String(140), default="India")
    country_code = Column(String(2), nullable=True)
    city = Column(String(100), nullable=True)
    session_id = Column(String(120), nullable=True, index=True)
    reader_name = Column(String(160), nullable=True)
    duration_seconds = Column(Integer, default=0)
    last_seen_at = Column(DateTime, default=utcnow)
    created_at = Column(DateTime, default=utcnow, index=True)


class SystemSetting(Base):
    __tablename__ = "system_settings"

    id = Column(Integer, primary_key=True)
    key = Column(String(120), unique=True, nullable=False, index=True)
    value = Column(Text, nullable=True)


class AutomationState(Base):
    __tablename__ = "automation_state"

    id = Column(Integer, primary_key=True)
    is_running = Column(Boolean, default=True)
    paused_by_admin = Column(Boolean, default=False)
    interval_seconds = Column(Integer, default=300)
    last_run_at = Column(DateTime, nullable=True)
    next_run_at = Column(DateTime, nullable=True)
    total_cycles = Column(Integer, default=0)
    last_result = Column(String(200), nullable=True)
    last_error = Column(Text, nullable=True)
    lease_owner = Column(String(64), nullable=True)
    lease_until = Column(DateTime, nullable=True)


class PipelineRun(Base):
    __tablename__ = "pipeline_runs"

    id = Column(String(32), primary_key=True)
    trigger = Column(String(20), nullable=False)
    category = Column(String(80), nullable=True)
    topic = Column(String(500), nullable=True)
    stage = Column(String(30), nullable=False)
    status = Column(String(20), nullable=False)
    result = Column(String(120), nullable=True)
    article_code = Column(String(40), nullable=True)
    error = Column(String(300), nullable=True)
    input_tokens = Column(Integer, nullable=True)
    output_tokens = Column(Integer, nullable=True)
    started_at = Column(DateTime, nullable=False, default=utcnow, index=True)
    updated_at = Column(DateTime, nullable=False, default=utcnow)
    finished_at = Column(DateTime, nullable=True)
    source_duplicates = Column(Integer, nullable=False, default=0)
    story_duplicates = Column(Integer, nullable=False, default=0)
    draft_duplicates = Column(Integer, nullable=False, default=0)
    slug_fixes = Column(Integer, nullable=False, default=0)


class PipelineSource(Base):
    __tablename__ = "pipeline_sources"

    id = Column(Integer, primary_key=True)
    key = Column(String(40), unique=True, nullable=True)
    name = Column(String(120), nullable=False)
    url = Column(String(2048), nullable=True, unique=True)
    category = Column(String(80), nullable=True)
    enabled = Column(Boolean, default=True, nullable=False)
    last_test_at = Column(DateTime, nullable=True)
    last_test_result = Column(String(200), nullable=True)


class PipelineTopic(Base):
    __tablename__ = "pipeline_topics"

    id = Column(Integer, primary_key=True)
    entity = Column(String(150), nullable=False)
    category = Column(String(80), nullable=False)
    angle = Column(String(20), nullable=False)
    used_at = Column(DateTime, nullable=True)
    article_code = Column(String(40), nullable=True)


class SourceRequest(Base):
    __tablename__ = "source_requests"

    id = Column(Integer, primary_key=True)
    url = Column(String(2048), nullable=False, unique=True)
    created_at = Column(DateTime, nullable=False, default=utcnow)


class ArticleSourceRequest(Base):
    __tablename__ = "article_source_requests"

    id = Column(Integer, primary_key=True)
    article_code = Column(String(40), nullable=False, index=True)
    email = Column(String(320), nullable=False)
    status = Column(String(20), nullable=False, default="Pending")
    rejection_reason = Column(String(1000), nullable=True)
    request_kind = Column(String(20), nullable=True)
    requester_name = Column(String(160))
    request_url = Column(String(2048))
    notes = Column(Text)
    created_at = Column(DateTime, nullable=False, default=utcnow)


class ArticleSourceReference(Base):
    __tablename__ = "article_source_references"
    __table_args__ = (UniqueConstraint("article_id", "url"),)

    id = Column(Integer, primary_key=True)
    article_id = Column(Integer, ForeignKey("news_articles.id", ondelete="CASCADE"), nullable=False)
    url = Column(String(2048), nullable=False)
    label = Column(String(160), nullable=False)


class ProviderHealth(Base):
    __tablename__ = "provider_health"

    name = Column(String(40), primary_key=True)
    status_code = Column(Integer, nullable=True)
    checked_at = Column(DateTime, nullable=False, default=utcnow)


class AutomationFailure(Base):
    __tablename__ = "automation_failures"

    id = Column(Integer, primary_key=True)
    reason = Column(String(120), nullable=False)
    outcome = Column(String(20), nullable=True)
    created_at = Column(DateTime, nullable=False, default=utcnow, index=True)


class AdminUser(Base):
    __tablename__ = "admin_users"

    id = Column(Integer, primary_key=True)
    username = Column(String(80), unique=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(40), default="SUPER_ADMIN")
    is_active = Column(Boolean, default=True)
    email = Column(String(320), nullable=True)
    full_name = Column(String(100), nullable=True)
    pending_approval = Column(Boolean, default=False)
    gmail_login = Column(Boolean, default=False)
    admin_challenge = Column(String(64), nullable=True)
    admin_otp_digest = Column(String(64), nullable=True)
    admin_otp_sent = Column(DateTime, nullable=True)
    admin_otp_attempts = Column(Integer, default=0)
    legacy_password_login = Column(Boolean, default=False, nullable=False)

    totp_secret = Column(Text, nullable=True)
    totp_pending_secret = Column(Text, nullable=True)
    totp_last_counter = Column(Integer, nullable=True)
    totp_failed_attempts = Column(Integer, nullable=True)
    totp_locked_until = Column(DateTime, nullable=True)
    session_version = Column(Integer, nullable=True)


class AdminInvitation(Base):
    __tablename__ = "admin_invitations"

    id = Column(Integer, primary_key=True)
    token_hash = Column(String(64), nullable=False, unique=True)
    email = Column(String(320), nullable=False, index=True)
    role = Column(String(40), nullable=False)
    full_name = Column(String(100), nullable=True)
    invited_by = Column(String(80), nullable=False)
    created_at = Column(DateTime, nullable=False, default=utcnow)
    expires_at = Column(DateTime, nullable=False)
    accepted_at = Column(DateTime, nullable=True)
    revoked_at = Column(DateTime, nullable=True)


class AdminLoginEvent(Base):
    role = Column(String(40), nullable=True)
    __tablename__ = "admin_login_events"

    id = Column(Integer, primary_key=True)
    username = Column(String(80), nullable=True, index=True)
    ip = Column(String(80), nullable=False)
    user_agent = Column(String(255), nullable=False)
    result = Column(String(30), nullable=False)
    created_at = Column(DateTime, nullable=False, default=utcnow, index=True)


class ReaderUser(Base):
    __tablename__ = "reader_users"

    id = Column(Integer, primary_key=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    name = Column(String(160), nullable=True)
    google_sub = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=utcnow)


class EmailLoginCode(Base):
    __tablename__ = "email_login_codes"

    id = Column(Integer, primary_key=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    code_hash = Column(String(128), nullable=False)
    expires_at = Column(DateTime, nullable=False)
    attempts = Column(Integer, default=0)
    created_at = Column(DateTime, default=utcnow)


class NewsletterSubscriber(Base):
    __tablename__ = "newsletter_subscribers"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(320), unique=True, nullable=False, index=True)
    is_active = Column(Boolean, default=True, nullable=False)
    unsubscribe_token = Column(String(64), unique=True, nullable=False, index=True)
    subscribed_at = Column(DateTime, default=utcnow, nullable=False)
    unsubscribed_at = Column(DateTime, nullable=True)
    welcome_sent_at = Column(DateTime, nullable=True)
    last_sent_at = Column(DateTime, nullable=True)
    last_article_id = Column(Integer, nullable=True)
