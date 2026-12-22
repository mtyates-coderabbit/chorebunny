"""add carrot adjustments ledger

Revision ID: d7e8f9a0b1c2
Revises: c6d7e8f9a0b1
Create Date: 2026-12-21

"""
import sqlalchemy as sa
from alembic import op

revision = "d7e8f9a0b1c2"
down_revision = "c6d7e8f9a0b1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the ledger of parent carrot adjustments (signed amount with a reason) per child."""
    op.create_table(
        "carrot_adjustments",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("child_id", sa.Integer(), sa.ForeignKey("children.id", ondelete="CASCADE"), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_carrot_adjustments_child_created", "carrot_adjustments", ["child_id", "created_at"])


def downgrade() -> None:
    """Drop the adjustments ledger; balances keep the adjustments already applied."""
    op.drop_index("ix_carrot_adjustments_child_created", table_name="carrot_adjustments")
    op.drop_table("carrot_adjustments")
