import logging
import re
from typing import Any

import httpx

from ..config import Settings, get_settings

logger = logging.getLogger(__name__)

TAVILY_SEARCH_URL = "https://api.tavily.com/search"
MAX_SNIPPET_CHARS = 1200


class SearchError(RuntimeError):
    """Raised when Tavily cannot complete a search."""


def _error_text(response: httpx.Response) -> str:
    try:
        body = response.json()
    except ValueError:
        return response.text[:300] or "no response body"
    if isinstance(body, dict):
        detail = body.get("detail") or body.get("error") or body.get("message")
        if detail:
            return str(detail)[:300]
    return str(body)[:300]


async def search_tavily(
    query: str,
    settings: Settings | None = None,
    max_results: int = 5,
) -> list[dict[str, Any]]:
    """Run one Tavily web search and return clean, citation-ready results."""

    settings = settings or get_settings()
    api_key = (settings.tavily_api_key or "").strip()
    if not api_key:
        raise SearchError("TAVILY_API_KEY is not configured.")

    payload = {
        "query": query,
        "search_depth": "advanced",
        "topic": "general",
        "max_results": max_results,
        "include_answer": False,
        "include_raw_content": False,
    }
    timeout = httpx.Timeout(settings.search_timeout_seconds, connect=10.0)

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post(
                TAVILY_SEARCH_URL,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
    except httpx.HTTPError as exc:
        raise SearchError(f"Tavily request failed ({type(exc).__name__}).") from exc

    if response.status_code >= 400:
        raise SearchError(
            f"Tavily API error {response.status_code}: {_error_text(response)}"
        )

    try:
        data = response.json()
    except ValueError as exc:
        raise SearchError("Tavily returned a non-JSON response.") from exc

    results: list[dict[str, Any]] = []
    for item in data.get("results") or []:
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or "").strip()
        if not url.startswith(("http://", "https://")):
            continue

        title = re.sub(r"\s+", " ", str(item.get("title") or "")).strip() or url
        content = re.sub(r"\s+", " ", str(item.get("content") or "")).strip()
        if len(content) > MAX_SNIPPET_CHARS:
            content = content[:MAX_SNIPPET_CHARS].rsplit(" ", 1)[0].rstrip(" ,.;:") + "…"

        result: dict[str, Any] = {"title": title[:300], "url": url, "content": content}
        published = item.get("published_date") or item.get("published") or ""
        if published:
            result["published_date"] = str(published)[:64]

        score = item.get("score")
        if isinstance(score, (int, float)):
            result["score"] = float(score)
        results.append(result)

    return results
