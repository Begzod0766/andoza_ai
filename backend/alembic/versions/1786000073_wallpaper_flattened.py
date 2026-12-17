"""wallpapers: the «Fotoni tekislash» switch and the picture's revision

A seller's photo of a wallpaper can be evened out (its own light divided out) per wallpaper, by an
admin or the shop (prod 2026-12-17: «Asl oboy» quilted on the wall). The picture is rewritten in
place, so `image_rev` goes into the public URL as ?v= (/media is served immutable). Additive, both
columns default to the state every row is in now.

Revision ID: 1786000073
Revises: 1786000072
Create Date: 2026-12-17 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000073"
down_revision: Union[str, None] = "1786000072"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("wallpapers", sa.Column("flattened", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("wallpapers", sa.Column("image_rev", sa.Integer(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("wallpapers", "image_rev")
    op.drop_column("wallpapers", "flattened")
