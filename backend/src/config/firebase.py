"""Firebase Admin SDK initialization helper."""

import logging
from pathlib import Path

import firebase_admin
from firebase_admin import credentials

logger = logging.getLogger(__name__)


def init_app() -> None:
    """Initialize the Firebase Admin SDK once using local cert or ADC."""
    if firebase_admin._apps:
        return

    base_dir = Path(__file__).resolve().parents[2]
    cred_path = base_dir / "config" / "firebase-service-account.json"

    if cred_path.exists():
        cred = credentials.Certificate(cred_path)
        firebase_admin.initialize_app(cred)
        logger.info("Firebase Admin initialized with %s", cred_path.name)
    else:
        logger.info("Firebase credential file not found; attempting ADC")
        firebase_admin.initialize_app()