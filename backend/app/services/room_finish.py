"""Room scan phase 2 — the room's current (old) wall and floor finish.

This module turns a vision model's ``report_finish`` tool answer into clean,
bounded values, maps RoomPlan's captured walls onto Studio wall ids, enforces the
daily limits (charge_finish / refund_finish) and runs the one vision call
(analyze_finish), deleting the images afterwards.

Junk from the model (unknown kinds, colour names instead of hex, confidence 7)
is dropped or clamped here, never stored as-is.
"""
from __future__ import annotations

import base64
import datetime
import math
import re
import shutil
import tempfile
from pathlib import Path
from typing import Literal

import structlog

from app.services.llm import (
    BudgetExceededError,
    ToolUseBlock,
    call_llm,
    check_and_increment_budget_for,
    refund_budget,
    vision_model,
)
from app.schemas.room_scan import ScanConfidence, ScanSurface, ScanTransform, Vec3
from app.services.room_scan_converter import (
    Point,
    _build_corners,
    _min_corner,
    _nearest_wall,
    _straighten_traced,
    _sub,
    _world_to_plane,
)

log = structlog.get_logger(__name__)

#: Below this the UI doesn't pre-tick a finish (frontend uses the same value).
FINISH_CONFIDENCE_MIN = 0.5

WALL_KINDS = ("paint", "oboy", "tile", "other")
FLOOR_TYPES = ("laminate", "parquet", "tile", "linoleum", "concrete")
_TILE_H_MIN, _TILE_H_MAX = 300, 3500  # mm, min inclusive, max exclusive
_HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")

FINISH_TOOL: dict = {
    "name": "report_finish",
    "description": (
        "Report the room's CURRENT (existing, old) wall and floor finish as seen "
        "in the images. One wall entry per image that shows a wall; image_index is "
        "the 0-based order of the images in this request. Colours are #RRGGBB."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "walls": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "image_index": {"type": "integer", "minimum": 0},
                        "kind": {"type": "string", "enum": list(WALL_KINDS)},
                        "color": {"type": "string", "description": "#RRGGBB"},
                        "accent_color": {
                            "type": "string",
                            "description": "#RRGGBB pattern colour, wallpaper (oboy) only.",
                        },
                        "tile_height_mm": {
                            "type": "integer",
                            "minimum": _TILE_H_MIN, "maximum": _TILE_H_MAX - 1,
                            "description": "Height of the tiled band from the floor, tile only.",
                        },
                        "confidence": {"type": "number", "minimum": 0, "maximum": 1},
                    },
                    "required": ["image_index", "kind", "color", "confidence"],
                },
            },
            "floor": {
                # Plain object, left out when the floor isn't visible: Gemini's OpenAI-compatible
                # endpoint rejects type arrays and `pattern` (hex is checked on our side).
                "type": "object",
                "properties": {
                    "type": {"type": "string", "enum": list(FLOOR_TYPES)},
                    "color": {"type": "string", "description": "#RRGGBB"},
                    "confidence": {"type": "number", "minimum": 0, "maximum": 1},
                },
                "required": ["type", "color", "confidence"],
            },
        },
        "required": ["walls"],
    },
}


class FinishAnswerError(ValueError):
    """The model's answer is unusable (no tool input, or neither walls nor floor)."""


# ── parsing ───────────────────────────────────────────────────────────────
def _is_hex(v: object) -> bool:
    return isinstance(v, str) and bool(_HEX.match(v))


def _confidence(v: object) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        return 0.0
    return max(0.0, min(1.0, float(v)))


def _parse_wall(e: object, n_images: int) -> dict | None:
    if not isinstance(e, dict):
        return None
    idx = e.get("image_index")
    if isinstance(idx, bool) or not isinstance(idx, int) or not 0 <= idx < n_images:
        return None
    kind = e.get("kind")
    if kind not in WALL_KINDS or not _is_hex(e.get("color")):
        return None
    out: dict = {"image_index": idx, "kind": kind, "color": e["color"]}
    if kind == "oboy" and _is_hex(e.get("accent_color")):
        out["accent_color"] = e["accent_color"]
    if kind == "tile":
        h = e.get("tile_height_mm")
        if (not isinstance(h, bool) and isinstance(h, int)
                and _TILE_H_MIN <= h < _TILE_H_MAX):
            out["tile_height_mm"] = h
    out["confidence"] = _confidence(e.get("confidence"))
    return out


