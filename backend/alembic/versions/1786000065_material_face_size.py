"""materials: face_w_mm / face_h_mm, the floor area a board's face photo shows

A catalogue board's face is a photo of several planks laid together, cut from its product
picture (scripts/catalog_3d_faces.py, 2026-12-13). The Studio lays that patch at its real
size, so the row says how wide and how tall, in mm, the photo is on the floor. Both set or
both unset. Additive; downgrade drops them.

Revision ID: 1786000065
Revises: 1786000064
Create Date: 2026-12-13 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000065"
down_revision: Union[str, None] = "1786000064"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("materials", sa.Column("face_w_mm", sa.Integer(), nullable=True, comment="Floor width the face photo shows, mm"))
    op.add_column("materials", sa.Column("face_h_mm", sa.Integer(), nullable=True, comment="Floor height the face photo shows, mm"))
    op.create_check_constraint("ck_materials_face_size_pair", "materials", "(face_w_mm IS NULL) = (face_h_mm IS NULL)")


def downgrade() -> None:
    op.drop_constraint("ck_materials_face_size_pair", "materials", type_="check")
    op.drop_column("materials", "face_h_mm")
    op.drop_column("materials", "face_w_mm")
