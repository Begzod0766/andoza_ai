"""Omit fixtures built into a private kitchen, without exposing the kitchen's footprint."""
from __future__ import annotations

import math
import uuid

from sqlalchemy import select

from app.models.apartment import Apartment
from app.models.user_model import UserModel
from app.services.ai_designer import infer_role
from app.services.plumbing import _room_walls, _wall_walk
from app.services.room_scan_match import _corners, _overlap


def _number(n, default=0.0):
    return float(n) if type(n) in (float, int) and -1e8 < n < 1e8 else default


def visible_fixtures(items, geometry, hidden, models):
    """Same wall walk, 20 mm clearance and rectangle test as Washers3D."""
    sets = []
    for piece in hidden:
        row = models.get(piece["furniture_id"].lower())
        if row and row.is_empty:
            continue
        if row and row.mebel_part:
            if row.mebel_part != "floor" or not row.has_base:
                continue
        elif infer_role(None, str(row.name if row else piece.get("name", ""))) != "kitchen_set":
            continue
        angle = _number(piece.get("rotation"))
        scale = _number(piece.get("scaleOverride"), 1)
        width = _number(piece.get("lengthCm")) / 100 or (row.size_w_m if row else 0.6) * scale
        depth = (row.size_d_m if row else 0.6) * scale
        sets.append(_corners(_number(piece.get("x")) / 1000, _number(piece.get("y")) / 1000,
                             math.cos(angle), -math.sin(angle), width, depth))
    if not sets:
        return items
    walls = _room_walls(geometry)
    walked = _wall_walk(walls)
    normals = {w["id"]: (w["nx"], w["nz"]) for w in walls}

    def built_in(item):
        if item.get("kind") not in ("kitchen_sink", "dishwasher"):
            return False
        wall = str(item.get("wallId"))
        if wall not in walked or item.get("positionMm") is None:
            return False
        w = walked[wall]
        nx, nz = normals[wall]
        t = _number(item["positionMm"]) / 1000
        dishwasher = item["kind"] == "dishwasher"
        depth = 0.57 if dishwasher else 0.6
        width = 0.45 if dishwasher and item.get("widthMm") == 450 else 0.6
        offset = 0.02 + depth / 2
        box = _corners(w["startX"] + t * w["dirX"] + offset * nx,
                       w["startZ"] + t * w["dirZ"] + offset * nz, nz, -nx, width, depth)
        return any(_overlap(box, kitchen) for kitchen in sets)

    return [item for item in items if not built_in(item)]


async def omit_built_ins(db, room, state, hidden):
    if not state or not any(i.get("kind") in ("kitchen_sink", "dishwasher") for i in state.get("washers", [])):
        return
    ids = set()
    for piece in hidden:
        try:
            ids.add(uuid.UUID(piece["furniture_id"]))
        except ValueError:
            pass
    models = {}
    if ids:
        rows = await db.scalars(select(UserModel).join(Apartment, Apartment.user_id == UserModel.user_id)
                                .where(Apartment.id == room.apartment_id, UserModel.id.in_(ids)))
        models = {str(row.id): row for row in rows}
    state["washers"] = visible_fixtures(state["washers"], room.geometry, hidden, models)