def _parse_floor(f: object) -> dict | None:
    if not isinstance(f, dict):
        return None
    if f.get("type") not in FLOOR_TYPES or not _is_hex(f.get("color")):
        return None
    return {"type": f["type"], "color": f["color"],
            "confidence": _confidence(f.get("confidence"))}


def parse_finish_answer(tool_input: dict, n_images: int) -> tuple[list[dict], dict | None]:
    """Validate a ``report_finish`` tool input.

    Returns ``(walls, floor)``: only the valid wall entries (each keeps its
    ``image_index``) and the floor or ``None``. Raises :class:`FinishAnswerError`
    when the input is not a dict or carries neither ``walls`` nor ``floor``.
    """
    if not isinstance(tool_input, dict) or (
        "walls" not in tool_input and "floor" not in tool_input
    ):
        raise FinishAnswerError("finish answer has neither walls nor floor")
    raw_walls = tool_input.get("walls")
    walls = []
    if isinstance(raw_walls, list):
        for e in raw_walls:
            parsed = _parse_wall(e, n_images)
            if parsed is not None:
                walls.append(parsed)
    return walls, _parse_floor(tool_input.get("floor"))


# ── captured wall → Studio wall id ────────────────────────────────────────
def _surface_from_dump(d: object) -> ScanSurface | None:
    """Rebuild a ScanSurface from a `raw.captured` dump (`dims`, `t`, `c`)."""
    if not isinstance(d, dict):
        return None
    dims, t = d.get("dims"), d.get("t")
    if (not isinstance(dims, list) or len(dims) != 3
            or not isinstance(t, list) or len(t) != 16):
        return None
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool)
               for v in [*dims, *t]):
        return None
    try:
        conf = ScanConfidence(d.get("c"))
    except ValueError:
        conf = ScanConfidence.medium
    return ScanSurface(
        dimensions=Vec3(x=dims[0], y=dims[1], z=dims[2]),
        transform=ScanTransform(m=[float(v) for v in t]),
        confidence=conf,
    )


def captured_wall_ids(raw: dict, geometry: dict) -> list[str | None]:
    """For each ``raw["captured"]["walls"][i]``, the Studio wall id it lies on.

    Re-runs the converter's own corner pipeline on the stored dumps to recover
    the origin shift, then picks the nearest Studio edge to the wall's centre.
    The dumps are rounded to 0.1 mm, so the recomputed origin may be off by
    millimetres — irrelevant for nearest-edge picking. ``None`` for an entry
    that can't be read or mapped; ``[]`` when there are no captured walls.
    """
    captured = (raw or {}).get("captured") if isinstance(raw, dict) else None
    dumps = captured.get("walls") if isinstance(captured, dict) else None
    if not isinstance(dumps, list) or not dumps:
        return []

    surfaces = [_surface_from_dump(d) for d in dumps]
    valid = [s for s in surfaces if s is not None]
    world_corners = _build_corners(valid)
    if len(world_corners) >= 3:
        straightened, _ = _straighten_traced(world_corners)
    else:
        straightened = list(world_corners)
    if not straightened:
        return [None] * len(dumps)
    origin = _min_corner(straightened)

    verts = geometry.get("vertices") if isinstance(geometry, dict) else None
    corners: list[Point] = (
        [(float(v[0]), float(v[1])) for v in verts] if verts
        else [_sub(c, origin) for c in straightened]
    )
    studio_walls = (geometry or {}).get("walls") or []

    out: list[str | None] = []
    for s in surfaces:
        if s is None:
            out.append(None)
            continue
        hit = _nearest_wall(corners, _sub(_world_to_plane(s.transform), origin))
        if hit is None or hit[0] >= len(studio_walls):
            out.append(None)
            continue
        out.append(str(studio_walls[hit[0]]["id"]))
    return out


def merge_walls(per_image: list[tuple[str, dict]]) -> dict[str, dict]:
    """Several results on one wall id → keep the one with the higher confidence."""
    merged: dict[str, dict] = {}
    for wid, res in per_image:
        cur = merged.get(wid)
        if cur is None or res.get("confidence", 0.0) > cur.get("confidence", 0.0):
            merged[wid] = res
    return merged


# ── limits ────────────────────────────────────────────────────────────────
#: (per room, per user) tries a day, per source.
LIMITS = {"photos": (3, 10), "scan_frames": (3, 40)}

#: Where the photos live for the few seconds of one analysis (tests monkeypatch it).
FINISH_WORK_DIR: Path = Path(tempfile.gettempdir()) / "andoza-finish"


