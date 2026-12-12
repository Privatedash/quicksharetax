# System Architecture — Kozhikode QuickShare

**Kozhikode QuickShare (`quicksharetaxi`)** is a mobile-first Progressive Web App (PWA) for daily commuters in Kozhikode, Kerala to coordinate and split fares on commercial autos (`AUTO_3`) and cabs (`CAB_4`).

---

## 1. High-Level Topology

```text
+-------------------------------------------------------------------+
| Browser / Mobile PWA (Next.js 15 App Router + React 19)           |
|  - Pages: /, /community, /rides/new, /rides/[id], /my-rides,      |
|           /profile                                                |
+----------------------+-------------------------------+------------+
                       | HTTPS (same-origin)           | WSS (direct)
                       v                               |
+-----------------------------------------+            |
| Next.js Server (Vercel / localhost:3000)|            |
|  - /api/auth/[...nextauth] (Google OAuth)            |
|  - /api/auth/exchange (server -> backend)            |
|  - Rewrite: /backend-api/* ->           |            |
|             BACKEND_INTERNAL_URL/api/*  |            |
+----------------------+------------------+            |
                       | HTTP/HTTPS                    |
                       v                               v
+-------------------------------------------------------------------+
| FastAPI Backend (Render / localhost:8000)                         |
|  - Routers: /api/auth, /api/hubs, /api/rides, /api/messages,      |
|             /api/health                                           |
|  - WebSockets: /ws/corridor/{o}/{d}, /ws/rides/{id}               |
|  - In-memory: ConnectionManager (ws.py), SlidingWindowLimiter     |
+----------------------+--------------------------------------------+
                       | SQLAlchemy Async (aiosqlite / asyncpg)
                       v
+-------------------------------------------------------------------+
| Database                                                          |
|  - Local Dev: SQLite (backend/quickshare.db)                      |
|  - Production: Managed PostgreSQL (Supabase / Neon)               |
+-------------------------------------------------------------------+
```

### Why `/backend-api/*` Proxy + Direct WebSocket?

1. **First-party `HttpOnly` cookies**: `frontend/next.config.ts` rewrites `/backend-api/:path*` to `${BACKEND_INTERNAL_URL}/api/:path*`. Because the browser talks to its own origin for REST calls, FastAPI's `qst_session` cookie stays first-party on the frontend domain and avoids cross-site cookie blocking.
2. **Direct WebSocket connection**: Vercel serverless rewrites do not proxy long-lived WebSocket connections. Instead, `frontend/src/hooks/use-ws.ts` connects directly to `NEXT_PUBLIC_WS_URL` (on Render or `:8000` locally) and authenticates using a short-lived `ws_token` fetched from `/backend-api/auth/ws-token`.

---

## 2. Monorepo Structure

```text
quicksharetaxi/
├── AGENTS.md                        # Root AI agent rules & doc index
├── README.md                        # Local setup instructions
├── DEPLOYMENT.md                    # Vercel + Render + Supabase/Neon guide
├── render.yaml                      # Render Blueprint for backend service
├── docs/                            # Living architecture, domain, security, privacy & AI docs
├── .agents/                         # Antigravity lifecycle hooks (hooks.json)
├── .githooks/                       # Optional Git pre-commit doc-sync hook
├── backend/
│   ├── requirements.txt
│   ├── seed.py                      # 10 Phase 1 Kozhikode hubs (idempotent seeder)
│   ├── tests/test_api.py            # End-to-end API, state machine, privacy & WS tests
│   └── app/
│       ├── main.py                  # FastAPI app, lifespan, CORS, security headers, migrations
│       ├── config.py                # Pydantic BaseSettings (.env) + validate_security()
│       ├── database.py              # Async SQLAlchemy engine & PostgreSQL/SQLite URL normalizer
│       ├── models.py                # ORM models & enums
│       ├── schemas.py               # Pydantic v2 validation & UTC/phone helpers
│       ├── serializers.py           # Fare metrics & privacy-enforcing DTO builders
│       ├── auth.py                  # JWT creation/decoding, Google ID token verify, cookies
│       ├── rate_limit.py            # In-memory SlidingWindowLimiter instances
│       ├── ws.py                    # In-memory room-based WebSocket ConnectionManager
│       └── routers/
│           ├── auth.py              # /api/auth/*
│           ├── hubs.py              # /api/hubs
│           ├── rides.py             # /api/rides/*
│           └── chat.py              # /api/messages/* and /ws/*
└── frontend/
    ├── next.config.ts               # /backend-api rewrite + HTTP security headers
    ├── public/manifest.webmanifest  # PWA manifest (standalone, portrait, teal #0f766e)
    └── src/
        ├── app/
        │   ├── page.tsx             # / — Ride Discovery Feed & filters
        │   ├── community/page.tsx   # /community — Corridor real-time chat
        │   ├── rides/new/page.tsx   # /rides/new — Publish a Ride (MyRidesHub post tab)
        │   ├── rides/[id]/page.tsx  # /rides/[id] — Ride detail, approvals, check-in, private chat
        │   ├── my-rides/page.tsx    # /my-rides — User's active/past rides & publishing
        │   ├── profile/page.tsx     # /profile — Auth, profile settings, account deletion
        │   └── api/auth/
        │       ├── [...nextauth]/route.ts  # NextAuth Google OAuth handler
        │       └── exchange/route.ts       # Server-side Google ID token -> FastAPI session cookie
        ├── components/              # AppShell, AuthProvider, RideCard, MyRidesHub, SignInCard, UI
        ├── hooks/use-ws.ts          # Reconnecting WebSocket client with first-frame auth
        └── lib/                     # api.ts, auth-options.ts, types.ts, utils.ts
```

