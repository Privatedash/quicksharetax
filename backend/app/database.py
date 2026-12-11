from __future__ import annotations

from typing import Any, AsyncGenerator
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import settings


def _normalize_database_url(raw_url: str) -> tuple[str, dict[str, Any]]:
    """Normalize PostgreSQL/SQLite URLs and translate libpq query flags for asyncpg."""
    url = raw_url.strip()
    connect_args: dict[str, Any] = {}

    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
        return url, connect_args

    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://"):]

    parsed = urlparse(url)
    if parsed.query:
        query_items = parse_qsl(parsed.query, keep_blank_values=True)
        filtered: list[tuple[str, str]] = []
        for key, value in query_items:
            lower = key.lower()
            if lower == "sslmode":
                if value in ("disable", "allow", "prefer", "require"):
                    connect_args["ssl"] = value
                elif value in ("verify-ca", "verify-full"):
                    connect_args["ssl"] = True
            elif lower in ("channel_binding", "pgbouncer"):
                # asyncpg does not accept libpq/pgbouncer query args
                if lower == "pgbouncer" and value.lower() == "true":
                    connect_args["statement_cache_size"] = 0
                continue
            else:
                filtered.append((key, value))
        url = urlunparse(parsed._replace(query=urlencode(filtered)))

    if parsed.port == 6543 and "statement_cache_size" not in connect_args:
        connect_args["statement_cache_size"] = 0

    return url, connect_args


def _make_engine():
    url, connect_args = _normalize_database_url(settings.DATABASE_URL)
    is_sqlite = url.startswith("sqlite")
    engine = create_async_engine(
        url,
        echo=False,
        future=True,
        pool_pre_ping=not is_sqlite,
        connect_args=connect_args,
    )
    if is_sqlite:
        @event.listens_for(engine.sync_engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()
    return engine


engine = _make_engine()
AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session

