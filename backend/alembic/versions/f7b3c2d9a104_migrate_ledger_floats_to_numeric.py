"""migrate ledger floats to numeric

Revision ID: f7b3c2d9a104
Revises: e4a1b7c9d203
Create Date: 2026-12-08 00:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f7b3c2d9a104"
down_revision: str | Sequence[str] | None = "e4a1b7c9d203"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLE_NUMERIC_COLUMNS: tuple[
    tuple[str, tuple[tuple[str, int, int, bool], ...]], ...
] = (
    (
        "assets",
        (
            ("quantity", 20, 8, True),
            ("average_cost", 20, 8, True),
            ("book_value", 18, 4, True),
        ),
    ),
    (
        "transactions",
        (
            ("amount", 18, 4, False),
            ("quantity_change", 20, 8, True),
            ("price_at_transaction", 20, 8, True),
            ("exchange_rate", 20, 8, False),
            ("source_amount", 18, 4, True),
            ("balance_after", 18, 4, True),
            ("realized_pnl", 18, 4, True),
        ),
    ),
    (
        "asset_snapshots",
        (
            ("total_net_worth", 18, 4, False),
        ),
    ),
)


def upgrade() -> None:
    """Convert ledger Float columns to fixed-precision Numeric columns."""
    dialect_name = op.get_bind().dialect.name
    for table_name, columns in _TABLE_NUMERIC_COLUMNS:
        with op.batch_alter_table(table_name) as batch_op:
            for column_name, precision, scale, nullable in columns:
                kwargs: dict[str, object] = {
                    "existing_type": sa.Float(),
                    "type_": sa.Numeric(precision=precision, scale=scale),
                    "existing_nullable": nullable,
                }
                if dialect_name == "postgresql":
                    kwargs["postgresql_using"] = (
                        f"{column_name}::numeric({precision},{scale})"
                    )
                batch_op.alter_column(column_name, **kwargs)


def downgrade() -> None:
    """Revert fixed-precision Numeric ledger columns back to Float."""
    dialect_name = op.get_bind().dialect.name
    for table_name, columns in reversed(_TABLE_NUMERIC_COLUMNS):
        with op.batch_alter_table(table_name) as batch_op:
            for column_name, precision, scale, nullable in reversed(columns):
                kwargs: dict[str, object] = {
                    "existing_type": sa.Numeric(precision=precision, scale=scale),
                    "type_": sa.Float(),
                    "existing_nullable": nullable,
                }
                if dialect_name == "postgresql":
                    kwargs["postgresql_using"] = f"{column_name}::double precision"
                batch_op.alter_column(column_name, **kwargs)
