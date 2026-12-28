"""Fit the seller API's 2,000 cm limit. Keep automatic scaling for legacy GLBs."""
import sqlalchemy as sa
from alembic import op

revision = "1786000087"
down_revision = "1786000086"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for axis in ("footprint_w", "footprint_d"):
        op.alter_column("furniture", axis, type_=sa.Numeric(6, 2), existing_type=sa.Numeric(5, 2))
    op.add_column("furniture", sa.Column("exact_size", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    # An out-of-range model must abort the downgrade instead of losing its dimensions.
    for axis in ("footprint_w", "footprint_d"):
        op.alter_column("furniture", axis, type_=sa.Numeric(5, 2), existing_type=sa.Numeric(6, 2))
    op.drop_column("furniture", "exact_size")
