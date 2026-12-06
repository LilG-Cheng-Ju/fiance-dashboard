"""Firebase Admin SDK lazy initialization helper."""

import logging
import threading
from pathlib import Path

import firebase_admin
from firebase_admin import credentials

from src.config.settings import Settings, get_settings

logger = logging.getLogger(__name__)
_firebase_init_lock = threading.Lock()


def init_app(settings: Settings | None = None) -> None:
    """Lazily initialize Firebase Admin SDK using explicit path, cert, or ADC."""
    if firebase_admin._apps:
        return

    with _firebase_init_lock:
        if firebase_admin._apps:
            return

        cfg = settings or get_settings()
        base_dir = Path(__file__).resolve().parents[2]
        cred_path = (
            Path(cfg.firebase_credentials_path)
            if cfg.firebase_credentials_path
            else base_dir / "config" / "firebase-service-account.json"
        )

        if cred_path.exists():
            cred = credentials.Certificate(str(cred_path))
            firebase_admin.initialize_app(cred)
            logger.info("Firebase Admin initialized with %s", cred_path.name)
        else:
            logger.info("Firebase credential file not found; attempting ADC")
            firebase_admin.initialize_app()
