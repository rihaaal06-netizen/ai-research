# Sift — AI Research Desk

Sift is a small research agent. You enter a topic, and it returns a detailed,
sourced report. You can ask follow-up questions in the same thread. Every
conversation is saved so you can open it again later.

**Stack:** FastAPI · LangGraph · Google Gemini · Groq (fallback) · Tavily (web search) ·
Neon Postgres · Redis cache · JWT auth · Argon2 password hashing · HTML/CSS/JS frontend.

## What it does

1. **Plan** — turns your topic into 3–4 focused search queries.
2. **Search** — sends the queries to Tavily and merges up to 8 unique sources.
3. **Write** — sends the sources, topic, and thread history to Gemini with clear
   report rules. If Gemini fails, times out, or has no key, the same prompt goes to Groq.
4. **Finalize** — cleans the output and appends a verified source list built from the
   real Tavily results, not from model memory.
5. **Save** — stores the user message, assistant message, sources, and provider in Neon.

Follow-up questions reuse the same graph, include earlier messages as context, and add
new Tavily results. First-turn reports are cached in Redis by normalized topic
(one hour by default). Follow-ups are not cached because they depend on the thread.

If Tavily is missing or fails, the agent still writes a report from model knowledge and
adds a visible research note saying live search was unavailable. If Redis is down or not
configured, the app works normally without caching.

## Features

- Email signup and login, JWT bearer tokens, Argon2id password hashes (via `pwdlib`).
- Per-user conversation library. Users can only read their own threads.
- Chat thread with user bubbles, formatted Markdown reports, badges for the model used,
  source count, cache hits, fallback use, word count, and model-knowledge-only answers.
- Working menu bar: **New research**, **History** (hide/show library on desktop, drawer on
  mobile), **Theme** (light/dark, remembered in the browser), and an **Account** menu with
  the signed-in email and **Sign out**.
- Responsive layout for desktop and mobile.
- Safe Markdown rendering with bundled `marked` and `DOMPurify`.

## Quick start

```bash
# 1. Create and activate a virtual environment
python -m venv .venv
source .venv/Scripts/activate        # Windows Git Bash
# .venv\Scripts\Activate.ps1         # Windows PowerShell
# source .venv/bin/activate          # macOS / Linux

# 2. Install packages
pip install -r requirements.txt

# 3. Create your environment file
cp .env.example .env

# 4. Fill in .env (see the table below), then start the server
uvicorn app.main:app --reload --port 8000
```

Open **http://127.0.0.1:8000**. API docs are at **http://127.0.0.1:8000/docs**.
Create an account on the sign-in page, then enter a research topic.

On Windows, you can also double-click **`start.bat`**. It starts the server in a
minimised window and opens the app in your browser. Use this if the page is not open
after a restart. To check whether the server is up, open
**http://127.0.0.1:8000/api/health** in the browser; it should show `"status":"ok"`.

On Windows, if `python` opens the Microsoft Store, use the real interpreter path (for
example `C:\Users\<you>\AppData\Local\Python\pythoncore-3.14-64\python.exe -m venv .venv`)
or install Python from python.org and turn off the App Execution Alias for `python`.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | For Neon | Neon Postgres URL. Copy it from the Neon console. `sslmode=require` and `channel_binding=require` are accepted and translated for asyncpg. |
| `JWT_SECRET` | Yes | Random signing secret, at least 32 characters. Generate with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Example values are rejected. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No | Token lifetime. Default `10080` (7 days). |
| `REDIS_URL` | For cache | Redis/Upstash/Redis Cloud URL. Leave empty to disable caching. |
| `CACHE_TTL_SECONDS` | No | Cache lifetime. Default `3600`. Set `0` to disable. |
| `GEMINI_API_KEY` | Yes (primary) | Google AI Studio key. |
| `GEMINI_MODEL` | No | Default `gemini-3.8-flash`. |
| `GROQ_API_KEY` | Yes (fallback) | Groq key. Used when Gemini fails. |
| `GROQ_MODEL` | No | Default `openai/gpt-oss-120b`. |
| `TAVILY_API_KEY` | Yes (web search) | Tavily key. Without it, reports use model knowledge only. |
| `LLM_TIMEOUT_SECONDS` | No | Timeout for Groq requests. Default `120`. |
| `GEMINI_TIMEOUT_SECONDS` | No | Timeout for Gemini before trying Groq. Default `45`. |
| `SEARCH_TIMEOUT_SECONDS` | No | Timeout for each Tavily query. Default `30`. |
| `MAX_OUTPUT_TOKENS` | No | Output token cap for both writers. Default `8192`. |

