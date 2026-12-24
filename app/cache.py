import hashlib
import json
import logging
import re
from typing import Any

from redis import asyncio as aioredis

from .config import Settings, get_settings

logger = logging.getLogger(__name__)


def normalize_topic(text: str) -> str:
    """Normalize a topic so trivial differences share one cache entry."""

    return re.sub(r"\s+", " ", text).strip().lower()


def make_cache_key(topic: str) -> str:
    digest = hashlib.sha256(normalize_topic(topic).encode("utf-8")).hexdigest()
    return f"sift:report:v1:{digest}"


class ReportCache:
    """Small fail-open Redis cache.

    If Redis is missing or unavailable, the application keeps working without
    caching. The client is recreated on the next call, so it recovers by itself
    when Redis comes back.
    """

    def __init__(self, settings: Settings) -> None:
        self._url = settings.effective_redis_url
        self._ttl = settings.cache_ttl_seconds
        self._client: aioredis.Redis | None = None

    @property
    def enabled(self) -> bool:
        return bool(self._url) and self._ttl > 0

    async def connect(self) -> bool:
        """Check the connection once at startup. Failure is not fatal."""

        return (await self._get_client()) is not None

    async def _get_client(self) -> aioredis.Redis | None:
        if not self.enabled:
            return None
        if self._client is None:
            client = aioredis.from_url(
                self._url,
                decode_responses=True,
                socket_connect_timeout=3,
                socket_timeout=3,
                health_check_interval=30,
            )
            try:
                await client.ping()
            except Exception as exc:
                logger.warning("Redis is unavailable; running without cache (%s).", exc)
                await self._safe_close(client)
                return None
            self._client = client
        return self._client

    async def get_json(self, key: str) -> dict[str, Any] | None:
        client = await self._get_client()
        if client is None:
            return None
        try:
            raw = await client.get(key)
        except Exception as exc:
            logger.warning("Redis GET failed; continuing without cache (%s).", exc)
            await self._reset_client()
            return None
        if not raw:
            return None
        try:
            data = json.loads(raw)
        except (TypeError, ValueError):
            return None
        return data if isinstance(data, dict) else None

    async def set_json(self, key: str, value: dict[str, Any], ttl: int | None = None) -> None:
        client = await self._get_client()
        if client is None:
            return
        try:
            await client.set(
                key,
                json.dumps(value, ensure_ascii=False),
                ex=ttl if ttl is not None else self._ttl,
            )
        except Exception as exc:
            logger.warning("Redis SET failed; continuing without cache (%s).", exc)
            await self._reset_client()

    async def close(self) -> None:
        await self._reset_client()

    async def _reset_client(self) -> None:
        client = self._client
        self._client = None
        if client is not None:
            await self._safe_close(client)

    @staticmethod
    async def _safe_close(client: aioredis.Redis) -> None:
        close = getattr(client, "aclose", None) or getattr(client, "close", None)
        if close is None:
            return
        try:
            await close()
        except Exception:
            pass


_cache: ReportCache | None = None


def init_cache(settings: Settings) -> ReportCache:
    global _cache
    _cache = ReportCache(settings)
    return _cache


def get_cache() -> ReportCache:
    global _cache
    if _cache is None:
        _cache = ReportCache(get_settings())
    return _cache
