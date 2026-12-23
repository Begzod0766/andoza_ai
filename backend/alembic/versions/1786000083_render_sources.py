"""Private Studio captures shared by all variants of a render."""
import sqlalchemy as sa
from alembic import op

revision = "1786000083"
down_revision = "1786000082"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "render_sources",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("user_id", sa.UUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("image", sa.LargeBinary(), nullable=False),
        sa.Column("content_type", sa.String(32), nullable=False),
        sa.Column("room_snapshot", sa.JSON(), nullable=True),
    )
    op.add_column("room_renders", sa.Column(
        "source_id", sa.UUID(), sa.ForeignKey("render_sources.id", ondelete="SET NULL"), nullable=True,
    ))
    op.create_index("ix_room_renders_source_id", "room_renders", ["source_id"])


def downgrade() -> None:
    op.drop_column("room_renders", "source_id")
    op.drop_table("render_sources")
