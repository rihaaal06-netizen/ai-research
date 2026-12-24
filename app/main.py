import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .cache import get_cache, init_cache
from .config import get_settings
from .database import close_db, init_db
from .routers import auth, chat
from .schemas import HealthOut

logger = logging.getLogger(__name__)

FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings = get_settings()
    init_cache(settings)

    await init_db(settings)
    cache_connected = await get_cache().connect()
    logger.info(
        "%s started. Redis cache: %s.",
        settings.app_name,
        "connected" if cache_connected else "off",
    )
    try:
        yield
    finally:
        await get_cache().close()
        await close_db()


app = FastAPI(
    title="Sift Research Desk API",
    description=(
        "A small LangGraph research agent with JWT login, Neon Postgres storage, "
        "Redis caching, Tavily search, Gemini writing, and a Groq fallback."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(chat.router, prefix="/api", tags=["research"])

app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")


@app.get("/api/health", response_model=HealthOut, tags=["system"])
async def health() -> HealthOut:
    settings = get_settings()
    return HealthOut(
        gemini_configured=bool(settings.gemini_api_key.strip()),
        groq_configured=bool(settings.groq_api_key.strip()),
        tavily_configured=bool(settings.tavily_api_key.strip()),
        redis_cache_configured=bool(settings.effective_redis_url) and settings.cache_ttl_seconds > 0,
        database_backend="local-sqlite" if settings.use_local_database else "neon",
    )


@app.get("/", include_in_schema=False)
async def index() -> FileResponse:
    return FileResponse(FRONTEND_DIR / "index.html")


@app.get("/favicon.ico", include_in_schema=False)
async def favicon() -> Response:
    return Response(status_code=204)
