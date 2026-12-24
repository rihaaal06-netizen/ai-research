import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..agent.graph import get_research_graph
from ..agent.llm import LLMGenerationError
from ..cache import get_cache, make_cache_key
from ..database import get_db
from ..models import Conversation, Message, User
from ..schemas import (
    CachedReport,
    ChatRequest,
    ChatResponse,
    ConversationDetail,
    ConversationSummary,
    ConversationUpdate,
    MessageOut,
)
from ..security import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter()


def _conversation_title(message: str) -> str:
    text = re.sub(r"\s+", " ", message).strip()
    if len(text) <= 80:
        return text or "New research"
    cut = text[:80].rsplit(" ", 1)[0] or text[:80]
    return cut.rstrip(" ,.;:") + "…"


def _cached_report(raw: dict | None) -> CachedReport | None:
    if not raw:
        return None
    try:
        report = CachedReport.model_validate(raw)
    except ValidationError:
        logger.warning("Ignoring a malformed cached report.")
        return None
    if not report.content.strip():
        return None
    return report


def _summary(conversation: Conversation, message_count: int) -> ConversationSummary:
    return ConversationSummary(
        id=conversation.id,
        title=conversation.title,
        created_at=conversation.created_at,
        updated_at=conversation.updated_at,
        message_count=message_count,
    )


@router.post("/chat", response_model=ChatResponse)
async def send_message(
    payload: ChatRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ChatResponse:
    """Start a research conversation or add a follow-up to an existing one."""

    cache = get_cache()
    is_follow_up = payload.conversation_id is not None
    conversation: Conversation | None = None
    history: list[dict[str, str]] = []
    title = _conversation_title(payload.message)

    if is_follow_up:
        conversation = await db.scalar(
            select(Conversation).where(
                Conversation.id == payload.conversation_id,
                Conversation.user_id == current_user.id,
            )
        )
        if conversation is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Conversation not found.",
            )
        prior_messages = (
            await db.scalars(
                select(Message)
                .where(Message.conversation_id == conversation.id)
                .order_by(Message.id)
            )
        ).all()
        history = [{"role": item.role, "content": item.content} for item in prior_messages]
        title = conversation.title

    # Only first-turn reports are cached. Follow-ups depend on the thread context.
    cached_report: CachedReport | None = None
    cache_key: str | None = None
    if not is_follow_up:
        cache_key = make_cache_key(payload.message)
        cached_report = _cached_report(await cache.get_json(cache_key))

    if cached_report is not None:
        content = cached_report.content
        sources = [source.model_dump() for source in cached_report.sources]
        provider = cached_report.provider
        search_used = cached_report.search_used
        cached = True
    else:
        initial_state = {
            "message": payload.message,
            "is_follow_up": is_follow_up,
            "conversation_title": title,
            "history": history,
            "search_errors": [],
        }
        try:
            final_state = await get_research_graph().ainvoke(initial_state)
        except LLMGenerationError as exc:
            logger.error("Research generation failed: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=(
                    "The response could not be generated. Check the Gemini and Groq "
                    "API keys, then try again."
                ),
            ) from exc

        content = str(final_state.get("content") or "").strip()
        if not content:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="The model returned an empty response. Try again.",
            )

        sources = list(final_state.get("sources") or [])
        provider = str(final_state.get("provider") or "gemini")
        search_used = bool(final_state.get("search_used"))
        cached = False

        if not is_follow_up and cache_key is not None:
            await cache.set_json(
                cache_key,
                {
                    "content": content,
                    "sources": sources,
                    "provider": provider,
                    "search_used": search_used,
                },
            )

    now = datetime.now(timezone.utc)
    if conversation is None:
        conversation = Conversation(
            user_id=current_user.id,
            title=title,
            created_at=now,
            updated_at=now,
        )
        db.add(conversation)
        await db.flush()
    else:
        conversation.updated_at = now

    user_message = Message(
        conversation_id=conversation.id,
        role="user",
        content=payload.message,
        created_at=now,
    )
    assistant_message = Message(
        conversation_id=conversation.id,
        role="assistant",
        content=content,
        sources=sources,
        provider=provider,
        search_used=search_used,
        cached=cached,
        created_at=now + timedelta(milliseconds=1),
    )
    db.add_all([user_message, assistant_message])

    try:
        await db.commit()
    except SQLAlchemyError as exc:
        await db.rollback()
        logger.exception("Could not save messages to the database.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The conversation could not be saved. Try again.",
        ) from exc

    await db.refresh(conversation)
    await db.refresh(user_message)
    await db.refresh(assistant_message)

    return ChatResponse(
        conversation=_summary(conversation, len(history) + 2),
        user_message=MessageOut.model_validate(user_message),
        assistant_message=MessageOut.model_validate(assistant_message),
    )


@router.get("/conversations", response_model=list[ConversationSummary])
async def list_conversations(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> list[ConversationSummary]:
    statement = (
        select(Conversation, func.count(Message.id))
        .outerjoin(Message, Message.conversation_id == Conversation.id)
        .where(Conversation.user_id == current_user.id)
        .group_by(Conversation.id)
        .order_by(Conversation.updated_at.desc(), Conversation.id.desc())
        .limit(limit)
    )
    rows = (await db.execute(statement)).all()
    return [_summary(conversation, int(count or 0)) for conversation, count in rows]


@router.get("/conversations/{conversation_id}", response_model=ConversationDetail)
async def get_conversation(
    conversation_id: int,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ConversationDetail:
    conversation = await db.scalar(
        select(Conversation)
        .where(
            Conversation.id == conversation_id,
            Conversation.user_id == current_user.id,
        )
        .options(selectinload(Conversation.messages))
    )
    if conversation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )

    messages = sorted(conversation.messages, key=lambda item: item.id)
    return ConversationDetail(
        **_summary(conversation, len(messages)).model_dump(),
        messages=[MessageOut.model_validate(item) for item in messages],
    )


@router.patch("/conversations/{conversation_id}", response_model=ConversationSummary)
async def update_conversation(
    conversation_id: int,
    payload: ConversationUpdate,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ConversationSummary:
    conversation = await db.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.user_id == current_user.id,
        )
    )
    if conversation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )

    conversation.title = payload.title
    message_count = int(
        await db.scalar(
            select(func.count(Message.id)).where(
                Message.conversation_id == conversation.id
            )
        )
        or 0
    )
    await db.commit()
    await db.refresh(conversation)
    return _summary(conversation, message_count)


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(
    conversation_id: int,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    conversation = await db.scalar(
        select(Conversation)
        .where(
            Conversation.id == conversation_id,
            Conversation.user_id == current_user.id,
        )
        .options(selectinload(Conversation.messages))
    )
    if conversation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )

    await db.delete(conversation)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
