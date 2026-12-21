"""Face the MODEST wardrobe doors into the room.

The original mesh's handle projects toward +X. Turning 270 degrees around
+Y maps that to Studio's +Z front. The 180-degree correction preserves
both footprint axes and all user placement angles.
"""
from alembic import op

revision = "1786000081"
down_revision = "1786000080"
branch_labels = None
depends_on = None


def _turn(previous: int, corrected: int) -> None:
    op.execute(f"""
        UPDATE furniture SET model_yaw = {corrected}
        WHERE id = '6f68b735-1536-45c7-bfd9-28c27b17a8ec'
          AND glb_key = 'furniture/982fef73-bd55-45f7-b0ae-04e92b2e623c.glb'
          AND model_yaw = {previous}
    """)


def upgrade() -> None:
    _turn(90, 270)


def downgrade() -> None:
    _turn(270, 90)
