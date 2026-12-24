"""Separate an indicative furniture price from a confirmed shop offer."""
import sqlalchemy as sa
from alembic import op

revision = "1786000084"
down_revision = "1786000083"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("furniture", sa.Column("price_estimated", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("furniture", "price_estimated")
