import logging
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from .config import Settings

logger = logging.getLogger(__name__)
LOCAL_DB_PATH = Path(__file__).resolve().parent.parent / "sift_local.db"


class Base(DeclarativeBase):
    pass


_engine: AsyncEngine | None = None
_session_factory: async_sessionmaker[AsyncSession] | None = None


def prepare_database_url(raw_url: str) -> tuple[str, dict[str, Any]]:
    """Convert a Neon/libpq URL into a SQLAlchemy asyncpg URL.

    Neon connection strings include ``sslmode=require`` and
    ``channel_binding=require``. Those are libpq options that asyncpg does not
    accept as keyword arguments, so they are translated into ``connect_args``.
    """

    raw = raw_url.strip()
    if raw.startswith("postgres://"):
        raw = "postgresql+asyncpg://" + raw[len("postgres://") :]
    elif raw.startswith("postgresql://"):
        raw = "postgresql+asyncpg://" + raw[len("postgresql://") :]
    elif not raw.startswith("postgresql+asyncpg://"):
        raise ValueError(
            "DATABASE_URL must start with postgresql://, postgres://, or postgresql+asyncpg://"
        )

    parts = urlsplit(raw)
    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    sslmode = query.pop("sslmode", None)
    query.pop("channel_binding", None)
    query.pop("connect_timeout", None)

    connect_args: dict[str, Any] = {}
    host = (parts.hostname or "").lower()
    if sslmode:
        if sslmode.lower() not in {"disable", "false", "0"}:
            connect_args["ssl"] = sslmode.lower()
    elif host not in {"", "localhost", "127.0.0.1", "::1"}:
        # Neon requires TLS. "require" encrypts the connection without a local CA file.
        connect_args["ssl"] = "require"

    prepared = urlunsplit(
        (parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment)
    )
    return prepared, connect_args


async def init_db(settings: Settings) -> None:
    """Create the engine and tables. Safe to run on every startup."""

    global _engine, _session_factory

    # Importing the models registers them on Base.metadata.
    from . import models  # noqa: F401

    if settings.use_local_database:
        logger.warning(
            "DATABASE_URL is empty or still the example; using local SQLite file %s. "
            "Add a real Neon connection string to use Neon Postgres.",
            LOCAL_DB_PATH.name,
        )
        _engine = create_async_engine(f"sqlite+aiosqlite:///{LOCAL_DB_PATH.as_posix()}")
    else:
        url, connect_args = prepare_database_url(settings.database_url)
        _engine = create_async_engine(
            url,
            connect_args=connect_args,
            pool_pre_ping=True,
            pool_recycle=300,
        )
    async with _engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)

    _session_factory = async_sessionmaker(_engine, expire_on_commit=False)
    logger.info(
        "Database ready: %s.",
        "local SQLite fallback" if settings.use_local_database else "Neon Postgres",
    )


async def close_db() -> None:
    global _engine, _session_factory
    if _engine is not None:
        await _engine.dispose()
    _engine = None
    _session_factory = None


async def get_db() -> AsyncIterator[AsyncSession]:
    if _session_factory is None:
        raise RuntimeError("Database is not initialized.")
    async with _session_factory() as session:
        yield session
