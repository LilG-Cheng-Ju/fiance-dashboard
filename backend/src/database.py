"""SQLAlchemy engine, session factory, UTC DateTime type, and declarative base."""

from collections.abc import Generator
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Dialect, Engine, MetaData, create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.types import TypeDecorator

from src.config.settings import get_settings
from src.core.time import ensure_utc

NAMING_CONVENTION: dict[str, str] = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class UTCDateTime(TypeDecorator[datetime]):
    """Store UTC DateTime(timezone=True) and always read back UTC-aware datetimes."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(
        self,
        value: datetime | None,
        dialect: Dialect,
    ) -> datetime | None:
        if value is None:
            return None
        return ensure_utc(value)

    def process_result_value(
        self,
        value: datetime | None,
        dialect: Dialect,
    ) -> datetime | None:
        if value is None:
            return None
        return ensure_utc(value)


class Base(DeclarativeBase):
    """Base ORM class shared by all Finance Dashboard models."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


def configure_sqlite_foreign_keys(target_engine: Engine) -> None:
    """Enforce SQLite foreign-key constraints so dev/tests match PostgreSQL."""

    @event.listens_for(target_engine, "connect")
    def _enable_sqlite_fk(dbapi_connection: Any, _: Any) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


def postgres_connect_args(database_url: str) -> dict[str, Any]:
    """Return pooler-safe driver connect_args for PostgreSQL connections."""
    # SQLAlchemy 2.1 defaults postgresql:// to psycopg v3; disable prepared statements.
    if make_url(database_url).get_dialect().driver == "psycopg":
        return {"prepare_threshold": None}
    return {}


def create_engine_from_url(database_url: str) -> Engine:
    """Create a SQLAlchemy engine configured for SQLite or PostgreSQL."""
    if database_url.startswith("sqlite"):
        db_engine = create_engine(
            database_url,
            connect_args={"check_same_thread": False},
        )
        configure_sqlite_foreign_keys(db_engine)
        return db_engine

    return create_engine(
        database_url,
        pool_size=5,
        max_overflow=10,
        pool_timeout=15,
        pool_pre_ping=True,
        pool_recycle=1800,
        connect_args=postgres_connect_args(database_url),
    )


SQLALCHEMY_DATABASE_URL: str = get_settings().database_url
engine: Engine = create_engine_from_url(SQLALCHEMY_DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db() -> Generator[Session, None, None]:
    """Yield a database session scoped to a single request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
