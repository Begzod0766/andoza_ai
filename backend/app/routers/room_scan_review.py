"""«Sizniki»: propose catalog matches for the objects a room scan found, and record the review.

GET  /rooms/{id}/room-scan/matches -> every scanned object with its proposed catalog model.
POST /rooms/{id}/room-scan/review  -> marks the review done; importing a scanned room that has no
construction stage yet sets it to «tayyor» (a lived-in room is finished). An existing stage is never changed.
"""
from __future__ import annotations

from dataclasses import asdict
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import select

from app.api.v1.deps import CurrentUser, DbSession
from app.core.storage import absolute_media_url
from app.models.furniture import Furniture
from app.models.room_state import RoomState
from app.routers.rooms import _get_owned_room
from app.services.room_scan_match import CatalogPick, match_scan_objects
from app.services.smeta import _is_kitchen

router = APIRouter()


class ReviewBody(BaseModel):
    imported: bool = False


def _pick_json(request: Request, pick: CatalogPick | None) -> dict | None:
    if pick is None:
        return None
    d = asdict(pick)
    key = d.pop("thumbnail_key", None)
    d["thumbnail_url"] = absolute_media_url(request, key)
    return d


@router.get("/rooms/{room_id}/room-scan/matches")
async def room_scan_matches(room_id: UUID, request: Request, current_user: CurrentUser, db: DbSession):
    room = await _get_owned_room(room_id, current_user.id, db)
    scan = room.room_scan
    if not scan:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Skan topilmadi")
    review_done = bool(scan.get("review_done"))
    objects = scan.get("objects") or []
    if not objects:
        return {"review_done": review_done, "items": []}

    result = await db.execute(
        select(Furniture).where(
            Furniture.is_active.is_(True),
            Furniture.status == "approved",
            Furniture.glb_key.isnot(None),
        )
    )
    rows = list(result.scalars().all())
    matches = match_scan_objects(objects, rows, room.geometry or {}, _is_kitchen(room))
    items = []
    for m in matches:
        d = asdict(m)
        d["match"] = _pick_json(request, m.match)
        d["alternatives"] = [_pick_json(request, a) for a in m.alternatives]
        items.append(d)
    return {"review_done": review_done, "items": items}


@router.post("/rooms/{room_id}/room-scan/review")
async def room_scan_review(room_id: UUID, body: ReviewBody, current_user: CurrentUser, db: DbSession):
    room = await _get_owned_room(room_id, current_user.id, db)
    if not room.room_scan:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Skan topilmadi")
    room.room_scan = {**room.room_scan, "review_done": True}

    stage = None
    if body.imported:
        existing = (
            await db.execute(select(RoomState).where(RoomState.room_id == room.id))
        ).scalar_one_or_none()
        if existing is None:
            db.add(RoomState(room_id=room.id, current_state="tayyor"))
            stage = "tayyor"
        else:
            stage = existing.current_state
    await db.flush()
    return {"review_done": True, "stage": stage}
