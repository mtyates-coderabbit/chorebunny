"""add allowance payouts

Revision ID: e8f9a0b1c2d3
Revises: d7e8f9a0b1c2
Create Date: 2026-12-21

"""
import sqlalchemy as sa
from alembic import op

revision = "e8f9a0b1c2d3"
down_revision = "d7e8f9a0b1c2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create the record of carrots cashed out per child, with the dollar value in cents at the rate used."""
    op.create_table(
        "allowance_payouts",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("child_id", sa.Integer(), sa.ForeignKey("children.id", ondelete="CASCADE"), nullable=False),
        sa.Column("carrots", sa.Integer(), nullable=False),
        sa.Column("cents", sa.Integer(), nullable=False),
        sa.Column("payout_date", sa.Date(), nullable=False),
        sa.Column("note", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_allowance_payouts_child_date", "allowance_payouts", ["child_id", "payout_date"])


def downgrade() -> None:
    """Drop payout history; balances keep the carrots already cashed out."""
    op.drop_index("ix_allowance_payouts_child_date", table_name="allowance_payouts")
    op.drop_table("allowance_payouts")
