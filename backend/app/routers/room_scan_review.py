"""«Sizniki»: propose catalog matches for the objects a room scan found, and record the review.

GET  /rooms/{id}/room-scan/matches -> every scanned object with its proposed catalog model.
POST /rooms/{id}/room-scan/checks/answer -> the owner's answer to a scan check (room_scan_checks).
POST /rooms/{id}/room-scan/review  -> marks the review done; importing a scanned room that has no
construction stage yet sets it to «tayyor» (a lived-in room is finished). An existing stage is never changed.
"""
from __future__ import annotations

import json
import logging
import uuid
from dataclasses import asdict
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile, status
from pydantic import BaseModel
from sqlalchemy import select

from app.api.v1.deps import CurrentUser, DbSession
from app.core.storage import absolute_media_url, upload_file
from app.models.furniture import Furniture
from app.models.room import Room
from app.models.room_state import RoomState
from app.routers.rooms import _get_owned_room
from app.services.llm import BudgetExceededError
from app.services.room_finish import (
    SURFACE_KINDS, analyze_finish, captured_wall_ids, charge_finish,
)
from app.services.room_scan_checks import (
    answer_check, attach_frames, finish_checks, guard_finish, merge_checks, refine_window_guess,
    window_sill_checks,
)
from app.services.room_scan_extras import apply_chair_kind, equipment_boxes, merge_table_rows
from app.services.room_scan_match import CatalogPick, match_scan_objects
from app.services.smeta import _is_kitchen

router = APIRouter()
logger = logging.getLogger(__name__)

_MAX_BYTES = 3 * 1024 * 1024
_FAIL_UZ = "Tahlil qilib bo'lmadi, keyinroq urinib ko'ring"
_FRAME_TYPES = {"image/jpeg"}
_PHOTO_TYPES = {"image/jpeg", "image/png", "image/webp"}


async def _lock_fresh(room, db) -> None:
    """Re-read the room under a row lock before rewriting room_scan: every writer replaces the whole
    JSON, so a key another request wrote meanwhile (review_done, finish_review_done, glb_path) is kept."""
    await db.refresh(room, with_for_update=True)


def _answered(room: Room, scan: dict) -> None:
    """Keeps an answer of the scan sheet. It is not an edit of the design, so updated_at is written back as it was, as
    with the card's picture and the share link: moved, it made the studio's next guarded save (expected_updated_at)
    refuse the room it had just answered about."""
    room.room_scan = scan
    room.updated_at = Room.updated_at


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
    # RoomPlan's pieces of one desk row become one table; its "dining" chairs at desks are re-typed
    # by the vision model's chair answer or the room (room_scan_extras).
    fa = scan.get("finish_analysis") if isinstance(scan.get("finish_analysis"), dict) else {}
    objects = apply_chair_kind(merge_table_rows(objects), fa.get("chair_kind"), room.room_type)
    matches = match_scan_objects(objects, rows, room.geometry or {}, _is_kitchen(room), room.room_type)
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
    await _lock_fresh(room, db)
    _answered(room, {**room.room_scan, "review_done": True})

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


async def _read_images(files: list[UploadFile], allowed: set[str]) -> list[tuple[bytes, str]]:
    out: list[tuple[bytes, str]] = []
    for f in files:
        ctype = (f.content_type or "").lower()
        if ctype not in allowed:
            raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "Rasm turi qo'llab-quvvatlanmaydi")
        data = await f.read(_MAX_BYTES + 1)
        if len(data) > _MAX_BYTES:
            raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Rasm juda katta (3 MB gacha)")
        out.append((data, ctype))
    return out


def _mural_store(request: Request | None, room_id: str):
    """Keeps a mural crop under the room in our storage; its URL as the client fetches it.
    A crop outlives a re-analysis: the owner's designState may still show it."""
    if request is None:
        return None

    async def store(data: bytes) -> dict:
        key = f"room-scan-murals/{room_id}/{uuid.uuid4().hex}.jpg"
        await upload_file(data, key, "image/jpeg")
        return {"image_key": key, "image_url": absolute_media_url(request, key)}
    return store


