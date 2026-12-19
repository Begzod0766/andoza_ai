"""Sanity checks on a room scan's result (pure: no database, no I/O).

A scan used to be taken in silence. The living room f6bae692 (2026-12-18) came back with a curtain
hung to the ceiling as a 2.53 × 2.34 m window from the floor and marble-look wallpaper as tile.
What looks wrong is now kept as a check in ``room_scan["checks"]``, machine-readable, for the review
window that comes next::

    {"code": "window_floor_to_ceiling", "status": "unconfirmed", "stage": "geometry",
     "target": {"type": "opening", "wall_id": "1", "element_id": "…", "kind": "deraza"},
     "values": {...}, "hint": "curtain_or_balcony_door", "message": "…"}

``stage`` says which step wrote it: ``geometry`` at upload, ``finish`` after the frame analysis;
a step replaces only its own checks (:func:`merge_checks`). ``status`` is ``unconfirmed`` here;
the Studio's review card writes the owner's answer (:func:`answer_check`: ``answered`` + ``answer``),
and the frame analysis keeps the owner's frame of the wall for that card (:func:`attach_frames`). The geometry itself is never changed
(a real floor-to-ceiling window or a balcony door must survive); a tiled wall in a dry room has its
confidence lowered (:func:`guard_finish`) so the Studio does not pre-tick it.
"""
from __future__ import annotations

import copy
import io
import math

UNCONFIRMED = "unconfirmed"

#: A window this close to the floor (m) ...
FLOOR_SILL_MAX_M = 0.1
#: ... and taller than this (m), or reaching this close to the ceiling (m), is likely a curtain
#: or a balcony door.
FLOOR_WINDOW_MIN_H_M = 2.2
NEAR_CEILING_M = 0.3

#: Rooms whose walls are hardly ever tiled; a bathroom, kitchen, hallway or balcony may be.
DRY_ROOM_TYPES = frozenset({"mehmonxona", "yotoqxona", "bolalar", "kabinet", "ofis", "sinf"})
#: A flagged wall's confidence is kept below the Studio's pre-tick threshold (0.5).
GUARDED_CONFIDENCE = 0.45

_MESSAGES = {
    "window_floor_to_ceiling": "Parda yoki balkon eshigi bo'lishi mumkin — tekshiring",
    "tile_in_dry_room": "Quruq xonada kafel chiqdi — tekshirish kerak (oboy bo'lishi mumkin)",
}


def _num(v: object) -> float | None:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        return None
    return float(v)


def _check(code: str, stage: str, target: dict, values: dict, hint: str | None = None) -> dict:
    out = {"code": code, "status": UNCONFIRMED, "stage": stage, "target": target, "values": values}
    if hint:
        out["hint"] = hint
    out["message"] = _MESSAGES[code]
    return out


def opening_checks(geometry: object, ceiling_h: object) -> list[dict]:
    """Windows from the floor that are as tall as a curtain (Studio wall and element ids)."""
    walls = geometry.get("walls") if isinstance(geometry, dict) else None
    ceiling = _num(ceiling_h)
    out: list[dict] = []
    for wall in walls if isinstance(walls, list) else []:
        if not isinstance(wall, dict):
            continue
        for e in wall.get("elements") or []:
            if not isinstance(e, dict) or e.get("type") != "deraza":
                continue
            w, h, sill = _num(e.get("width")), _num(e.get("height")), _num(e.get("sill_height"))
            if h is None or sill is None or sill > FLOOR_SILL_MAX_M:
                continue
            near_ceiling = ceiling is not None and ceiling - (sill + h) <= NEAR_CEILING_M
            if h <= FLOOR_WINDOW_MIN_H_M and not near_ceiling:
                continue
            out.append(_check(
                "window_floor_to_ceiling", "geometry",
                {"type": "opening", "wall_id": str(wall.get("id")),
                 "element_id": e.get("id"), "kind": "deraza"},
                {"width_m": w, "height_m": h, "sill_m": sill, "ceiling_m": ceiling},
                hint="curtain_or_balcony_door"))
    return out


def finish_checks(finish: object, room_type: object) -> list[dict]:
    """Tile on a wall of a dry room (``finish_analysis.walls`` keyed by Studio wall id)."""
    if room_type not in DRY_ROOM_TYPES:
        return []
    walls = finish.get("walls") if isinstance(finish, dict) else None
    out: list[dict] = []
    for wid, w in (walls.items() if isinstance(walls, dict) else ()):
        if not isinstance(w, dict) or w.get("kind") != "tile":
            continue
        values: dict = {"room_type": room_type, "kind": "tile"}
        if isinstance(w.get("tile_height_mm"), int):
            values["tile_height_mm"] = w["tile_height_mm"]
        out.append(_check("tile_in_dry_room", "finish",
                          {"type": "wall_finish", "wall_id": str(wid)}, values))
    return out