---

## 3. Backend Layer Details

### Startup Lifespan (`backend/app/main.py`)
On application startup (`lifespan`):
1. `settings.validate_security()` verifies `JWT_SECRET` is not the insecure default when `DEV_LOGIN=false`.
2. `Base.metadata.create_all` creates any missing tables.
3. `_ensure_schema_migrations(conn)` idempotently adds post-MVP columns (currently `ride_participants.phone_shared`) for both SQLite (`PRAGMA table_info`) and PostgreSQL (`ADD COLUMN IF NOT EXISTS`).
4. `seed_hubs(session)` upserts the 10 Phase 1 Kozhikode hubs (`backend/seed.py`).

### Database Normalization (`backend/app/database.py`)
`_normalize_database_url` handles both local SQLite and managed PostgreSQL (Supabase/Neon):
- Rewrites `postgres://` and `postgresql://` prefixes to `postgresql+asyncpg://`.
- Translates libpq query params (`sslmode` -> `connect_args["ssl"]`) and strips unsupported `channel_binding` / `pgbouncer` query parameters.
- Disables asyncpg prepared-statement caching (`statement_cache_size=0`) when `pgbouncer=true` or port `6543` (Supabase Transaction Pooler) is used.
- For SQLite, sets `check_same_thread=False` and enforces `PRAGMA foreign_keys=ON` on each connection.

### Data Model (`backend/app/models.py`)

```text
Hub (id, name [unique], category [TRANSIT|WORKPLACE], landmark_note, is_active)
  ^
  |-- User.workplace_hub_id (ON DELETE SET NULL)
  |-- Ride.origin_hub_id / Ride.destination_hub_id (ON DELETE RESTRICT)

User (id, email [unique], name, avatar_url, gender, phone_whatsapp,
      workplace_hub_id, work_email_verified, completed_rides, no_show_count, created_at)
  ^
  |-- Ride.creator_id (ON DELETE CASCADE)
  |-- RideParticipant.user_id (ON DELETE CASCADE)
  |-- Message.sender_id (ON DELETE CASCADE)

Ride (id, creator_id, origin_hub_id, destination_hub_id, departure_time,
      train_or_bus_note, vehicle_type [AUTO_3|CAB_4], total_seats,
      estimated_total_fare, gender_preference [ANY|WOMEN_ONLY],
      status [OPEN|READY_TO_BOOK|BOOKED|COMPLETED|CANCELLED],
      vehicle_number, pickup_spot_note, created_at)
  ^
  |-- RideParticipant (id, ride_id, user_id, role [OWNER|RIDER],
  |                    status [REQUESTED|APPROVED|DECLINED|CHECKED_IN|NO_SHOW],
  |                    phone_shared, updated_at)  [UNIQUE(ride_id, user_id)]
  |-- Message (id, channel_type [CORRIDOR|RIDE], corridor_key, ride_id,
               sender_id, content, created_at)
```

### Real-Time WebSockets (`backend/app/ws.py`, `backend/app/routers/chat.py`)
- `ws_manager` is an in-memory `ConnectionManager` mapping `room -> {WebSocket: user_id}`.
- Room naming:
  - Corridor chat: `corridor:{origin_hub_id}:{destination_hub_id}`
  - Ride detail & private ride chat: `ride:{ride_id}`
- Ride state mutations (`request`, `respond`, `share-number`, `checkin`, `no-show`, `book`, `booking-details`, `complete`, `cancel`) broadcast `{"type": "ride_updated", "ride_id": ride_id}` so connected clients re-fetch `GET /api/rides/{ride_id}`.
- Declining or marking a rider `NO_SHOW` calls `ws_manager.evict_user(...)`; completing or cancelling a ride calls `ws_manager.close_room(...)`.

---

## 4. Frontend Layer Details

- **Auth State Bridge (`frontend/src/components/auth-provider.tsx`)**:
  - Wraps the app in NextAuth `SessionProvider` and `AuthStateBridge`.
  - On mount, checks `GET /backend-api/health` (to learn `dev_login`) and `GET /backend-api/auth/me`.
  - When NextAuth finishes Google sign-in (`nextStatus === "authenticated"` and `user === null`), calls `POST /api/auth/exchange` so Next.js exchanges the server-side `googleIdToken` for FastAPI's `qst_session` cookie and an initial `ws_token`.
- **WebSocket Hook (`frontend/src/hooks/use-ws.ts`)**:
  - Fetches a fresh `ws_token` via `getFreshWsToken()`, opens a WebSocket to `getWsBaseUrl() + path`, sends `{"type": "auth", "token": activeToken}` as the first frame on `onopen`, and reconnects every `2500ms` if closed unexpectedly.

---

## 5. Deployment & Scaling Constraints

- **Production targets (`render.yaml`, `DEPLOYMENT.md`)**:
  - Frontend on **Vercel** (`BACKEND_INTERNAL_URL`, `NEXT_PUBLIC_WS_URL`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`).
  - Backend on **Render** (`singapore` region, Python `3.12.8`, single Uvicorn worker, `/api/health` health check).
  - PostgreSQL on **Supabase** or **Neon**.
- **Single-instance in-memory state**: Both `ws_manager` (`ConnectionManager`) and the rate limiters (`SlidingWindowLimiter`) live in Python process memory. Scaling the backend beyond 1 worker/instance requires replacing them with a shared store (e.g., Redis pub/sub and Redis rate-limit counters).