def _check_frame_store(request: Request, room_id: str):
    """Keeps a check card's frame of its wall under the room in our storage."""
    async def store(data: bytes) -> dict:
        key = f"room-scan-checks/{room_id}/{uuid.uuid4().hex}.jpg"
        await upload_file(data, key, "image/jpeg")
        return {"frame_key": key, "frame_url": absolute_media_url(request, key)}
    return store


async def _run_finish(room, db, current_user, source: str, images, wall_ids,
                      surface_images=None, geometry: dict | None = None,
                      request: Request | None = None) -> dict:
    uid, rid = str(current_user.id), str(room.id)
    try:
        await charge_finish(uid, rid, source)
    except BudgetExceededError as exc:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, str(exc))
    await _lock_fresh(room, db)
    now = datetime.now(timezone.utc).isoformat()
    room.room_scan = {**room.room_scan, "finish_status": "pending", "finish_status_at": now}
    await db.commit()
    try:
        result = await analyze_finish(
            user_id=uid, room_id=rid, source=source, images=images, wall_ids=wall_ids,
            surface_images=surface_images or [], geometry=geometry,
            store_image=_mural_store(request, rid),
            scan_objects=list((room.room_scan or {}).get("objects") or []),
            ceiling_h=float(room.ceiling_h) if room.ceiling_h is not None else None,
            room_type=room.room_type)
    except Exception:
        logger.exception("finish analysis failed room=%s", rid)
        await _lock_fresh(room, db)
        room.room_scan = {**room.room_scan, "finish_status": "failed",
                          "finish_status_at": datetime.now(timezone.utc).isoformat()}
        await db.commit()
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, _FAIL_UZ)
    if result.get("objects"):
        # The monitors, AC, projector... the model saw, placed as boxes the Studio draws (owned,
        # never priced). Placed here, where the scan's own objects (the desk rows) are at hand.
        try:
            boxes = equipment_boxes(
                result["objects"], room.geometry or {},
                merge_table_rows(list((room.room_scan or {}).get("objects") or [])),
                float(room.ceiling_h) if room.ceiling_h is not None else None)
        except Exception:  # noqa: BLE001 — the finish stays without the boxes
            logger.exception("equipment boxes failed room=%s", rid)
            boxes = []
        result = {**result, "equipment": boxes}
    # Tile on a living room's wall (marble-look wallpaper, f6bae692): kept «unconfirmed» below the
    # pre-tick confidence, never taken in silence (room_scan_checks).
    checks = finish_checks(result, room.room_type)
    result = guard_finish(result, checks)
    await _lock_fresh(room, db)
    # A radiator under a window (office daa356c3): the window behind a curtain gets its sill just
    # above it, and a sill far above it is asked about (room_scan_checks).
    ceiling = float(room.ceiling_h) if room.ceiling_h is not None else None
    kept = refine_window_guess([c for c in room.room_scan.get("checks") or []
                                if isinstance(c, dict) and c.get("stage") != "finish"],
                               result, room.geometry, ceiling)
    checks = checks + window_sill_checks(result, room.geometry, ceiling, kept)
    all_checks = merge_checks(kept, checks, "finish")
    if source == "scan_frames" and request is not None and wall_ids:
        # Each check's card shows the owner's own frame of that wall (the frames are not kept).
        try:
            all_checks = await attach_frames(all_checks, images, wall_ids, _check_frame_store(request, rid))
        except Exception:  # noqa: BLE001 — the card shows its text only
            logger.exception("check frames failed room=%s", rid)
    room.room_scan = {
        **room.room_scan, "finish_analysis": result, "finish_status": "done",
        "finish_status_at": datetime.now(timezone.utc).isoformat(), "finish_review_done": False,
        "checks": all_checks,
    }
    await db.commit()
    return {"finish_analysis": result, "finish_review_done": False}


def _json_list(raw: str | None, bad: str) -> list:
    """A JSON list form field; absent = []; anything else 422 with *bad*."""
    if raw is None:
        return []
    try:
        v = json.loads(raw)
    except ValueError:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, bad)
    if not isinstance(v, list):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, bad)
    return v


