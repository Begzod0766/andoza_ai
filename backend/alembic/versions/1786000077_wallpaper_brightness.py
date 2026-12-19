"""wallpapers: the shop's brightness slider

A phone photographs a white paper grey (prod 2026-12-19, «Almaty»); the shop now sets the picture's
brightness itself, 0.6–1.8, applied to the stored picture (spec 2026-12-19-wallpaper-brightness).
Additive: every row is at 1.0, the picture as it is now.

Revision ID: 1786000077
Revises: 1786000076
Create Date: 2026-12-19 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000077"
down_revision: Union[str, None] = "1786000076"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("wallpapers", sa.Column("brightness", sa.Float(), nullable=False, server_default="1.0"))


def downgrade() -> None:
    op.drop_column("wallpapers", "brightness")
