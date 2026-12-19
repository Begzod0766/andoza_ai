"""wallpapers: the server's brightness suggestion

The shop rarely knows the right brightness (prod 2026-12-20: «home» set to 0.85 turned white marble
grey), so the server suggests one per picture (spec 2026-12-20-wallpaper-auto-brightness).
Additive: existing rows get no suggestion (NULL) and keep the value the shop chose (not auto). No
backfill.

Revision ID: 1786000078
Revises: 1786000077
Create Date: 2026-12-20 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000078"
down_revision: Union[str, None] = "1786000077"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("wallpapers", sa.Column("brightness_auto", sa.Float(), nullable=True))
    op.add_column(
        "wallpapers",
        sa.Column("brightness_is_auto", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column("wallpapers", "brightness_is_auto")
    op.drop_column("wallpapers", "brightness_auto")
