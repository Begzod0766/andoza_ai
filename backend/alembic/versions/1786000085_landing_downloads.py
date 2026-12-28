"""Daily store totals for the andoza_landing campaign."""
import sqlalchemy as sa
from alembic import op

revision = "1786000085"
down_revision = "1786000084"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "landing_downloads",
        sa.Column("date", sa.Date(), primary_key=True),
        sa.Column("platform", sa.String(7), primary_key=True),
        sa.Column("downloads", sa.Integer(), nullable=False),
        sa.CheckConstraint("platform IN ('ios', 'android')", name="ck_landing_downloads_platform"),
        sa.CheckConstraint("downloads BETWEEN 0 AND 10000000", name="ck_landing_downloads_count"),
    )


def downgrade() -> None:
    op.drop_table("landing_downloads")
