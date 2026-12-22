"""add bonus chores and their completions

Revision ID: b5c6d7e8f9a0
Revises: a4b5c6d7e8f9
Create Date: 2026-12-21

"""
import sqlalchemy as sa
from alembic import op

revision = "b5c6d7e8f9a0"
down_revision = "a4b5c6d7e8f9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create one-off bonus chores (child_id NULL means every child) and per-child completions with the awarded carrots."""
    op.create_table(
        "bonus_chores",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("carrot_value", sa.Integer(), nullable=False),
        sa.Column("chore_date", sa.Date(), nullable=False),
        sa.Column("child_id", sa.Integer(), sa.ForeignKey("children.id", ondelete="CASCADE"), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_bonus_chores_chore_date", "bonus_chores", ["chore_date"])
    op.create_table(
        "bonus_chore_completions",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("bonus_chore_id", sa.Integer(), sa.ForeignKey("bonus_chores.id", ondelete="CASCADE"), nullable=False),
        sa.Column("child_id", sa.Integer(), sa.ForeignKey("children.id", ondelete="CASCADE"), nullable=False),
        sa.Column("awarded_carrots", sa.Integer(), nullable=False),
        sa.Column("completed_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("bonus_chore_id", "child_id"),
    )


def downgrade() -> None:
    """Drop bonus chores and their completions; carrots already credited stay in child balances."""
    op.drop_table("bonus_chore_completions")
    op.drop_index("ix_bonus_chores_chore_date", table_name="bonus_chores")
    op.drop_table("bonus_chores")
