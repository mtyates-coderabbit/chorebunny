"""add weekday schedule mask to tasks

Revision ID: a4b5c6d7e8f9
Revises: f3a4b5c6d7e8
Create Date: 2026-12-21

"""
import sqlalchemy as sa
from alembic import op

revision = "a4b5c6d7e8f9"
down_revision = "f3a4b5c6d7e8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Add a weekday bitmask (bit 0 = Monday) to tasks; existing tasks are scheduled every day."""
    op.add_column("tasks", sa.Column("schedule_mask", sa.Integer(), nullable=False, server_default="127"))


def downgrade() -> None:
    """Drop the schedule mask in place so the tasks table is never recreated."""
    # A batch recreate would DROP TABLE tasks with foreign keys enforced, cascading into assignments.
    op.execute("ALTER TABLE tasks DROP COLUMN schedule_mask")
