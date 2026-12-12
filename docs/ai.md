# AI & Agent Documentation — Kozhikode QuickShare

## 1. Runtime AI/ML Status

QuickShare Taxi currently has **no runtime AI, LLM, or ML components** in either `backend/` or `frontend/`.

- Ride matching, time-window filtering (`next_2h`, `morning_rush`, `evening_rush`, `all`), fare splitting (`math.ceil`), and access control are entirely deterministic.
- There are no AI API keys, model endpoints, or automated moderation/ranking pipelines in the application runtime.
- If AI features (e.g., smart corridor matching, ETA estimation, or chat moderation) are introduced in the future, document their provider, prompts/models, data-sharing boundaries (especially PII/WhatsApp exclusions), and fallback behavior in this file and in [privacy.md](./privacy.md).

---

## 2. AI Coding Assistant Context Map

Use this file map to locate authoritative logic quickly without guessing:

| Concern | Authoritative Files |
| :--- | :--- |
| Settings & security validation | `backend/app/config.py` |
| Database engine, URL normalization, session | `backend/app/database.py` |
| ORM models & enums | `backend/app/models.py` |
| Startup lifespan, CORS, security headers, migrations | `backend/app/main.py` |
| Seeded Phase 1 Kozhikode hubs | `backend/seed.py` |
| Auth tokens, cookies, Google ID token verification | `backend/app/auth.py`, `backend/app/routers/auth.py` |
| Ride state machine & discovery filters | `backend/app/routers/rides.py` |
| Fare calculation & privacy serialization | `backend/app/serializers.py` |
| Request/response validation & phone normalization | `backend/app/schemas.py` |
| In-memory sliding-window rate limiters | `backend/app/rate_limit.py` |
| Corridor & ride chat REST + WebSockets | `backend/app/routers/chat.py`, `backend/app/ws.py` |
| Backend integration & privacy tests | `backend/tests/test_api.py` |
| Frontend proxy & HTTP security headers | `frontend/next.config.ts` |
| NextAuth Google OAuth & server token exchange | `frontend/src/lib/auth-options.ts`, `frontend/src/app/api/auth/exchange/route.ts` |
| Frontend API client, types & auth context | `frontend/src/lib/api.ts`, `frontend/src/lib/types.ts`, `frontend/src/components/auth-provider.tsx` |
| WebSocket client hook | `frontend/src/hooks/use-ws.ts` |
| Deployment config & guide | `render.yaml`, `DEPLOYMENT.md` |

---

## 3. Coding Conventions & Invariants for AI Agents

1. **UTC internally, IST for display/rush-hour windows**:
   - Store and compare timestamps as timezone-aware UTC (`ensure_utc` in `backend/app/schemas.py`).
   - SQLite returns naive datetimes on read, so backend code must pass datetimes through `ensure_utc()` before arithmetic or comparison.
   - `morning_rush` (`07:00–11:00`) and `evening_rush` (`16:00–20:00`) are evaluated in `IST = UTC+05:30` (`backend/app/routers/rides.py`).
2. **Backend owns all authorization and privacy rules**:
   - Never rely on frontend hiding alone for `vehicle_number`, `pickup_spot_note`, `shared_phone`, or participant lists. Enforce visibility in `backend/app/serializers.py` (`ride_to_out`, `ride_to_detail_out`) and `backend/app/routers/chat.py`.
3. **Never expose `googleIdToken` to browser JavaScript**:
   - `authOptions.callbacks.session` in `frontend/src/lib/auth-options.ts` intentionally omits `googleIdToken`; browser sign-in exchanges via `POST /api/auth/exchange`.
4. **Idempotent startup migrations**:
   - `backend/app/main.py` uses `Base.metadata.create_all` plus `_ensure_schema_migrations(conn)` instead of Alembic. Any new column added to an existing table must be checked/added in `_ensure_schema_migrations` for both `sqlite` and PostgreSQL.
5. **Preserve rate-limiter & WebSocket semantics**:
   - `SlidingWindowLimiter` (`backend/app/rate_limit.py`) and `ConnectionManager` (`backend/app/ws.py`) are single-process in-memory structures. Keep them async-lock safe (`asyncio.Lock`) and note multi-worker limitations in [architecture.md](./architecture.md).

---

## 4. Standard Verification Commands

Run relevant checks after every code modification:

```bash
# Backend test suite (uses isolated temp SQLite DB with DEV_LOGIN=true)
cd backend && .venv/bin/pytest -v

# Frontend lint & production build
cd frontend && npm run lint && npm run build
```

---

## 5. Automatic Documentation Sync Hooks

This repository configures two hooks to ensure documentation stays synchronized when code changes:

1. **Antigravity Lifecycle Hook** (`.agents/hooks.json` -> `.agents/hooks/check_docs_on_update.py`):
   - Fires on the `Stop` event (`terminationReason == "NO_TOOL_CALL"`, only when `continuationActive` is `false`).
   - Inspects modified/untracked files via `git status --porcelain`, maps changed source files to affected `docs/*.md` files, and instructs the agent to continue and update any un-updated docs once per change state.
2. **Git Pre-Commit Hook** (`.githooks/pre-commit`):
   - Optional local Git hook for manual commits. Activate once with:
     ```bash
     git config core.hooksPath .githooks
     ```
   - Checks staged files against the same source-to-doc mapping and prompts/blocks if code affecting documented areas is committed without updating the relevant `docs/*.md` file (bypassable with `SKIP_DOC_CHECK=1 git commit ...` for trivial refactors).

### Path-to-Documentation Mapping

| Changed Path Pattern | Required / Suggested Doc(s) |
| :--- | :--- |
| `backend/app/models.py`, `backend/app/database.py`, `backend/app/main.py`, `frontend/next.config.ts`, `render.yaml`, `DEPLOYMENT.md` | `docs/architecture.md` |
| `backend/app/routers/rides.py`, `backend/app/routers/hubs.py`, `backend/app/routers/chat.py`, `backend/app/schemas.py`, `backend/seed.py` | `docs/business-logic.md` |
| `backend/app/auth.py`, `backend/app/config.py`, `backend/app/rate_limit.py`, `backend/app/routers/auth.py`, `frontend/src/lib/auth-options.ts`, `frontend/src/app/api/auth/**` | `docs/security.md` |
| `backend/app/serializers.py`, `backend/app/routers/auth.py`, `backend/app/routers/rides.py`, `backend/app/routers/chat.py` | `docs/privacy.md` |
| `backend/app/ws.py`, `frontend/src/hooks/use-ws.ts`, `frontend/src/lib/api.ts`, `frontend/src/components/auth-provider.tsx` | `docs/architecture.md`, `docs/security.md` |
| `.agents/**`, `AGENTS.md`, `docs/**` | `docs/ai.md` |
