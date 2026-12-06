"""add user is_active and fk indexes

Revision ID: d8f2a41b9e07
Revises: c3f8a91d2e04
Create Date: 2026-12-06 15:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d8f2a41b9e07"
down_revision: str | Sequence[str] | None = "c3f8a91d2e04"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add User.is_active suspension flag and missing FK indexes."""
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(
            sa.Column(
                "is_active",
                sa.Boolean(),
                nullable=False,
                server_default=sa.true(),
            )
        )

    op.create_index(
        op.f("ix_transactions_asset_id"),
        "transactions",
        ["asset_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_friend_codes_used_by_uid"),
        "friend_codes",
        ["used_by_uid"],
        unique=False,
    )


def downgrade() -> None:
    """Remove FK indexes and User.is_active column."""
    op.drop_index(op.f("ix_friend_codes_used_by_uid"), table_name="friend_codes")
    op.drop_index(op.f("ix_transactions_asset_id"), table_name="transactions")
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("is_active")
