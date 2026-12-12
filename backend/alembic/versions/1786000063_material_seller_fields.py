"""materials: review state and tile/board fields, so shops can add tile and parquet

A shop can now add tile (plitka) and parquet/laminate from the app (2026-12-12). Its rows
wait for an admin: `status` (existing rows become 'approved' through the server default,
so nothing changes for them), `moderation_note`, `uploaded_by` (null for admin and seed
rows). Tile only: `finish` glossy|matte, `tile_w_mm`/`tile_h_mm`, `surface` pol|devor|both.
Boards only: `thickness_mm`. Additive; downgrade drops them.

Revision ID: 1786000063
Revises: 1786000062
Create Date: 2026-12-12 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "1786000063"
down_revision: Union[str, None] = "1786000062"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("materials", sa.Column("status", sa.String(length=16), nullable=False, server_default="approved"))
    op.add_column("materials", sa.Column("moderation_note", sa.Text(), nullable=True))
    op.add_column("materials", sa.Column("finish", sa.String(length=8), nullable=True))
    op.add_column("materials", sa.Column("tile_w_mm", sa.Integer(), nullable=True))
    op.add_column("materials", sa.Column("tile_h_mm", sa.Integer(), nullable=True))
    op.add_column("materials", sa.Column("surface", sa.String(length=8), nullable=True))
    op.add_column("materials", sa.Column("thickness_mm", sa.Numeric(4, 1), nullable=True))
    op.add_column(
        "materials",
        sa.Column("uploaded_by", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("users.id", ondelete="SET NULL", name="fk_materials_uploaded_by"), nullable=True),
    )
    op.create_index("ix_materials_status", "materials", ["status"])
    op.create_index("ix_materials_uploaded_by", "materials", ["uploaded_by"])
    op.create_check_constraint("ck_materials_status", "materials", "status IN ('pending', 'approved', 'rejected')")
    op.create_check_constraint("ck_materials_finish", "materials", "finish IS NULL OR finish IN ('glossy', 'matte')")
    op.create_check_constraint("ck_materials_surface", "materials", "surface IS NULL OR surface IN ('pol', 'devor', 'both')")
    op.create_check_constraint("ck_materials_tile_size_pair", "materials", "(tile_w_mm IS NULL) = (tile_h_mm IS NULL)")


def downgrade() -> None:
    for name in ("ck_materials_tile_size_pair", "ck_materials_surface", "ck_materials_finish", "ck_materials_status"):
        op.drop_constraint(name, "materials", type_="check")
    op.drop_index("ix_materials_uploaded_by", table_name="materials")
    op.drop_index("ix_materials_status", table_name="materials")
    op.drop_constraint("fk_materials_uploaded_by", "materials", type_="foreignkey")
    for col in ("uploaded_by", "thickness_mm", "surface", "tile_h_mm", "tile_w_mm", "finish", "moderation_note", "status"):
        op.drop_column("materials", col)
