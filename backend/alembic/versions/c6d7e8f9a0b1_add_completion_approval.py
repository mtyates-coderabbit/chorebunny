"""add parent approval flag to tasks and status to completions

Revision ID: c6d7e8f9a0b1
Revises: b5c6d7e8f9a0
Create Date: 2026-12-21

"""
import sqlalchemy as sa
from alembic import op

revision = "c6d7e8f9a0b1"
down_revision = "b5c6d7e8f9a0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Add an off-by-default approval flag to tasks and a status to completions; existing completions are approved."""
    op.add_column("tasks", sa.Column("requires_approval", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("task_completions", sa.Column("status", sa.String(), nullable=False, server_default="approved"))


def downgrade() -> None:
    """Discard still-pending completions (never credited) and drop both columns in place without recreating either table."""
    # Older code would treat a pending row as done; dropping columns in place avoids a batch
    # recreate, which would DROP TABLE tasks with foreign keys enforced and cascade into assignments.
    op.execute("DELETE FROM task_completions WHERE status = 'pending'")
    op.execute("ALTER TABLE task_completions DROP COLUMN status")
    op.execute("ALTER TABLE tasks DROP COLUMN requires_approval")