def _pools(room_id: str, source: str) -> tuple[str, str]:
    return f"finish_{source}:{room_id}", f"finish_{source}"


async def charge_finish(user_id: str, room_id: str, source: str) -> None:
    """Count one try against the room and the user pool; raise BudgetExceededError
    (leaving nothing counted) when either is used up."""
    room_limit, user_limit = LIMITS[source]
    room_pool, user_pool = _pools(room_id, source)
    try:
        await check_and_increment_budget_for(user_id, room_pool, room_limit)
    except BudgetExceededError:
        await refund_budget(user_id, room_pool)
        raise
    try:
        await check_and_increment_budget_for(user_id, user_pool, user_limit)
    except BudgetExceededError:
        await refund_budget(user_id, user_pool)
        await refund_budget(user_id, room_pool)
        raise


async def refund_finish(user_id: str, room_id: str, source: str) -> None:
    room_pool, user_pool = _pools(room_id, source)
    await refund_budget(user_id, room_pool)
    await refund_budget(user_id, user_pool)


async def _safe_refund(user_id: str, room_id: str, source: str) -> None:
    """Refund, but never let a failing refund (Redis down) mask the original error."""
    try:
        await refund_finish(user_id, room_id, source)
    except Exception as exc:  # noqa: BLE001
        log.warning("finish_refund_failed", room_id=room_id, source=source, error=str(exc))


# ── analysis ──────────────────────────────────────────────────────────────
_PROMPT = (
    "These images show one room. Report the room's CURRENT (existing, old) finish "
    "by calling report_finish. For each image that shows a wall, give one wall entry "
    "(image_index is the 0-based order of the images): the finish kind (paint, "
    "wallpaper -> oboy, ceramic tile, or other), the dominant colour as #RRGGBB, for "
    "wallpaper the accent (pattern) colour, and for tile the height in mm where the "
    "tile stops if it stops below the ceiling. Also report the floor type and its "
    "colour. Ignore furniture, decor and people. Use a low confidence when unsure."
)
_EXT = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic"}


async def analyze_finish(
    *,
    user_id: str,
    room_id: str,
    source: Literal["photos", "scan_frames"],
    images: list[tuple[bytes, str]],
    wall_ids: list[str | None] | None,
) -> dict:
    """One vision call over all *images*; returns the ``finish_analysis`` dict.

    The images only exist on disk for the duration of the call and are deleted in
    ``finally``. Does not charge (the router does); any failure refunds the try.
    """
    work: Path | None = None
    try:
        FINISH_WORK_DIR.mkdir(parents=True, exist_ok=True)
        work = Path(tempfile.mkdtemp(dir=FINISH_WORK_DIR))
        blocks: list[dict] = [{"type": "text", "text": _PROMPT}]
        for i, (data, media_type) in enumerate(images):
            path = work / f"{i}.{_EXT.get(media_type, 'img')}"
            path.write_bytes(data)
            blocks.append({"type": "image", "source": {
                "type": "base64", "media_type": media_type,
                "data": base64.b64encode(path.read_bytes()).decode("ascii"),
            }})
        resp = await call_llm(
            model=vision_model(),
            system="You read the existing wall and floor finish of a room from photos.",
            messages=[{"role": "user", "content": blocks}],
            tools=[FINISH_TOOL],
            tool_choice="report_finish",
            max_tokens=800,
            max_retries=2,
            timeout=60,
        )
    except Exception:
        await _safe_refund(user_id, room_id, source)
        raise
    finally:
        if work is not None:
            shutil.rmtree(work, ignore_errors=True)

    try:
        tool = next((b for b in resp.content
                     if isinstance(b, ToolUseBlock) and b.name == "report_finish"), None)
        if tool is None:
            raise FinishAnswerError("model did not call report_finish")
        walls, floor = parse_finish_answer(tool.input, len(images))
        if source == "photos":
            per_image = [("ALL", w) for w in walls]
        else:
            ids = wall_ids or []
            per_image = [
                (ids[w["image_index"]], w) for w in walls
                if w["image_index"] < len(ids) and ids[w["image_index"]] is not None
            ]
        merged = {wid: {k: v for k, v in w.items() if k != "image_index"}
                  for wid, w in merge_walls(per_image).items()}
        if not merged and floor is None:
            raise FinishAnswerError("nothing usable in the finish answer")
    except Exception:
        await _safe_refund(user_id, room_id, source)
        raise
    return {
        "source": source,
        "analyzed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "walls": merged,
        "floor": floor,
    }
