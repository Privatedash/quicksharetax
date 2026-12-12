# QuickShare Taxi (`quicksharetaxi`) — AI Agent Guide

Project: **Kozhikode QuickShare** — mobile-first commuter ride-sharing and auto/cab fare-splitting PWA for Kozhikode, Kerala (`backend/` FastAPI + SQLAlchemy async, `frontend/` Next.js 15 App Router + NextAuth).

## Documentation Index

Read the relevant guide before making changes, and **update the corresponding doc(s) whenever your changes alter system behavior**:

- [docs/ai.md](./docs/ai.md) — AI runtime status, codebase map, coding invariants, verification commands, and doc-sync hook workflow.
- [docs/architecture.md](./docs/architecture.md) — Monorepo layout, Next.js `/backend-api/*` proxy, FastAPI + SQLite/PostgreSQL database layer, WebSocket rooms, and deployment topology.
- [docs/business-logic.md](./docs/business-logic.md) — Phase 1 hubs, vehicle capacities, ride & participant state machines, IST rush-hour filtering, fare splitting, and chat channels.
- [docs/security.md](./docs/security.md) — Google OAuth server-side token exchange, `HttpOnly` JWT session cookies vs scoped `ws_token`, CORS/WS origin checks, headers, rate limiting, and authorization boundaries.
- [docs/privacy.md](./docs/privacy.md) — Public vs private user schemas (`UserPublic` vs `UserMe`), explicit opt-in WhatsApp sharing & auto-revocation, gated ride details, `WOMEN_ONLY` locks, and account deletion.

## Non-Negotiable Invariants

1. **Never weaken privacy gates**: `phone_whatsapp` must never appear in `UserPublic` or `RideDetailOut.participants[].shared_phone` unless the ride is active (`OPEN`/`READY_TO_BOOK`/`BOOKED`), the viewer is an `OWNER` or `APPROVED`/`CHECKED_IN` participant, and the target explicitly set `phone_shared=True`. Clear `phone_shared=False` on `DECLINE`, `NO_SHOW`, `COMPLETE`, `CANCEL`, or when clearing `phone_whatsapp`.
2. **Keep `session` and `ws` JWT scopes separate**: `ws_token` (`purpose="ws"`, 5-minute TTL) must never authenticate REST endpoints; `qst_session` (`purpose="session"`) is `HttpOnly`.
3. **Keep `DEV_LOGIN=false` safe in production**: `Settings.validate_security()` in `backend/app/config.py` must continue rejecting default `JWT_SECRET` when `DEV_LOGIN=false`.
4. **Preserve schema compatibility**: New columns on existing tables must be added idempotently in `_ensure_schema_migrations()` in `backend/app/main.py` for both SQLite and PostgreSQL.
5. **Run verification after edits**:
   - Backend tests: `cd backend && .venv/bin/pytest -v` (or `pytest -v` in activated venv)
   - Frontend checks: `cd frontend && npm run lint && npm run build`

## Documentation Sync Requirement

This repo includes an Antigravity `Stop` hook (`.agents/hooks.json` -> `.agents/hooks/check_docs_on_update.py`) and an optional Git `pre-commit` hook (`.githooks/pre-commit`) that flag code updates made without updating the corresponding `docs/*.md` files. Always keep `docs/` accurate before wrapping up a change.
