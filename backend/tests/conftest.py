"""Shared pytest fixtures for offline backend characterization and API tests."""

import os
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

# Force isolated in-memory SQLite and fail-closed PROD auth defaults before
# importing database/main modules so tests never depend on local disk or .env.
os.environ["DATABASE_URL"] = "sqlite://"
os.environ["APP_ENV"] = "PROD"
os.environ.pop("DEV_USER_ID", None)

from src.config import firebase  # noqa: E402
from src.config.settings import Settings  # noqa: E402
from src.core.rate_limit import reset_rate_limiters  # noqa: E402
from src.database import Base, configure_sqlite_foreign_keys, get_db  # noqa: E402
from src.services.market import reset_market_circuit_breakers  # noqa: E402


# Ensure Firebase Admin does not attempt credential discovery during test import.
def _noop_init_app(settings: Settings | None = None) -> None:
    return None


firebase.init_app = _noop_init_app

from main import app  # noqa: E402


@pytest.fixture(autouse=True)
def _reset_process_state() -> Generator[None, None, None]:
    """Reset rate limiters and circuit breakers before and after every test."""
    reset_rate_limiters()
    reset_market_circuit_breakers()
    yield
    reset_rate_limiters()
    reset_market_circuit_breakers()


@pytest.fixture
def db_session() -> Generator[Session, None, None]:
    """Yield an isolated in-memory SQLite session per test function."""
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    configure_sqlite_foreign_keys(engine)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


@pytest.fixture
def client(db_session: Session) -> Generator[TestClient, None, None]:
    """Return a FastAPI TestClient wired to the isolated per-test SQLite session."""

    def _override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.pop(get_db, None)