def guard_finish(finish: dict, checks: list[dict]) -> dict:
    """A copy of *finish* with every wall a check names marked ``unconfirmed`` and its
    confidence kept at most :data:`GUARDED_CONFIDENCE`."""
    out = copy.deepcopy(finish)
    walls = out.get("walls") if isinstance(out, dict) else None
    if not isinstance(walls, dict):
        return out
    for c in checks:
        t = c.get("target") or {}
        w = walls.get(t.get("wall_id")) if t.get("type") == "wall_finish" else None
        if isinstance(w, dict):
            w["unconfirmed"] = True
            conf = _num(w.get("confidence"))
            w["confidence"] = GUARDED_CONFIDENCE if conf is None else min(conf, GUARDED_CONFIDENCE)
    return out


def merge_checks(existing: object, new: list[dict], stage: str) -> list[dict]:
    """*existing* checks without those of *stage*, then *new*."""
    kept = [c for c in existing if isinstance(c, dict) and c.get("stage") != stage] \
        if isinstance(existing, list) else []
    return kept + list(new)


# ── the owner's answer (2026-12-19) ───────────────────────────────────────────
#: What the review card offers for each check. An opening answer is applied to the geometry by
#: the Studio (it owns and saves the geometry); a finish answer rewrites the analysed wall here.
CHECK_ANSWERS = {
    "window_floor_to_ceiling": ("window", "curtain", "balcony_door"),
    "tile_in_dry_room": ("oboy", "tile", "other"),
}
ANSWERED = "answered"
#: An analysed wall the owner named is as sure as anything the model reads.
ANSWERED_CONFIDENCE = 0.9


def answer_check(scan: dict, code: str, wall_id: str, element_id: str | None, answer: str,
                 now: str | None = None) -> dict:
    """A copy of *scan* (``room_scan``) with that check answered. ``ValueError`` for an answer the
    check does not take, ``LookupError`` when the scan has no such check."""
    if answer not in CHECK_ANSWERS.get(code, ()):
        raise ValueError(f"{code}: {answer}")
    out = copy.deepcopy(scan)
    checks = out.get("checks") if isinstance(out.get("checks"), list) else []
    hit = None
    for c in checks:
        t = c.get("target") if isinstance(c, dict) else None
        if not isinstance(t, dict) or c.get("code") != code or str(t.get("wall_id")) != str(wall_id):
            continue
        if code == "window_floor_to_ceiling" and t.get("element_id") != element_id:
            continue
        hit = c
        break
    if hit is None:
        raise LookupError(code)
    hit["status"], hit["answer"] = ANSWERED, answer
    if now:
        hit["answered_at"] = now
    if code == "tile_in_dry_room":
        fa = out.get("finish_analysis")
        w = fa.get("walls", {}).get(str(wall_id)) if isinstance(fa, dict) else None
        if isinstance(w, dict):
            w["kind"] = answer
            w["confidence"] = ANSWERED_CONFIDENCE
            w.pop("unconfirmed", None)
            if answer != "tile":
                w.pop("tile_height_mm", None)
    return out


#: The card's picture of the wall: the scan frame, this long on its longer side.
FRAME_THUMB_PX = 640


def frame_thumbnail(data: bytes) -> bytes | None:
    """*data* (a JPEG scan frame) as a JPEG at most :data:`FRAME_THUMB_PX` px; None if unreadable."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    try:
        with Image.open(io.BytesIO(data)) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((FRAME_THUMB_PX, FRAME_THUMB_PX))
            out = io.BytesIO()
            im.save(out, "JPEG", quality=80)
            return out.getvalue()
    except (UnidentifiedImageError, OSError, ValueError):
        return None


async def attach_frames(checks: list[dict], images: list[tuple[bytes, str]],
                        wall_ids: list[str | None], store) -> list[dict]:
    """*checks* with the first frame of each one's wall kept by *store* (bytes -> ``{frame_key,
    frame_url}``). A check that has a frame, or whose wall has none, is left as it is."""
    first: dict[str, bytes] = {}
    for (data, _), wid in zip(images, wall_ids):
        if wid is not None and str(wid) not in first:
            first[str(wid)] = data
    out = []
    for c in checks:
        t = c.get("target") if isinstance(c, dict) else None
        wid = str(t.get("wall_id")) if isinstance(t, dict) else None
        if not isinstance(c, dict) or c.get("frame_url") or wid not in first:
            out.append(c)
            continue
        thumb = frame_thumbnail(first[wid])
        out.append({**c, **(await store(thumb))} if thumb else c)
    return out
