from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.config import settings
from app.database import AsyncSessionLocal, Base, engine
from app.routers import auth, chat, hubs, rides
from seed import seed_hubs


async def _ensure_schema_migrations(conn) -> None:
    """Idempotently add columns introduced after initial create_all."""
    dialect = conn.dialect.name
    if dialect == "sqlite":
        res = await conn.execute(text("PRAGMA table_info(ride_participants)"))
        cols = {row[1] for row in res.fetchall()}
        if "phone_shared" not in cols:
            await conn.execute(
                text(
                    "ALTER TABLE ride_participants "
                    "ADD COLUMN phone_shared BOOLEAN NOT NULL DEFAULT 0"
                )
            )
    else:
        await conn.execute(
            text(
                "ALTER TABLE ride_participants "
                "ADD COLUMN IF NOT EXISTS phone_shared BOOLEAN NOT NULL DEFAULT FALSE"
            )
        )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.validate_security()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await _ensure_schema_migrations(conn)
    async with AsyncSessionLocal() as session:
        await seed_hubs(session)
    yield


app = FastAPI(
    title="Kozhikode QuickShare Taxi API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Cache-Control", "no-store")
    return response


app.include_router(auth.router)
app.include_router(hubs.router)
app.include_router(rides.router)
app.include_router(chat.router)


@app.get("/api/health")
async def health():
    return {"status": "ok", "dev_login": settings.DEV_LOGIN}
