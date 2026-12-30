"""Application runtime configuration loaded from environment variables."""

from functools import lru_cache
from typing import Any, Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _validate_http_origin(
    value: str,
    *,
    field_name: str,
    allow_path: bool = False,
) -> str:
    """Validate an HTTP(S) base URL and normalize trailing slashes."""
    trimmed = value.strip().rstrip("/")
    parsed = urlsplit(trimmed)
    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.netloc
        or not parsed.hostname
    ):
        raise ValueError(f"{field_name} must be a valid http:// or https:// URL")
    if (
        parsed.username is not None
        or parsed.password is not None
        or "@" in parsed.netloc
    ):
        raise ValueError(f"{field_name} must not contain userinfo credentials")
    if parsed.query or parsed.fragment:
        raise ValueError(f"{field_name} must not contain query or fragment")
    if not allow_path and parsed.path:
        raise ValueError(f"{field_name} must be a canonical origin without a path")
    return trimmed


def resolve_public_origin(
    base_url: str,
    forwarded_proto: str | None = None,
    *,
    public_base_url: str | None = None,
) -> str:
    """Resolve canonical public origin without trailing slash."""
    if public_base_url:
        return public_base_url.rstrip("/")
    base = base_url.rstrip("/")
    proto = (forwarded_proto or "").split(",")[0].strip().lower()
    if proto == "https" and base.startswith("http://"):
        return "https://" + base[len("http://") :]
    return base


class Settings(BaseSettings):
    """Typed runtime settings with fail-closed defaults for production."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Finance Dashboard API"
    app_version: str = "2.3.2"
    app_env: Literal["DEV", "PROD"] = "PROD"

    database_url: str = "sqlite:///./assets.db"
    cors_origins: str = "http://localhost:4200"
    # Optional canonical public origin override for OAuth 2.1 issuer/resource discovery.
    public_base_url: str | None = None
    # Angular frontend base URL for interactive OAuth 2.1 consent redirects.
    # Unset -> "http://localhost:4200" in DEV, or first https:// CORS origin in PROD.
    frontend_base_url: str | None = None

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
    rate_limit_oauth_register_per_min: int = Field(default=10, gt=0)
    rate_limit_oauth_token_per_min: int = Field(default=30, gt=0)
    # Fail-closed default 0 uses direct socket IP; set to 1+ behind trusted proxies.
    trusted_proxy_hops: int = Field(default=0, ge=0, le=5)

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
        "public_base_url",
        "frontend_base_url",
        mode="before",
    )
    @classmethod
    def _empty_string_to_none(cls, value: Any) -> Any:
        if isinstance(value, str):
            stripped = value.strip()
            return stripped if stripped else None
        return value

    @field_validator("public_base_url")
    @classmethod
    def _validate_public_base_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _validate_http_origin(
            value, field_name="PUBLIC_BASE_URL", allow_path=False
        )

    @field_validator("frontend_base_url")
    @classmethod
    def _validate_frontend_base_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return _validate_http_origin(
            value, field_name="FRONTEND_BASE_URL", allow_path=False
        )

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

    def model_post_init(self, __context: Any) -> None:
        loopback_hosts = {"localhost", "127.0.0.1", "::1"}
        for field_name, url_val in (
            ("PUBLIC_BASE_URL", self.public_base_url),
            ("FRONTEND_BASE_URL", self.frontend_base_url),
        ):
            if url_val is None:
                continue
            parsed = urlsplit(url_val)
            if parsed.scheme == "http":
                host = (parsed.hostname or "").lower()
                if not self.is_dev:
                    raise ValueError(
                        f"{field_name} must use https:// when APP_ENV=PROD"
                    )
                if host not in loopback_hosts:
                    raise ValueError(
                        f"{field_name} may use http:// only for loopback hosts in DEV"
                    )

    @property
    def resolved_frontend_base_url(self) -> str | None:
        """Resolve consent frontend origin (fail-closed None in PROD without HTTPS)."""
        if self.frontend_base_url is not None:
            return self.frontend_base_url
        if self.is_dev:
            return "http://localhost:4200"
        for origin in self.cors_origin_list:
            normalized = origin.rstrip("/")
            if normalized.startswith("https://"):
                return normalized
        return None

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
