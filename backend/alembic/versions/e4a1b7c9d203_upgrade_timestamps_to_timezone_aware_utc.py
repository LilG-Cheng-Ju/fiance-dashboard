"""upgrade timestamps to timezone-aware UTC

Revision ID: e4a1b7c9d203
Revises: d8f2a41b9e07
Create Date: 2026-12-07 00:35:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e4a1b7c9d203"
down_revision: str | Sequence[str] | None = "d8f2a41b9e07"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TIMESTAMP_COLUMNS: tuple[tuple[str, str, bool], ...] = (
    ("transactions", "transaction_date", True),
    ("users", "created_at", True),
    ("users", "updated_at", True),
    ("users", "last_login_at", True),
    ("friend_codes", "used_at", True),
    ("friend_codes", "created_at", True),
    ("api_tokens", "last_used_at", True),
    ("api_tokens", "expires_at", True),
    ("api_tokens", "revoked_at", True),
    ("api_tokens", "created_at", False),
)


def upgrade() -> None:
    """Convert naive UTC timestamp columns to DateTime(timezone=True)."""
    dialect_name = op.get_bind().dialect.name
    for table_name, column_name, nullable in _TIMESTAMP_COLUMNS:
        kwargs: dict[str, object] = {
            "existing_type": sa.DateTime(timezone=False),
            "type_": sa.DateTime(timezone=True),
            "existing_nullable": nullable,
        }
        if dialect_name == "postgresql":
            kwargs["postgresql_using"] = f"{column_name} AT TIME ZONE 'UTC'"
        with op.batch_alter_table(table_name) as batch_op:
            batch_op.alter_column(column_name, **kwargs)


def downgrade() -> None:
    """Revert DateTime(timezone=True) columns back to naive DateTime."""
    dialect_name = op.get_bind().dialect.name
    for table_name, column_name, nullable in reversed(_TIMESTAMP_COLUMNS):
        kwargs: dict[str, object] = {
            "existing_type": sa.DateTime(timezone=True),
            "type_": sa.DateTime(timezone=False),
            "existing_nullable": nullable,
        }
        if dialect_name == "postgresql":
            kwargs["postgresql_using"] = f"{column_name} AT TIME ZONE 'UTC'"
        with op.batch_alter_table(table_name) as batch_op:
            batch_op.alter_column(column_name, **kwargs)
