# Security Documentation — Kozhikode QuickShare

This document describes the authentication, session isolation, transport security, rate limiting, and authorization controls implemented across `backend/` and `frontend/`.

---

## 1. Authentication & Token Architecture

### Google OAuth 2.0 (Production)
1. **NextAuth OAuth (`frontend/src/lib/auth-options.ts`)**:
   - Uses `GoogleProvider` with `scope: "openid email profile"` and `prompt: "select_account"`.
   - `jwt` callback stores `account.id_token` and `googleIdTokenExp` in NextAuth's encrypted server-side JWT cookie, and deletes them once expired (`isJwtExpired`).
   - `session` callback intentionally **does not** expose `googleIdToken` to client-side JavaScript.
   - `getNextAuthSecret()` throws an error in production (`NODE_ENV === "production"`) if `NEXTAUTH_SECRET` is unset.
2. **Server-Side Token Exchange (`frontend/src/app/api/auth/exchange/route.ts`)**:
   - Reads the NextAuth JWT via `getToken`, verifies `googleIdToken` is present and unexpired, and calls `${BACKEND_INTERNAL_URL}/api/auth/google` server-to-server.
   - Forwards the backend's `Set-Cookie` header back to the browser on the frontend origin.
3. **Backend Google Verification (`backend/app/auth.py` `verify_google_token`)**:
   - Verifies the ID token signature and audience (`settings.GOOGLE_CLIENT_ID`) using `google.oauth2.id_token.verify_oauth2_token`.
   - Rejects tokens missing `email` or with `email_verified != True` (`401`).
   - Returns `503` if `GOOGLE_CLIENT_ID` is not configured.

### Local Development Login (`DEV_LOGIN`)
- `POST /api/auth/dev-login` (`backend/app/routers/auth.py`) is gated by `if not settings.DEV_LOGIN: raise HTTPException(403)`.
- Production blueprints (`render.yaml`) explicitly set `DEV_LOGIN=false` and `COOKIE_SECURE=true`.
- **Startup Secret Guard (`backend/app/config.py`)**: `Settings.validate_security()` runs during FastAPI `lifespan` startup and raises `RuntimeError` if `DEV_LOGIN=false` while `JWT_SECRET` is empty or equals `DEFAULT_INSECURE_JWT_SECRET` (`"dev-kozhikode-quickshare-secret-change-me"`).

### Session Cookie vs. Scoped WebSocket Token (`backend/app/auth.py`)
QuickShare strictly separates REST session credentials from WebSocket auth tokens using a `purpose` claim inside HS256 JWTs (`sub`, `purpose`, `iat`, `exp`):

| Token Type | Purpose Claim | TTL | Delivery | Accepted By |
| :--- | :--- | :--- | :--- | :--- |
| Session token | `"session"` | `JWT_EXPIRE_MINUTES` (default 7 days) | `HttpOnly`, `SameSite=Lax`, `Secure=COOKIE_SECURE`, `path="/"` cookie `qst_session` (or `Authorization: Bearer`) | REST dependencies (`get_optional_user`, `get_current_user`) and cookie-authenticated WS |
| WebSocket token | `"ws"` | `WS_TOKEN_EXPIRE_MINUTES` (default 5 minutes) | Returned by `/api/auth/google`, `/api/auth/dev-login`, and `GET /api/auth/ws-token` | WebSocket endpoints only (`_authenticate_ws_connection`) |

- `decode_session_token(token, expected_purpose=...)` rejects tokens whose `purpose` claim does not match `expected_purpose`. Thus, a `ws_token` cannot be replayed against REST API endpoints (`401`, verified in `backend/tests/test_api.py`).
- Frontend `useWebSocket` (`frontend/src/hooks/use-ws.ts`) avoids placing tokens in URL query strings by opening the socket and sending `{"type": "auth", "token": activeToken}` in the first JSON frame (5-second server timeout in `_authenticate_ws_connection`).

---

## 2. Transport, CORS, Origin & HTTP Security Headers

### Backend Middleware (`backend/app/main.py`)
- **CORS**: `allow_origins=settings.allowed_origins()` (`FRONTEND_ORIGIN` stripped of trailing `/`, plus `http://localhost:3000` and `http://127.0.0.1:3000`), `allow_credentials=True`, `allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"]`, `allow_headers=["Content-Type", "Authorization"]`.
- **HTTP Security Headers** (`add_security_headers` middleware):
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Cache-Control: no-store`
- **WebSocket Origin Check (`backend/app/routers/chat.py`)**:
  - `_is_allowed_ws_origin` checks the `Origin` header (when present) against `settings.allowed_origins()` and closes with `WS_1008_POLICY_VIOLATION` if disallowed.

### Frontend Headers (`frontend/next.config.ts`)
Applied to `/(.*)`:
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

---

## 3. Rate Limiting (`backend/app/rate_limit.py`)

In-memory `SlidingWindowLimiter` (protected by `asyncio.Lock`) enforces per-key request budgets with HTTP `429`:

| Limiter | Limit | Window | Scope / Endpoints |
| :--- | :---: | :---: | :--- |
| `auth_limiter` | 20 req | 60s | `google:{client_ip}`, `dev:{client_ip}` (`X-Forwarded-For` first IP or `request.client.host`) |
| `write_limiter` | 40 req | 60s | `ride-create:{user_id}`, `ride-req:{user_id}`, `share-num:{user_id}` |
| `chat_limiter` | 30 req | 60s | `corridor:{user_id}`, `ride-chat:{user_id}`, `ws-corridor:{user_id}`, `ws-ride:{user_id}` |

---

## 4. Authorization & Abuse Controls

- **Owner-only ride mutations**: `respond_to_request`, `mark_no_show`, `book_ride`, `update_booking_details`, `complete_ride`, and `cancel_ride` verify `ride.creator_id == current_user.id` (`403` otherwise).
- **Women-Only enforcement**:
  - Creating or requesting a `WOMEN_ONLY` ride requires `current_user.gender == Gender.FEMALE` (`403` otherwise).
  - `PATCH /api/auth/me` blocks changing `gender` while the user is an `OWNER` or `REQUESTED`/`APPROVED`/`CHECKED_IN` participant in any active (`OPEN`, `READY_TO_BOOK`, `BOOKED`) `WOMEN_ONLY` ride (`403`).
- **Real-time access revocation**:
  - `DECLINE` and `NO_SHOW` invoke `ws_manager.evict_user(f"ride:{ride_id}", user_id)` to close active ride WebSockets immediately.
  - Every incoming WebSocket message on `/ws/rides/{ride_id}` re-queries `_verify_ride_chat_access` before storing or broadcasting.
  - `COMPLETE` and `CANCEL` call `ws_manager.close_room(f"ride:{ride_id}")`.
- **SQLite foreign key enforcement**: `PRAGMA foreign_keys=ON` is executed on every SQLite connection (`backend/app/database.py`).

---

## 5. Known Security Caveats & Operational Notes

- **In-memory rate limiting**: `SlidingWindowLimiter` is per-process and unbounded in key count over long uptimes; multi-worker deployments should move rate limiting to Redis or an edge WAF.
- **No-cookie / Bearer support**: `get_optional_user` accepts either `qst_session` cookie or `Authorization: Bearer <session_token>`, which simplifies API testing; browser clients rely solely on the `HttpOnly` cookie via `/backend-api/*`.
- **Dev-login field elevation**: `POST /api/auth/dev-login` accepts `work_email_verified=True` in the request payload — this is strictly for local/test usage and is completely disabled when `DEV_LOGIN=false`.
