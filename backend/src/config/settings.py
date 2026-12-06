"""Application runtime configuration loaded from environment variables."""

from functools import lru_cache
from typing import Any, Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed runtime settings with fail-closed defaults for production."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Finance Dashboard API"
    app_version: str = "2.1.1"
    app_env: Literal["DEV", "PROD"] = "PROD"

    database_url: str = "sqlite:///./assets.db"
    cors_origins: str = "http://localhost:4200"

    # Strictly honored only when app_env == "DEV".
    dev_user_id: str | None = None
    firebase_credentials_path: str | None = None
    cron_secret: SecretStr | None = None
    owner_emails: str = ""
    admin_emails: str = ""
    # Publishable logo.dev key (pk_...) embedded in <img> URLs; not a private secret.
    logo_dev_token: SecretStr | None = None

    # When None, rate limiting defaults to enabled in PROD and disabled in DEV.
    rate_limit_enabled: bool | None = None
    rate_limit_market_per_min: int = Field(default=120, gt=0)
    rate_limit_auth_actions_per_min: int = Field(default=20, gt=0)

    @field_validator("app_env", mode="before")
    @classmethod
    def _blank_app_env_defaults_to_prod(cls, value: Any) -> Any:
        if isinstance(value, str):
            stripped = value.strip()
            return stripped.upper() if stripped else "PROD"
        return value

    @field_validator(
        "dev_user_id",
        "firebase_credentials_path",
        "cron_secret",
        "logo_dev_token",
        "rate_limit_enabled",
        mode="before",
    )
    @classmethod
    def _empty_string_to_none(cls, value: Any) -> Any:
        if isinstance(value, str):
            stripped = value.strip()
            return stripped if stripped else None
        return value

    @field_validator("database_url", mode="before")
    @classmethod
    def _normalize_database_url(cls, value: Any) -> Any:
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return "sqlite:///./assets.db"
            # Normalize postgres:// and bare postgresql:// to psycopg v3 driver.
            if stripped.startswith("postgres://"):
                return "postgresql+psycopg://" + stripped[len("postgres://") :]
            if stripped.startswith("postgresql://"):
                return "postgresql+psycopg://" + stripped[len("postgresql://") :]
            return stripped
        return value

    @field_validator("cors_origins")
    @classmethod
    def _reject_wildcard_cors_origin(cls, value: str) -> str:
        origins = [origin.strip() for origin in value.split(",") if origin.strip()]
        if "*" in origins:
            raise ValueError(
                "Wildcard '*' is not allowed in cors_origins with credentials"
            )
        return value

    @property
    def is_dev(self) -> bool:
        return self.app_env == "DEV"

    @property
    def is_rate_limit_enabled(self) -> bool:
        return (
            self.rate_limit_enabled
            if self.rate_limit_enabled is not None
            else (not self.is_dev)
        )

    @property
    def owner_email_set(self) -> frozenset[str]:
        return frozenset(
            email.strip().lower()
            for email in self.owner_emails.split(",")
            if email.strip()
        )

    @property
    def admin_email_set(self) -> frozenset[str]:
        return frozenset(
            email.strip().lower()
            for email in self.admin_emails.split(",")
            if email.strip()
        )

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [
            origin.strip()
            for origin in self.cors_origins.split(",")
            if origin.strip()
        ]
        if "*" in origins:
            raise ValueError(
                "Wildcard '*' is not allowed in cors_origins with credentials"
            )
        return origins


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()
