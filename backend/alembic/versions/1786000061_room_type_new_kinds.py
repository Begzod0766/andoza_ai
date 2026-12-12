"""rooms.room_type: three more kinds — dahliz, ofis, sinf

RoomPlan names only a bedroom, kitchen, living room, bathroom and dining room; a
scanned computer classroom came back `unidentified` (2026-12-12) and the app now
asks the person. These are the kinds RoomPlan cannot give. No back-fill: rooms
that already have a type, or none, keep it.

Revision ID: 1786000061
Revises: 1786000060
Create Date: 2026-12-12 00:00:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op

revision: str = "1786000061"
down_revision: Union[str, None] = "1786000060"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Frozen copies (app/services/room_type.py ROOM_TYPES may grow again).
_OLD_TYPES = ("mehmonxona", "yotoqxona", "bolalar", "oshxona", "kabinet", "hammom", "balkon")
_NEW_TYPES = ("dahliz", "ofis", "sinf")
_TYPES = _OLD_TYPES + _NEW_TYPES


def _check(types: tuple[str, ...]) -> str:
    return "room_type IN (" + ", ".join(f"'{t}'" for t in types) + ")"


def upgrade() -> None:
    op.drop_constraint("ck_rooms_room_type", "rooms", type_="check")
    op.create_check_constraint("ck_rooms_room_type", "rooms", _check(_TYPES))


def downgrade() -> None:
    new = ", ".join(f"'{t}'" for t in _NEW_TYPES)
    op.execute(f"UPDATE rooms SET room_type = NULL WHERE room_type IN ({new})")
    op.drop_constraint("ck_rooms_room_type", "rooms", type_="check")
    op.create_check_constraint("ck_rooms_room_type", "rooms", _check(_OLD_TYPES))
