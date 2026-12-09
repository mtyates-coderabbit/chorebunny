"""add image_url to rewards

Revision ID: f3a4b5c6d7e8
Revises: e2f3a4b5c6d7
Create Date: 2026-12-09

"""
import sqlalchemy as sa
from alembic import op

revision = "f3a4b5c6d7e8"
down_revision = "e2f3a4b5c6d7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Add a nullable image_url column to rewards, populated when imported from a product link."""
    op.add_column("rewards", sa.Column("image_url", sa.Text(), nullable=True))


def downgrade() -> None:
    """Remove the image_url column from rewards."""
    with op.batch_alter_table("rewards") as batch_op:
        batch_op.drop_column("image_url")
