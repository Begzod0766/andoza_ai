"""materials: a shop's own doors and windows (size, kind, opening scheme, frame, glazing)

A shop can now add doors and windows from the app (2026-12-14, seller catalogue step 2). Both
are sold by the piece (unit dona) and carry their size in mm (`width_mm`, `height_mm`, both or
neither), which the Studio matches against an opening. A door: `door_kind` (hinged |
double_hinged | sliding | double_sliding) and `door_use` (ichki | kirish). A window:
`window_opening` (fixed | casement | tilt_turn | sliding), `frame_material` (pvc | aluminum |
wood) and `glazing` (1–3 panes). Additive; downgrade drops them.

Revision ID: 1786000067
Revises: 1786000066
Create Date: 2026-12-14 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000067"
down_revision: Union[str, None] = "1786000066"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_CHECKS = (
    ("ck_materials_piece_size_pair", "(width_mm IS NULL) = (height_mm IS NULL)"),
    ("ck_materials_door_kind",
     "door_kind IS NULL OR door_kind IN ('hinged', 'double_hinged', 'sliding', 'double_sliding')"),
    ("ck_materials_door_use", "door_use IS NULL OR door_use IN ('ichki', 'kirish')"),
    ("ck_materials_window_opening",
     "window_opening IS NULL OR window_opening IN ('fixed', 'casement', 'tilt_turn', 'sliding')"),
    ("ck_materials_frame_material", "frame_material IS NULL OR frame_material IN ('pvc', 'aluminum', 'wood')"),
    ("ck_materials_glazing", "glazing IS NULL OR glazing BETWEEN 1 AND 3"),
)


def upgrade() -> None:
    op.add_column("materials", sa.Column("width_mm", sa.Integer(), nullable=True))
    op.add_column("materials", sa.Column("height_mm", sa.Integer(), nullable=True))
    op.add_column("materials", sa.Column("door_kind", sa.String(length=16), nullable=True))
    op.add_column("materials", sa.Column("door_use", sa.String(length=8), nullable=True))
    op.add_column("materials", sa.Column("window_opening", sa.String(length=12), nullable=True))
    op.add_column("materials", sa.Column("frame_material", sa.String(length=10), nullable=True))
    op.add_column("materials", sa.Column("glazing", sa.Integer(), nullable=True))
    for name, condition in _CHECKS:
        op.create_check_constraint(name, "materials", condition)


def downgrade() -> None:
    for name, _ in _CHECKS:
        op.drop_constraint(name, "materials", type_="check")
    for column in ("glazing", "frame_material", "window_opening", "door_use", "door_kind", "height_mm", "width_mm"):
        op.drop_column("materials", column)
