from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import AsyncSessionLocal, Base, engine
from app.routers import auth, chat, hubs, rides
from seed import seed_hubs


@asynccontextmanager
async def lifespan(_app: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with AsyncSessionLocal() as session:
        await seed_hubs(session)
    yield


app = FastAPI(
    title="Kozhikode QuickShare Taxi API",
    version="1.0.0",
    lifespan=lifespan,
)

allow_origins = [
    origin
    for origin in (settings.FRONTEND_ORIGIN.rstrip("/"), "http://127.0.0.1:3000")
    if origin
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(hubs.router)
app.include_router(rides.router)
app.include_router(chat.router)


@app.get("/api/health")
async def health():
    return {"status": "ok", "dev_login": settings.DEV_LOGIN}