Where to get keys:

- Neon Postgres — https://console.neon.tech
- Redis (Upstash or Redis Cloud) — https://upstash.com or https://redis.io/cloud/
- Gemini — https://aistudio.google.com/apikey
- Groq — https://console.groq.com/keys
- Tavily — https://app.tavily.com

### Local development fallback

- If `DATABASE_URL` is empty or still the example value, the app uses `sift_local.db` in
  the project root. This is only a convenience for trying the UI. Add a real Neon URL to
  use Neon; tables are created automatically on startup (`users`, `conversations`,
  `messages`). The `/api/health` endpoint reports `"database_backend": "neon"` or
  `"local-sqlite"`.
- If `REDIS_URL` is empty or still the example value, Redis caching is off. Add a real
  Redis URL to turn it on. Cache failures never stop a request.

## API

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | No | `{ "email", "password" }` → JWT + user. Password must be 8–128 characters. |
| `POST` | `/api/auth/login` | No | `{ "email", "password" }` → JWT + user. |
| `GET` | `/api/auth/me` | Bearer | Current user. |
| `POST` | `/api/chat` | Bearer | `{ "message", "conversation_id"? }` → new user/assistant messages and the conversation summary. Omit `conversation_id` to start a thread. |
| `GET` | `/api/conversations` | Bearer | Previous conversations for the current user, newest first. |
| `GET` | `/api/conversations/{id}` | Bearer | Full conversation with messages. Returns 404 for another user's thread. |
| `GET` | `/api/health` | No | Which services are configured and which database backend is active. |

Send the token as `Authorization: Bearer <token>`.

Example:

```bash
curl -X POST http://127.0.0.1:8000/api/chat \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message":"What are the main benefits and limits of solid-state batteries?"}'

# Follow-up in the same thread
curl -X POST http://127.0.0.1:8000/api/chat \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message":"Which manufacturing challenges matter most?","conversation_id":1}'
```

## Project layout

```text
app/
  main.py            FastAPI app, static files, health check, startup/shutdown
  config.py          Settings from .env
  database.py        Async engine, Neon URL translation, local SQLite fallback
  models.py          User, Conversation, Message (JSONB on Postgres)
  schemas.py         Request/response models
  security.py        Argon2 hashing, JWT create/verify, current-user dependency
  cache.py           Fail-open async Redis cache
  routers/
    auth.py          Register, login, me
    chat.py          Chat, conversation list/detail, cache + persistence
  agent/
    graph.py         LangGraph: plan → search → write → finalize
    search.py        Tavily REST client
    llm.py           Gemini primary, Groq fallback
frontend/
  index.html         Auth page, workspace, menu bar, account menu, chat
  styles.css         Responsive light/dark themes
  app.js             API calls, auth, threads, history, theme, menu behavior
  vendor/            marked and DOMPurify (bundled, no CDN needed)
requirements.txt
.env.example
```

## Notes

- **Security:** passwords are stored as Argon2id hashes. JWTs use HS256 and expire.
  Conversation queries always filter by the logged-in user ID. The token is kept in
  `localStorage` for simplicity; for a high-security deployment, prefer an HttpOnly cookie.
- **Sources:** the app appends its own numbered source list from the actual Tavily results,
  and strips any source section the model tries to write. Inline `[n]` citations come from
  the model and should still be checked for accuracy.
- **Costs:** each first-turn report runs 3–4 Tavily `advanced` searches and one model call.
  Follow-ups run 3 searches and one model call. Tune `MAX_OUTPUT_TOKENS` or query counts in
  `app/agent/graph.py` if needed.
- **Model names change.** `gemini-3.8-flash` and `openai/gpt-oss-120b` are current defaults
  at build time. You can change `GEMINI_MODEL` and `GROQ_MODEL` in `.env` without code edits.
- **Not included:** password reset, email verification, rate limiting, and conversation
  deletion. Add those before a public deployment.
