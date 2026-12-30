"""Remember room creation order independently of edits to the floor plan."""
import sqlalchemy as sa
from alembic import op

revision = "1786000088"
down_revision = "1786000087"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Old rooms only have updated_at. Capture their earliest surviving activity
    # once, so saving or opening a room later cannot reorder the project.
    op.add_column("rooms", sa.Column("first_seen_at", sa.DateTime(timezone=True)))
    op.execute("""
        WITH history AS (
            SELECT room_id, min(seen_at) AS earliest FROM (
                SELECT room_id, updated_at AS seen_at FROM room_states
                UNION ALL SELECT room_id, created_at FROM estimates
                UNION ALL SELECT room_id, created_at FROM room_renders
                UNION ALL SELECT room_id, created_at FROM room_scan_usage
                UNION ALL SELECT room_id, created_at FROM room_finishes
                UNION ALL SELECT room_id, created_at FROM room_furniture_placements
                UNION ALL SELECT room_id, created_at FROM ai_concept_sets
            ) AS activity GROUP BY room_id
        )
        UPDATE rooms AS r SET first_seen_at = LEAST(r.updated_at, history.earliest)
        FROM rooms AS existing LEFT JOIN history ON history.room_id = existing.id
        WHERE existing.id = r.id
    """)
    op.alter_column("rooms", "first_seen_at", nullable=False, server_default=sa.text("clock_timestamp()"))


def downgrade() -> None:
    op.drop_column("rooms", "first_seen_at")
