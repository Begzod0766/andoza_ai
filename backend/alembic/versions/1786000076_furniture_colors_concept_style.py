"""furniture.ai_colors and ai_concept_sets.style: the AI design's 3D follows its picture

Prod test 2026-12-19: the AI drew a white or green sofa and the room got the orange one, because the
designer knew no piece's colour. Each furniture model keeps 1-3 colours of its picture (from the pixels,
free; [] when the picture had none to read), filled by the beat task. A three-variant set started from a
ready-made style card keeps that style ({"id", "note"}) so its palette and description reach the concepts.
Additive.

Revision ID: 1786000076
Revises: 1786000075
Create Date: 2026-12-19 18:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision: str = "1786000076"
down_revision: Union[str, None] = "1786000075"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("furniture", sa.Column("ai_colors", ARRAY(sa.String(7)), nullable=True))
    op.add_column("ai_concept_sets", sa.Column("style", JSONB, nullable=True))


def downgrade() -> None:
    op.drop_column("ai_concept_sets", "style")
    op.drop_column("furniture", "ai_colors")
