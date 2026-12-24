from datetime import datetime, timezone

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    computed_field,
    field_validator,
)


def _as_utc(value: datetime) -> datetime:
    """Return an aware UTC datetime. SQLite drops timezone info; Postgres keeps it."""

    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def created_at_utc(cls, value: datetime) -> datetime:
        return _as_utc(value)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# ---------------------------------------------------------------------------
# Conversations and messages
# ---------------------------------------------------------------------------


class SourceOut(BaseModel):
    title: str
    url: str


class ChatRequest(BaseModel):
    message: str = Field(max_length=1000)
    conversation_id: int | None = None

    @field_validator("message")
    @classmethod
    def validate_message(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Write at least 3 characters.")
        return cleaned


class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    role: str
    content: str
    sources: list[SourceOut] = Field(default_factory=list)
    provider: str | None = None
    search_used: bool = False
    cached: bool = False
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def created_at_utc(cls, value: datetime) -> datetime:
        return _as_utc(value)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def word_count(self) -> int:
        return len(self.content.split())


class ConversationSummary(BaseModel):
    id: int
    title: str
    created_at: datetime
    updated_at: datetime
    message_count: int = 0

    @field_validator("created_at", "updated_at")
    @classmethod
    def timestamps_utc(cls, value: datetime) -> datetime:
        return _as_utc(value)


class ConversationUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=120)

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            raise ValueError("Write a title.")
        return cleaned


class ConversationDetail(ConversationSummary):
    messages: list[MessageOut] = Field(default_factory=list)


class ChatResponse(BaseModel):
    conversation: ConversationSummary
    user_message: MessageOut
    assistant_message: MessageOut


class CachedReport(BaseModel):
    """Shape of a first-turn report stored in Redis."""

    content: str
    sources: list[SourceOut] = Field(default_factory=list)
    provider: str = "gemini"
    search_used: bool = True


class HealthOut(BaseModel):
    status: str = "ok"
    gemini_configured: bool
    groq_configured: bool
    tavily_configured: bool
    redis_cache_configured: bool
    database_backend: str = "neon"
