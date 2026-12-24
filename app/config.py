from functools import lru_cache

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from the environment or a local .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "Sift Research Desk"

    # Neon Postgres (pooled or direct connection string). If this is empty or still
    # the example value, the app uses a local SQLite file so it can run for a demo.
    database_url: str = ""

    # Auth.
    jwt_secret: str = Field(min_length=32)
    access_token_expire_minutes: int = Field(default=60 * 24 * 7, ge=5, le=60 * 24 * 30)

    # Redis cache. Leave REDIS_URL empty to run without the cache.
    redis_url: str = ""
    cache_ttl_seconds: int = Field(default=3600, ge=0)

    # Google Gemini (primary writer).
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.8-flash"

    # Groq (fallback writer when Gemini fails).
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"

    # Tavily (web search).
    tavily_api_key: str = ""

    # Network limits.
    llm_timeout_seconds: float = Field(default=120.0, gt=0)
    # Gemini gets a shorter limit so the Groq fallback is not delayed for long.
    gemini_timeout_seconds: float = Field(default=45.0, gt=0)
    search_timeout_seconds: float = Field(default=30.0, gt=0)
    max_output_tokens: int = Field(default=8192, ge=512, le=32768)

    @field_validator("jwt_secret")
    @classmethod
    def validate_jwt_secret(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 32:
            raise ValueError("JWT_SECRET must contain at least 32 characters.")
        if cleaned.lower().startswith("replace") or "change-me" in cleaned.lower():
            raise ValueError(
                "JWT_SECRET is still the example value. Generate a random secret, for example: "
                'python -c "import secrets; print(secrets.token_urlsafe(48))"'
            )
        return cleaned

    @field_validator("database_url")
    @classmethod
    def validate_database_url(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned and not cleaned.startswith(("postgres://", "postgresql://", "postgresql+asyncpg://")):
            raise ValueError("DATABASE_URL must be a PostgreSQL connection string from Neon.")
        return cleaned

    @property
    def use_local_database(self) -> bool:
        """True when no real Neon connection string has been configured yet."""

        lowered = self.database_url.strip().lower()
        if not lowered:
            return True
        markers = ("ep-xxxx", "user:password@", "your-neon", "replace-with")
        return any(marker in lowered for marker in markers)

    @property
    def effective_redis_url(self) -> str:
        """Redis URL, or an empty string when it is empty or still the example."""

        url = self.redis_url.strip()
        lowered = url.lower()
        markers = ("your-redis-host", "password@your-", "replace-with")
        if not url or any(marker in lowered for marker in markers):
            return ""
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
