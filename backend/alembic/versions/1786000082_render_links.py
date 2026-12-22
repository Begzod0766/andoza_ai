"""Opt-in public links scoped to one finished render."""
import sqlalchemy as sa
from alembic import op

revision = "1786000082"
down_revision = "1786000081"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("room_renders", sa.Column("share_token", sa.String(64), nullable=True))
    op.add_column("room_renders", sa.Column("shared_total", sa.BigInteger(), nullable=True))
    op.create_unique_constraint("uq_room_renders_share_token", "room_renders", ["share_token"])


def downgrade() -> None:
    op.drop_constraint("uq_room_renders_share_token", "room_renders", type_="unique")
    op.drop_column("room_renders", "shared_total")
    op.drop_column("room_renders", "share_token")
