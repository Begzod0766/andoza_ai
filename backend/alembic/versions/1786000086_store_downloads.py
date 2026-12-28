"""Separate store-wide metrics and import state from the campaign reports."""
import sqlalchemy as sa
from alembic import op

revision = "1786000086"
down_revision = "1786000085"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("landing_downloads", sa.Column("imported", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_table(
        "store_downloads",
        sa.Column("date", sa.Date(), primary_key=True),
        sa.Column("platform", sa.String(7), primary_key=True),
        sa.Column("downloads", sa.Integer(), nullable=False),
        sa.Column("from_console", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.CheckConstraint("platform IN ('ios', 'android')", name="ck_store_downloads_platform"),
        sa.CheckConstraint("downloads BETWEEN 0 AND 10000000", name="ck_store_downloads_count"),
    )
    op.create_table(
        "store_sync",
        sa.Column("platform", sa.String(7), primary_key=True),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("reason", sa.String(24)),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("synced_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("platform IN ('ios', 'android')", name="ck_store_sync_platform"),
        sa.CheckConstraint("status IN ('unconfigured', 'pending', 'ok', 'error', 'partial')", name="ck_store_sync_status"),
        sa.CheckConstraint(
            "reason IN ('access', 'pending', 'missing_credentials', 'unavailable', 'invalid_report')",
            name="ck_store_sync_reason",
        ),
    )


def downgrade() -> None:
    op.drop_table("store_sync")
    op.drop_table("store_downloads")
    op.drop_column("landing_downloads", "imported")
