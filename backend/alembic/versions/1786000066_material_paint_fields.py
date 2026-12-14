"""materials: a shop's own paint (coverage, brand, satin finish)

A shop can now add wall paint from the app (2026-12-14, seller catalogue step 1). It is sold by
the can (unit dona, pack_qty + pack_unit litr|kg, existing columns). New: `coverage_m2`, the m²
one litre/kg covers in one coat (optional), `brand` (optional), and the finish 'satin'
(yarim-mat) beside glossy/matte. Additive; downgrade drops them.

Revision ID: 1786000066
Revises: 1786000065
Create Date: 2026-12-14 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000066"
down_revision: Union[str, None] = "1786000065"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("materials", sa.Column("coverage_m2", sa.Numeric(5, 2), nullable=True))
    op.add_column("materials", sa.Column("brand", sa.String(length=80), nullable=True))
    op.drop_constraint("ck_materials_finish", "materials", type_="check")
    op.create_check_constraint(
        "ck_materials_finish", "materials", "finish IS NULL OR finish IN ('glossy', 'matte', 'satin')"
    )


def downgrade() -> None:
    op.execute("UPDATE materials SET finish = 'matte' WHERE finish = 'satin'")
    op.drop_constraint("ck_materials_finish", "materials", type_="check")
    op.create_check_constraint("ck_materials_finish", "materials", "finish IS NULL OR finish IN ('glossy', 'matte')")
    op.drop_column("materials", "brand")
    op.drop_column("materials", "coverage_m2")