@router.post("/rooms/{room_id}/room-scan/frames")
async def room_scan_frames(
    room_id: UUID,
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
    frames: list[UploadFile] | None = File(None),
    wall_indexes: str | None = Form(None),
    surface_frames: list[UploadFile] | None = File(None),
    surfaces: str | None = Form(None),
):
    """Wall frames (`frames` + `wall_indexes`, one captured-wall index each) and, since
    2026-12-11, floor/ceiling frames (`surface_frames` + `surfaces`, "floor" or "ceiling"
    each, ≤ 2 of a kind). Either part may be missing, not both. Older apps send walls only."""
    room = await _get_owned_room(room_id, current_user.id, db)
    if not room.room_scan:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Skan topilmadi")
    if room.room_scan.get("mode") == "simple":
        # «Oddiy» skan: geometry only, never the (token-costing) finish analysis.
        raise HTTPException(status.HTTP_409_CONFLICT, "Oddiy skan: rang tahlili yo'q")
    frames = frames or []
    surface_frames = surface_frames or []
    raw = room.room_scan.get("raw") or {}
    walls = (raw.get("captured") or {}).get("walls") if isinstance(raw, dict) else None
    if not isinstance(walls, list) or not walls:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Skanda devor ma'lumotlari yo'q")
    idx = _json_list(wall_indexes, "wall_indexes noto'g'ri")
    if (len(idx) != len(frames)
            or not all(isinstance(i, int) and not isinstance(i, bool) and 0 <= i < len(walls) for i in idx)):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "wall_indexes kadrlarga mos emas")
    kinds = _json_list(surfaces, "surfaces noto'g'ri")
    if (len(kinds) != len(surface_frames) or not all(k in SURFACE_KINDS for k in kinds)
            or any(kinds.count(k) > 2 for k in SURFACE_KINDS)):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "surfaces kadrlarga mos emas")
    if (len(frames) > 24 or not frames and not surface_frames
            or any(idx.count(i) > 2 for i in set(idx))):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Kadrlar soni noto'g'ri")
    images = await _read_images(frames, _FRAME_TYPES)
    surface_images = [(d, t, k) for (d, t), k in
                      zip(await _read_images(surface_frames, _FRAME_TYPES), kinds)]
    ids = captured_wall_ids(raw, room.geometry or {})
    wall_ids = [ids[i] if i < len(ids) else None for i in idx]
    return await _run_finish(room, db, current_user, "scan_frames", images, wall_ids,
                             surface_images, geometry=room.geometry or None, request=request)


@router.post("/rooms/{room_id}/room-scan/photos")
async def room_scan_photos(
    room_id: UUID,
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
    photos: list[UploadFile] = File(...),
):
    room = await _get_owned_room(room_id, current_user.id, db)
    if not room.room_scan:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Skan topilmadi")
    if not 3 <= len(photos) <= 6:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "3 dan 6 gacha rasm kerak")
    images = await _read_images(photos, _PHOTO_TYPES)
    return await _run_finish(room, db, current_user, "photos", images, None, request=request)


@router.post("/rooms/{room_id}/room-scan/finish-review")
async def room_scan_finish_review(room_id: UUID, current_user: CurrentUser, db: DbSession):
    room = await _get_owned_room(room_id, current_user.id, db)
    if not room.room_scan:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Skan topilmadi")
    await _lock_fresh(room, db)
    _answered(room, {**room.room_scan, "finish_review_done": True})
    await db.flush()
    return {"finish_review_done": True}


class CheckAnswerBody(BaseModel):
    code: str
    wall_id: str
    element_id: str | None = None
    answer: str


@router.post("/rooms/{room_id}/room-scan/checks/answer")
async def room_scan_check_answer(room_id: UUID, body: CheckAnswerBody, current_user: CurrentUser,
                                 db: DbSession):
    """The owner's answer to a scan check (room_scan_checks.CHECK_ANSWERS). A finish answer rewrites
    the analysed wall; an opening answer is recorded and the Studio applies it to its geometry."""
    room = await _get_owned_room(room_id, current_user.id, db)
    if not room.room_scan:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Skan topilmadi")
    await _lock_fresh(room, db)
    try:
        scan = answer_check(room.room_scan, body.code, body.wall_id, body.element_id, body.answer,
                            now=datetime.now(timezone.utc).isoformat())
    except ValueError:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Javob noto'g'ri")
    except LookupError:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Tekshiruv topilmadi")
    _answered(room, scan)
    await db.flush()
    return {"checks": scan.get("checks") or [], "finish_analysis": scan.get("finish_analysis")}
