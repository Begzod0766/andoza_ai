"""materials: a shop's own ceiling materials (five new categories)

A shop can now add its ceiling materials from the app (2026-12-14, seller catalogue step 3):
stretch film (`natyajnoy`), gypsum board (`gipsokarton`), frame profile (`profil`), LED strip
(`led_lenta`) and cornice (`galtel`). Each is its own `material_category`, named as the estimate
line it prices; their fields reuse existing columns (finish, color_hex, width_mm/height_mm,
thickness_mm, pack_qty/pack_unit, brand). Additive. Postgres cannot drop an enum value, so the
downgrade leaves them (unused values are harmless).

Revision ID: 1786000068
Revises: 1786000067
Create Date: 2026-12-14 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "1786000068"
down_revision: Union[str, None] = "1786000067"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

NEW_CATEGORIES = ("natyajnoy", "gipsokarton", "profil", "led_lenta", "galtel")


def upgrade() -> None:
    bind = op.get_bind()
    statements = [sa.text(f"ALTER TYPE material_category ADD VALUE IF NOT EXISTS '{v}'") for v in NEW_CATEGORIES]
    if bind.dialect.server_version_info >= (12,):
        for stmt in statements:
            bind.execute(stmt)
    else:
        with bind.engine.connect() as conn:
            conn = conn.execution_options(isolation_level="AUTOCOMMIT")
            for stmt in statements:
                conn.execute(stmt)


def downgrade() -> None:
    pass
