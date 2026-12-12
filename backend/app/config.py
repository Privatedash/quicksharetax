from __future__ import annotations

from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_INSECURE_JWT_SECRET = "dev-kozhikode-quickshare-secret-change-me"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    DATABASE_URL: str = "sqlite+aiosqlite:///./quickshare.db"
    JWT_SECRET: str = DEFAULT_INSECURE_JWT_SECRET
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 60 * 24 * 7  # 7 days
    WS_TOKEN_EXPIRE_MINUTES: int = 5
    GOOGLE_CLIENT_ID: str = ""
    DEV_LOGIN: bool = False
    FRONTEND_ORIGIN: str = "http://localhost:3000"
    COOKIE_SECURE: bool = False
    COOKIE_NAME: str = "qst_session"

    def allowed_origins(self) -> list[str]:
        origins: list[str] = []
        for candidate in (
            self.FRONTEND_ORIGIN.rstrip("/"),
            "http://localhost:3000",
            "http://127.0.0.1:3000",
        ):
            if candidate and candidate not in origins:
                origins.append(candidate)
        return origins

    def validate_security(self) -> None:
        if not self.DEV_LOGIN and (
            not self.JWT_SECRET or self.JWT_SECRET == DEFAULT_INSECURE_JWT_SECRET
        ):
            raise RuntimeError(
                "Insecure JWT_SECRET configured while DEV_LOGIN=false. "
                "Set a strong random JWT_SECRET environment variable."
            )


settings = Settings()
