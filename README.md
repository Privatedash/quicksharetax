# Kozhikode QuickShare — Commuter Ride-Share & Cab-Splitting PWA (MVP)

Mobile-first Progressive Web App (PWA) for daily commuters in **Kozhikode, Kerala** to coordinate and split fares on commercial autos (3-seaters) and cabs (4-seaters) between major transit hubs and workplaces during rush hours.

---

## Monorepo Structure

```text
quicksharetaxi/
├── backend/                  # FastAPI + SQLAlchemy (async) + WebSockets
│   ├── app/
│   │   ├── main.py           # App entry, CORS, lifespan startup seeding
│   │   ├── config.py         # Pydantic settings (.env)
│   │   ├── database.py       # Async engine (SQLite aiosqlite or PostgreSQL asyncpg)
│   │   ├── models.py         # User, Hub, Ride, RideParticipant, Message
│   │   ├── schemas.py        # Pydantic v2 request/response models
│   │   ├── serializers.py    # Fare split calculation & WhatsApp privacy rules
│   │   ├── auth.py           # Google ID token verifier & HttpOnly JWT cookies
│   │   ├── ws.py             # Room-based WebSocket ConnectionManager
│   │   └── routers/
│   │       ├── auth.py       # /api/auth/* (Google exchange, Dev Login, profile)
│   │       ├── hubs.py       # /api/hubs
│   │       ├── rides.py      # /api/rides/* state machine
│   │       └── chat.py       # Corridor & Private Ride REST + WebSockets
│   ├── seed.py               # Phase 1 Kozhikode hubs seed script
│   ├── tests/test_api.py     # API, state machine, privacy & WebSocket tests
│   └── requirements.txt
└── frontend/                 # Next.js (App Router) + Tailwind + Auth.js
    ├── public/
    │   ├── manifest.webmanifest
    │   └── icon.svg
    └── src/
        ├── app/
        │   ├── page.tsx              # / — Ride Discovery Feed
        │   ├── community/page.tsx    # /community — Corridor Community Chat
        │   ├── rides/new/page.tsx    # /rides/new — Publish a Ride
        │   ├── rides/[id]/page.tsx   # /rides/[id] — Ride Detail, Booking & Private Chat
        │   ├── profile/page.tsx      # /profile — Auth & Commuter Profile
        │   └── api/auth/[...nextauth]/route.ts
        ├── components/
        └── lib/
```

---

## Prerequisites

- **Python** 3.9+
- **Node.js** 20+ and **npm**
- **PostgreSQL** (optional — defaults to `sqlite+aiosqlite:///./quickshare.db` for instant local startup)

---

## 1. Run the Backend (`/backend`)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Seed the 10 Phase 1 Kozhikode hubs (also runs automatically on FastAPI startup):

```bash
python seed.py
```

Start the FastAPI development server on port `8000`:

```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Run backend tests:

```bash
pytest -v
```

### Using PostgreSQL instead of SQLite (Optional)

Update `DATABASE_URL` in `backend/.env`:

```env
DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/quicksharetaxi
```

---

## 2. Run the Frontend (`/frontend`)

Open a second terminal:

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

Open **http://localhost:3000** in your browser (or mobile viewport / DevTools device mode).

---

## 3. Authentication Modes

### Local Development (`DEV_LOGIN=true`)
Enabled by default in `backend/.env.example` so you can test the full commuter flow immediately without Google OAuth keys:
- Visit **http://localhost:3000/profile** (or click any **Sign In** prompt).
- Choose one of the pre-configured Kozhikode commuter personas (e.g., *Aisha K*, *Rahul Menon*, *Meera Nair*) or sign in with any custom email/name/gender.
- FastAPI issues an `HttpOnly` JWT session cookie (`qst_session`).

### Production Google OAuth 2.0
1. Create a Google Cloud OAuth 2.0 Client ID (Web application) with authorized redirect URI:
   `http://localhost:3000/api/auth/callback/google`
2. Set the same `GOOGLE_CLIENT_ID` in `backend/.env` and `frontend/.env.local` (plus `GOOGLE_CLIENT_SECRET` and a random `NEXTAUTH_SECRET` in `frontend/.env.local`).
3. Set `DEV_LOGIN=false` in `backend/.env` when deploying to production.

