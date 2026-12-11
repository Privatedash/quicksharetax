# Deployment Guide — Kozhikode QuickShare

This guide covers deploying **Kozhikode QuickShare** using:
- **Database:** Supabase or Neon (Managed PostgreSQL)
- **Backend (`backend/`):** Render (FastAPI + WebSockets via `render.yaml`)
- **Frontend (`frontend/`):** Vercel (Next.js 15 App Router + NextAuth)

---

## Architecture Overview

- **HTTP API requests** go from the browser to `/backend-api/*` on Vercel, which `frontend/next.config.ts` proxies to `BACKEND_INTERNAL_URL/api/*`. This keeps the `qst_session` `HttpOnly` cookie first-party on the frontend domain.
- **WebSocket connections** connect directly from the browser (`frontend/src/hooks/use-ws.ts`) to `NEXT_PUBLIC_WS_URL` (`wss://...` on Render) using a short-lived `?token=` parameter from `/backend-api/auth/ws-token`.
- **Database schema & hubs:** On startup, `backend/app/main.py` automatically runs `Base.metadata.create_all` and `seed_hubs` (the 10 Phase 1 Kozhikode hubs). `backend/app/database.py` automatically converts `postgres://` or `postgresql://` URLs to `postgresql+asyncpg://` and maps `sslmode` / `pgbouncer` query parameters.

---

## Step 1: Push Your Code to GitHub

Ensure all changes (including `render.yaml` and this guide) are committed and pushed to `main`:

```bash
git push origin main
```

---

## Step 2: Create a PostgreSQL Database (Supabase or Neon)

Pick a region close to Kerala (**Mumbai `ap-south-1`** or **Singapore `ap-southeast-1`**):

### Option A: Supabase
1. Create a new project in [Supabase](https://supabase.com/).
2. Go to **Connect → Connection String**.
3. Copy the **Session pooler** URI (port `5432`) or **Transaction pooler** URI (port `6543`). It looks like:
   ```text
   postgresql://postgres.<project-ref>:<password>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres
   ```

### Option B: Neon
1. Create a new project in [Neon](https://neon.tech/) in **Singapore (`ap-southeast-1`)**.
2. Copy the pooled connection string (`postgresql://...?sslmode=require`).

Keep this URI ready as `DATABASE_URL` for Step 4.

---

## Step 3: Create Google OAuth 2.0 Credentials

1. Open [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services → Credentials**.
2. Click **Create Credentials → OAuth client ID** (Application type: **Web application**).
   - *(If prompted, configure the OAuth consent screen first with External user type and your app name.)*
3. Add your production Vercel URL (you can use a temporary placeholder and update it right after Step 5):
   - **Authorized JavaScript origins:**
     `https://<your-vercel-app>.vercel.app`
   - **Authorized redirect URIs:**
     `https://<your-vercel-app>.vercel.app/api/auth/callback/google`
4. Save the **Client ID** and **Client Secret**.

---

## Step 4: Deploy the Backend on Render

1. Sign in to [Render](https://render.com/) and click **New + → Blueprint**.
2. Connect your GitHub repository. Render will detect `render.yaml` at the repo root and configure:
   - Service name: `quicksharetaxi-api`
   - Root directory: `backend`
   - Region: `singapore`
   - Build command: `pip install -r requirements.txt`
   - Start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - Health check path: `/api/health`
   - `DEV_LOGIN=false`, `COOKIE_SECURE=true`, `PYTHON_VERSION=3.12.8`, and auto-generated `JWT_SECRET`
3. Fill in the three prompted environment variables:
   - `DATABASE_URL`: your Supabase or Neon connection string from Step 2
   - `GOOGLE_CLIENT_ID`: your Google OAuth Client ID from Step 3
   - `FRONTEND_ORIGIN`: `https://<your-vercel-app>.vercel.app` *(exact HTTPS origin, no trailing slash)*
4. Click **Apply** to deploy.
5. Once live, copy your Render service URL (e.g. `https://quicksharetaxi-api.onrender.com`) and verify:
   ```text
   https://<your-render-url>/api/health
   ```
   Expected response:
   ```json
   {"status": "ok", "dev_login": false}
   ```

---

## Step 5: Deploy the Frontend on Vercel

1. Sign in to [Vercel](https://vercel.com/) and click **Add New → Project**.
2. Import your GitHub repository.
3. Set **Root Directory** to `frontend`.
4. Generate a secret for NextAuth locally:
   ```bash
   openssl rand -hex 32
   ```
5. Under **Environment Variables**, add all six before deploying (`NEXT_PUBLIC_WS_URL` is inlined at build time):

   | Name | Value |
   | --- | --- |
   | `BACKEND_INTERNAL_URL` | `https://<your-render-url>` *(no `/api` suffix)* |
   | `NEXT_PUBLIC_WS_URL` | `wss://<your-render-url>` *(must use `wss://`)* |
   | `NEXTAUTH_URL` | `https://<your-vercel-app>.vercel.app` |
   | `NEXTAUTH_SECRET` | Output of `openssl rand -hex 32` |
   | `GOOGLE_CLIENT_ID` | Google OAuth Client ID from Step 3 |
   | `GOOGLE_CLIENT_SECRET` | Google OAuth Client Secret from Step 3 |

6. Click **Deploy**.

---

## Step 6: Finalize Domains & Redeploy if Needed

Once Vercel assigns your final URL (`https://<your-vercel-app>.vercel.app`):
1. **Google Cloud Console:** Confirm the **Authorized JavaScript origin** and **Authorized redirect URI** (`.../api/auth/callback/google`) match your exact Vercel URL.
2. **Render:** Confirm `FRONTEND_ORIGIN` matches your exact Vercel URL (no trailing slash). If you updated it, Render will redeploy automatically or you can click **Manual Deploy**.
3. **Vercel:** Confirm `NEXTAUTH_URL` matches your exact Vercel URL. If you changed any Vercel env var after the initial deploy, trigger a **Redeploy** from the Deployments tab.

---

## Step 7: Post-Deploy Verification

1. **Hubs seeded:** Open `https://<your-vercel-app>.vercel.app/` and verify the 10 Kozhikode hubs appear in the origin/destination selectors.
2. **Dev Login disabled & Google Auth working:** Open `/profile`. Confirm **Dev Login** is hidden and **Sign in with Google** completes and loads your profile.
3. **Ride creation:** Create a test ride on `/rides/new` and confirm it appears in the discovery feed.
4. **WebSockets live:** Open `/community` or a ride detail page (`/rides/<id>`), open Browser DevTools → **Network → WS**, and verify the socket connects cleanly to `wss://<your-render-url>/api/ws/...`.

---

## Troubleshooting

- **First request takes 30–50 seconds:** Render's `free` plan spins down after 15 minutes of inactivity. Switch `plan: free` to `plan: starter` in `render.yaml` when ready for always-on commuter traffic.
- **`401` after Google Sign-In:** Check that `COOKIE_SECURE=true` on Render, `GOOGLE_CLIENT_ID` matches between Vercel and Render, and `BACKEND_INTERNAL_URL` on Vercel has no trailing `/api` or `/`.
- **CORS or WebSocket errors:** Check that `FRONTEND_ORIGIN` on Render has no trailing slash and `NEXT_PUBLIC_WS_URL` on Vercel starts with `wss://` (and trigger a fresh Vercel build if you edited `NEXT_PUBLIC_WS_URL`).
