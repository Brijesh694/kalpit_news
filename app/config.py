import hashlib
from functools import lru_cache
from pydantic import field_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    APP_NAME: str = "Kalpit News"
    APP_ENV: str = "development"
    DEBUG: bool = False
    HOST: str = "0.0.0.0"
    PORT: int = 8089

    DATABASE_URL: str = "sqlite:///./kalpit_news.db"
    DB_POOL_SIZE: int = 15
    DB_MAX_OVERFLOW: int = 30
    DB_ECHO: bool = False

    JWT_SECRET_KEY: str
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 21600  # 15 days

    ADMIN_USERNAME: str = "admin"
    ADMIN_PASSWORD: str

    NVIDIA_API_KEY: str = ""
    NVIDIA_BASE_URL: str = "https://integrate.api.nvidia.com/v1"
    NVIDIA_MODEL_NAME: str = "nvidia/nemotron-3.5-lightning-30b-a3b"
    LLM_TEMPERATURE: float = 0.6
    LLM_MAX_TOKENS: int = 3500
    LLM_TIMEOUT: int = 60
    GROQ_API_KEY: str = ""

    TAVILY_API_KEY: str = ""
    TAVILY_SEARCH_DEPTH: str = "advanced"

    PIXABAY_API_KEY: str = ""
    PEXELS_API_KEY: str = ""
    UNSPLASH_ACCESS_KEY: str = ""
    OPENAI_API_KEY: str = ""
    OPENAI_IMAGE_MODEL: str = "gpt-image-1.5"

    # Automation: one cycle every 5 minutes (IST day), at most DAILY_ARTICLE_LIMIT articles per IST day.
    AUTOMATION_INTERVAL_SECONDS: int = 300
    ARTICLES_PER_CYCLE: int = 1
    DAILY_ARTICLE_LIMIT: int = 200
    MAX_CANDIDATES_PER_CYCLE: int = 6
    NEAR_DUPLICATE_THRESHOLD: float = 0.5
    DEFAULT_QUALITY_THRESHOLD: float = 7.5
    SEED_DEMO_ARTICLES: bool = False

    SITE_URL: str = "https://news.kalpitevolution.com"
    CORS_ORIGINS: str = "https://news.kalpitevolution.com,http://localhost:5173,http://localhost:8089"

    GOOGLE_CLIENT_ID: str = ""
    SEARCH_CONSOLE_SITE_URL: str = ""
    SEARCH_CONSOLE_CREDENTIALS_FILE: str = ""
    ANALYTICS_TRUST_GEO_HEADERS: bool = False
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASS: str = ""
    SMTP_FROM: str = ""
    CONTACT_RECIPIENT_EMAIL: str = "desk@kalpitevolution.com"
    NEWSLETTER_AUTO_SEND_ON_PUBLISH: bool = True
    NEWSLETTER_COOLDOWN_MINUTES: int = 30
    COOKIE_DOMAIN: str = ""
    COOKIE_SAMESITE: str = "lax"

    @field_validator("JWT_SECRET_KEY")
    @classmethod
    def validate_jwt_secret(cls, value: str) -> str:
        if value != value.strip() or len(value) < 32:
            raise ValueError("JWT_SECRET_KEY must be at least 32 characters without surrounding whitespace")
        if (
            hashlib.sha256(value.encode()).hexdigest()
            == "10dc62740502a23bcb8ef6acef7d960edf0493bc9edce628c70832df415aa179"
            or value.startswith("CHANGE_ME")
        ):
            raise ValueError("JWT_SECRET_KEY must be replaced with a unique random value")
        return value

    @field_validator("ADMIN_PASSWORD")
    @classmethod
    def validate_admin_password(cls, value: str) -> str:
        if len(value) < 16:
            raise ValueError("ADMIN_PASSWORD must be at least 16 characters")
        if (
            hashlib.sha256(value.encode()).hexdigest()
            == "240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9"
            or value.startswith("CHANGE_ME")
        ):
            raise ValueError("ADMIN_PASSWORD must be replaced with a unique strong password")
        return value

    @property
    def cookie_secure_flag(self) -> bool:
        return self.APP_ENV == "production"

    class Config:
        env_file = ".env"
        extra = "ignore"


@lru_cache()
def get_settings() -> Settings:
    return Settings()
