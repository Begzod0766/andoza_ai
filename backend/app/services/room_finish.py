"""Room scan phase 2 — the room's current (old) wall, floor and ceiling finish.

This module turns a vision model's ``report_finish`` tool answer into clean,
bounded values, maps RoomPlan's captured walls onto Studio wall ids, enforces the
daily limits (charge_finish / refund_finish) and runs the one vision call
(analyze_finish), deleting the images afterwards.

Junk from the model (unknown kinds, colour names instead of hex, confidence 7)
is dropped or clamped here, never stored as-is.
"""
from __future__ import annotations

import asyncio
import base64
import datetime
import io
import math
import re
import shutil
import tempfile
from collections.abc import Awaitable, Callable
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
from app.services.room_scan_extras import (
    CHAIR_KINDS,
    EQUIPMENT_TYPES,
    MAX_COUNT,
    MOUNTS,
    _axis,
    _row_table,
    merge_extras,
    merge_table_rows,
    parse_extras,
)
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

#: panel = decorative wall panels (MDF / PVC / stone-look sheets with visible joints); decor_plaster =
#: venetian or textured decorative plaster, a continuous trowelled surface often with a lighter or
#: metallic pattern (both since 2026-12-19, office 24fffda9: they came back as oboy and other).
WALL_KINDS = ("paint", "oboy", "tile", "panel", "decor_plaster", "other")
FLOOR_TYPES = ("laminate", "parquet", "tile", "linoleum", "concrete", "carpet")
#: plain = painted plaster or plasterboard; grid = suspended grid (tiles or open cells);
#: panels = slats, rack or cassette panels; stretch = stretch film.
CEILING_KINDS = ("plain", "grid", "panels", "stretch", "other")
#: What the phone may label a floor/ceiling frame (`surfaces` form field).
SURFACE_KINDS = ("floor", "ceiling")
#: A composite wall (#4, 2026-12-11): stripes = accent strips over the base colour every
#: spacing_m (centre to centre); panels = panels spacing_m wide with accent-coloured joints.
#: Since 2026-12-12 (computer classroom 44ef415a): diagonal = stripes at angle_deg from the
#: floor, optionally alternating with a second colour; chevron = one band of arrows
#: band_height_m high whose top is band_top_m below the ceiling (over a window, say).
#: "none" is what the model says for a plain wall; it is never stored.
PATTERN_TYPES = ("none", "stripes", "panels", "diagonal", "chevron")
ACCENT_KINDS = ("wood", "paint", "stone", "other")
ORIENTATIONS = ("vertical", "horizontal")
CHEVRON_POINTS = ("left", "right")
_SPACING_MIN, _SPACING_MAX = 0.1, 6.0  # m, a period or panel width
_ACCENT_W_MIN = 0.02  # m; a stripe must also be narrower than its period
#: A diagonal's angle from the floor in degrees, by its size; steeper or flatter reads as
#: vertical or horizontal stripes. Positive rises to the right, as seen facing the wall.
_ANGLE_MIN, _ANGLE_MAX = 15.0, 75.0
_BAND_H_MIN, _BAND_H_MAX = 0.1, 1.5  # m, a chevron band's height
_BAND_TOP_MAX = 3.0  # m from the ceiling to the band's top
#: A mural (a painted picture or a large decal) as fractions of the wall: at least this big.
_MURAL_MIN = 0.05
_MURAL_COLOURS = 4
#: A mural the model said is there but gave no size or box for: fractions of the wall.
_MURAL_DEFAULT_W, _MURAL_DEFAULT_H = 0.3, 0.5
_TILE_H_MIN, _TILE_H_MAX = 300, 3500  # mm, min inclusive, max exclusive
#: Ceiling lights counted on the ceiling frames (living room f6bae692: 1 chandelier, 8+ spots).
MAX_CHANDELIERS, MAX_SPOTS = 6, 60
#: A «tiered» ceiling whose step the model put below this (cm) is one level with a cornice.
MIN_TIER_STEP_CM = 5.0
#: Spots in a grid over the ceiling (office daa356c3: the one ceiling frame showed 4 of 9+): the
#: room's count is its floor area over the spacing squared, the spacing kept to what ceilings have
#: (gpt-4o-mini guessed 1.0 and 1.5 m for the same office), from at least this many seen.
SPOT_SPACING_MIN_M, SPOT_SPACING_MAX_M = 1.3, 2.5
SPOT_GRID_MIN_SEEN = 3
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
                            "description": "#RRGGBB pattern colour, wallpaper (oboy) or "
                                           "decorative plaster (decor_plaster) only.",
                        },
                        "tile_height_mm": {
                            "type": "integer",
                            "minimum": _TILE_H_MIN, "maximum": _TILE_H_MAX - 1,
                            "description": "Height of the tiled band from the floor, tile only.",
                        },
                        # Not "pattern": Gemini takes a property of that name for the regex
                        # keyword it rejects. Stored as walls[id].pattern.
                        "wall_pattern": {
                            # Plain object, no type arrays (Gemini); checked on our side.
                            "type": "object",
                            "description": (
                                "A composite wall: strips or panels of a second finish on "
                                "the base colour. type none for a plain wall."
                            ),
                            "properties": {
                                "type": {"type": "string", "enum": list(PATTERN_TYPES)},
                                "accent_color": {"type": "string", "description": "#RRGGBB"},
                                "accent_kind": {"type": "string", "enum": list(ACCENT_KINDS)},
                                "accent_width_m": {
                                    "type": "number",
                                    "description": "Width of one strip in metres, stripes only.",
                                },
                                "spacing_m": {
                                    "type": "number",
                                    "description": (
                                        "Stripes: metres from one strip's centre to the "
                                        "next. Panels: width of one panel."
                                    ),
                                },
                                "orientation": {"type": "string", "enum": list(ORIENTATIONS)},
                                "second_color": {
                                    "type": "string",
                                    "description": "#RRGGBB, diagonal only: a second stripe colour "
                                                   "alternating with accent_color.",
                                },
                                "angle_deg": {
                                    "type": "number",
                                    "description": "Diagonal only: the stripes' angle from the floor, "
                                                   "15 to 75; negative when they fall to the right.",
                                },
                                "band_top_m": {
                                    "type": "number",
                                    "description": "Chevron only: metres from the ceiling down to the "
                                                   "band's top edge (0 = at the ceiling).",
                                },
                                "band_height_m": {
                                    "type": "number",
                                    "description": "Chevron only: the band's height in metres.",
                                },
                                "points": {"type": "string", "enum": list(CHEVRON_POINTS),
                                           "description": "Chevron only: where the arrows point."},
                            },
                            "required": ["type"],
                        },
                        "mural": {
                            "type": "object",
                            "description": (
                                "A large painted picture, portrait or decal ON the wall surface "
                                "itself (not a framed picture, poster, screen or board). "
                                "present false when there is none."
                            ),
                            "properties": {
                                "present": {"type": "boolean"},
                                "x": {"type": "number",
                                      "description": "Left edge as a fraction 0-1 of the wall's length, "
                                                     "from the wall's left end as seen facing it."},
                                "y": {"type": "number",
                                      "description": "Top edge as a fraction 0-1 of the wall's height, "
                                                     "from the ceiling."},
                                "width": {"type": "number", "description": "Fraction 0-1 of the wall's length."},
                                "height": {"type": "number", "description": "Fraction 0-1 of the wall's height."},
                                "colors": {"type": "array", "items": {"type": "string"},
                                           "description": "Up to 4 main colours, #RRGGBB."},
                                "image_box": {
                                    "type": "object",
                                    "description": "Where the mural is in the image, fractions 0-1 of the image.",
                                    "properties": {
                                        "left": {"type": "number"}, "top": {"type": "number"},
                                        "right": {"type": "number"}, "bottom": {"type": "number"},
                                    },
                                    "required": ["left", "top", "right", "bottom"],
                                },
                            },
                            "required": ["present"],
                        },
                        "confidence": {"type": "number", "minimum": 0, "maximum": 1},
                    },
                    # wall_pattern and mural required: gpt-4o-mini tends to fill only the
                    # required fields, and the office's walnut stripes never came back (2026-12-11).
                    "required": ["image_index", "kind", "color", "wall_pattern", "mural",
                                 "confidence"],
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
            # Things RoomPlan has no category for (room_scan_extras). Top level: one call is one
            # wall in a scan, so every entry is on this call's wall.
            "objects": {
                "type": "array",
                "description": (
                    "Monitors, PC towers, air conditioners, projectors, whiteboards, TVs and "
                    "heating radiators on, against or in front of the wall in the images; empty "
                    "when there are none. "
                    "Group alike things: one entry for a row of monitors, with count."
                ),
                "items": {
                    "type": "object",
                    "properties": {
                        "type": {"type": "string", "enum": list(EQUIPMENT_TYPES)},
                        "count": {"type": "integer", "minimum": 1, "maximum": MAX_COUNT},
                        "mount": {"type": "string", "enum": list(MOUNTS),
                                  "description": "wall: hung on the wall; desk: standing on a desk; "
                                                 "floor: on the floor; ceiling: hung from the ceiling."},
                        "x": {"type": "number",
                              "description": "Centre as a fraction 0-1 of the wall's length, from "
                                             "the wall's left end as seen facing it."},
                        "spread": {"type": "number",
                                   "description": "Fraction 0-1 of the wall's length a group spans."},
                        "height_m": {"type": "number",
                                     "description": "Wall items: the bottom edge above the floor, metres."},
                        "off_wall_m": {"type": "number",
                                       "description": "Desk and floor items: metres out from the wall "
                                                      "to the group (0 = against the wall)."},
                        "confidence": {"type": "number", "minimum": 0, "maximum": 1},
                    },
                    "required": ["type", "count", "mount", "x", "confidence"],
                },
            },
            # The ceiling frame looks straight up and sees one or two spots; a wall frame sees the
            # ceiling's strip over that wall (office 24fffda9: 1 counted, 9+ there).
            "ceiling_spots": {
                "type": "integer", "minimum": 0, "maximum": MAX_SPOTS,
                "description": "Small round recessed spot lights on the ceiling in the images.",
            },
            # Asked outright: listed among the objects the radiator under the office's window was
            # missed even on the owner's clear photo (gpt-4o-mini, 2026-12-19).
            "radiator_under_window": {
                "type": "boolean",
                "description": "A heating radiator on the wall below a window in the images.",
            },
            "chairs": {
                "type": "string", "enum": list(CHAIR_KINDS),
                "description": "The chairs seen: office (swivel, on castors), visitor (fixed legs "
                               "or a sled base, at desks), dining, or none.",
            },
        },
        # objects and chairs required for the same reason as wall_pattern (gpt-4o-mini).
        "required": ["walls", "objects", "chairs", "ceiling_spots", "radiator_under_window"],
    },
}

_FLOOR_SCHEMA: dict = FINISH_TOOL["input_schema"]["properties"]["floor"]

SURFACES_TOOL: dict = {
    "name": "report_surfaces",
    "description": (
        "Report the room's CURRENT (existing, old) floor and ceiling finish as seen in "
        "the images, each labelled floor or ceiling. Colours are #RRGGBB. Leave a "
        "surface out when no image shows it."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "floor": _FLOOR_SCHEMA,
            "ceiling": {
                "type": "object",
                "properties": {
                    "kind": {"type": "string", "enum": list(CEILING_KINDS)},
                    "color": {"type": "string", "description": "#RRGGBB"},
                    # Required: gpt-4o-mini fills the required fields only (see wall_pattern).
                    "tiered": {"type": "boolean",
                               "description": "Two-level ceiling: a lowered plasterboard box or "
                                              "border along the walls with its own vertical "
                                              "face, the middle higher. A thin cornice or "
                                              "moulding where a flat ceiling meets the wall is "
                                              "not a second level."},
                    # Asked as a number so a dark cornice is not called a second level on a
                    # yes/no guess (office daa356c3, 2026-12-19: tiered on one up-frame).
                    "step_cm": {"type": "number", "minimum": 0, "maximum": 60,
                                "description": "Depth of the vertical step between the two "
                                               "levels in cm; 0 for one flat level."},
                    "confidence": {"type": "number", "minimum": 0, "maximum": 1},
                },
                "required": ["kind", "color", "tiered", "step_cm", "confidence"],
            },
            "lights": {
                "type": "object",
                "description": "Ceiling lights in the images; 0 when none.",
                "properties": {
                    "chandeliers": {"type": "integer", "minimum": 0, "maximum": MAX_CHANDELIERS},
                    "spots": {"type": "integer", "minimum": 0, "maximum": MAX_SPOTS,
                              "description": "Small round recessed spot lights (downlights)."},
                    # One ceiling frame shows a part of the ceiling (office daa356c3: 4 of 9+).
                    # How far apart the spots are and whether they cover the ceiling give the rest.
                    "spot_grid": {"type": "boolean",
                                  "description": "The spots are spread in a regular grid over "
                                                 "the whole ceiling, not a line or a few in "
                                                 "one place."},
                    "spot_spacing_m": {"type": "number", "minimum": 0, "maximum": 5,
                                       "description": "Distance between neighbouring spots, "
                                                      "metres; 0 with fewer than two."},
                },
                "required": ["chandeliers", "spots", "spot_grid", "spot_spacing_m"],
            },
            # A ceiling projector hangs in the room's middle, out of the wall frames; the
            # ceiling frame is where it shows (computer classroom ac3dbc02, 2026-12-12).
            "projectors": {
                "type": "integer", "minimum": 0, "maximum": 2,
                "description": "Projectors hanging from the ceiling in the images; 0 when none.",
            },
        },
        "required": ["projectors", "lights"],
    },
}


class FinishAnswerError(ValueError):
    """The model's answer is unusable (no tool input, or neither walls nor floor)."""


# ── parsing ───────────────────────────────────────────────────────────────
def _is_hex(v: object) -> bool:
    return isinstance(v, str) and bool(_HEX.match(v))


def _hex(v: object) -> str | None:
    """A colour as ``#RRGGBB``: accepts a missing ``#``, ``#RGB`` and a trailing alpha
    (``#RRGGBBAA``); ``None`` for anything else (names like "brown")."""
    if not isinstance(v, str):
        return None
    h = v.strip().lstrip("#")
    if not re.fullmatch(r"[0-9A-Fa-f]+", h or "-"):
        return None
    if len(h) == 3:
        return "#" + "".join(c * 2 for c in h).upper()
    if len(h) in (6, 8):
        return "#" + h[:6]
    return None


def _confidence(v: object) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        return 0.0
    return max(0.0, min(1.0, float(v)))


def _number(v: object) -> float | None:
    """A finite number, also from a string like "0.6" or "0.6 m"; ``None`` otherwise."""
    if isinstance(v, bool):
        return None
    if isinstance(v, str):
        m = re.match(r"^\s*(-?\d+(?:\.\d+)?)", v)
        v = float(m.group(1)) if m else None
    if not isinstance(v, (int, float)) or not math.isfinite(v):
        return None
    return float(v)


def _metres(v: object, lo: float, hi: float) -> float | None:
    """A length in metres within [lo, hi], rounded to 1 cm; ``None`` when not a usable number."""
    n = _number(v)
    return round(n, 2) if n is not None and lo <= n <= hi else None


def _clamped_metres(v: object, lo: float, hi: float) -> float | None:
    """A positive length clamped into [lo, hi], rounded to 1 cm; ``None`` when not a number."""
    n = _number(v)
    if n is None or n <= 0:
        return None
    return round(max(lo, min(hi, n)), 2)


#: What the model writes for the two pattern types besides the enum (case ignored).
_PATTERN_ALIASES = {
    "stripes": "stripes", "stripe": "stripes", "strips": "stripes", "strip": "stripes",
    "slats": "stripes", "lines": "stripes", "battens": "stripes",
    "panels": "panels", "panel": "panels", "paneling": "panels", "panelling": "panels",
    "diagonal": "diagonal", "diagonals": "diagonal", "diagonal_stripes": "diagonal",
    "slanted": "diagonal",
    "chevron": "chevron", "chevrons": "chevron", "zigzag": "chevron", "arrows": "chevron",
}
#: An accent colour the model left out or named in words, by what the accent is.
_ACCENT_DEFAULT = {"wood": "#7A5230", "stone": "#8C8C88"}
_STRIPE_SPACING_DEFAULT = 0.6  # m, centre to centre
_STRIPE_WIDTH_DEFAULT = 0.15  # m
_PANEL_WIDTH_DEFAULT = 1.2  # m
_DIAGONAL_ANGLE_DEFAULT = 45.0
_BAND_H_DEFAULT = 0.4  # m


def _darker(color: str, f: float = 0.65) -> str:
    r, g, b = (int(color[i:i + 2], 16) for i in (1, 3, 5))
    return "#{:02X}{:02X}{:02X}".format(*(round(c * f) for c in (r, g, b)))


def _parse_pattern(p: object, base_color: str) -> dict | None:
    """A wall's pattern, or ``None`` for a plain wall or an unknown type.

    Lenient since the office re-scan of 2026-12-11 (4 patterns given, 2 kept): a sane
    answer with a field missing or out of range is filled in rather than dropped —
    a missing accent colour comes from the accent kind (or a darker base), a missing
    spacing or strip width gets a default, lengths are clamped, and a strip width
    ≥ its spacing is read as width + gap.
    """
    if not isinstance(p, dict) or not isinstance(p.get("type"), str):
        return None
    kind = _PATTERN_ALIASES.get(p["type"].strip().lower())
    if kind is None:
        return None
    accent_kind = p["accent_kind"] if p.get("accent_kind") in ACCENT_KINDS else "other"
    accent = _distinct_accent(base_color, _hex(p.get("accent_color")),
                              _ACCENT_DEFAULT.get(accent_kind), _darker(base_color))
    if accent is None:
        return None
    out: dict = {"type": kind, "accent_color": accent, "accent_kind": accent_kind}
    if kind == "chevron":
        return _parse_chevron(p, out)
    spacing = _clamped_metres(p.get("spacing_m"), _SPACING_MIN, _SPACING_MAX)
    if kind in ("stripes", "diagonal"):
        width = _clamped_metres(p.get("accent_width_m"), _ACCENT_W_MIN, _SPACING_MAX)
        if spacing is None:
            spacing = max(_STRIPE_SPACING_DEFAULT, round(3 * width, 2)) if width else _STRIPE_SPACING_DEFAULT
            spacing = min(spacing, _SPACING_MAX)
        if width is None:
            width = round(min(_STRIPE_WIDTH_DEFAULT, spacing * 0.4), 2)
        if width >= spacing:
            spacing = round(min(_SPACING_MAX, width + spacing), 2)
        if width >= spacing:
            return None
        out["accent_width_m"] = width
    elif spacing is None:
        spacing = _PANEL_WIDTH_DEFAULT
    out["spacing_m"] = spacing
    if kind == "diagonal":
        out["angle_deg"] = _angle(p.get("angle_deg"))
        second = _hex(p.get("second_color"))
        # Two stripes a period: the second one must fit beside the first.
        if second and second.upper() != accent.upper() and 2 * out["accent_width_m"] < spacing:
            out["second_color"] = second
        return out
    out["orientation"] = p["orientation"] if p.get("orientation") in ORIENTATIONS else "vertical"
    return out


#: An accent this close to the base colour (RGB distance) can't be seen: the window wall of
#: classroom 28b77c10 (2026-12-12) came back black with a black chevron band.
_ACCENT_MIN_DIST = 48.0


def _distinct_accent(base: str, *candidates: str | None) -> str | None:
    """The first candidate accent that stands out from *base*; ``None`` when none does (the
    pattern is then dropped: an invisible pattern only hides a frame that saw it)."""
    for c in candidates:
        if c and _rgb_distance(c, base) >= _ACCENT_MIN_DIST:
            return c
    return None


def _angle(v: object) -> float:
    """A diagonal's angle: its size clamped into 15–75°, its sign kept; 45° when missing."""
    n = _number(v)
    if n is None or n == 0:
        return _DIAGONAL_ANGLE_DEFAULT
    n = max(-90.0, min(90.0, n))
    return round(math.copysign(max(_ANGLE_MIN, min(_ANGLE_MAX, abs(n))), n), 1)


def _parse_chevron(p: dict, out: dict) -> dict:
    """A chevron band: its height (default 0.4 m), how far below the ceiling it starts,
    the arrow period (default the band's height) and where the arrows point."""
    height = _clamped_metres(p.get("band_height_m"), _BAND_H_MIN, _BAND_H_MAX) or _BAND_H_DEFAULT
    top = _number(p.get("band_top_m"))
    out["band_top_m"] = round(max(0.0, min(_BAND_TOP_MAX, top)), 2) if top is not None else 0.0
    out["band_height_m"] = height
    out["spacing_m"] = _clamped_metres(p.get("spacing_m"), _SPACING_MIN, _SPACING_MAX) or height
    out["points"] = p["points"] if p.get("points") in CHEVRON_POINTS else "right"
    return out


def _fraction(v: object) -> float | None:
    n = _number(v)
    return n if n is not None and 0.0 <= n <= 1.0 else None


def _parse_mural(m: object, n_images: int, image_index: int) -> dict | None:
    """A mural on the wall, or ``None`` when absent or unusable.

    Kept: where it is on the wall (x, y from the left end and the ceiling, width, height,
    all fractions, clipped to the wall), up to 4 main colours and — when the model gave a
    sane box — where it is in the frame, for the crop (``_box`` and ``_image_index``, both
    private: :func:`analyze_finish` turns them into the stored image and drops them).
    """
    if not isinstance(m, dict) or m.get("present") is not True:
        return None
    x, y = _fraction(m.get("x")), _fraction(m.get("y"))
    w, h = _fraction(m.get("width")), _fraction(m.get("height"))
    box = m.get("image_box")
    b = ([_fraction(box.get(k)) for k in ("left", "top", "right", "bottom")]
         if isinstance(box, dict) else [None] * 4)
    sane_box = None not in b and b[2] - b[0] >= _MURAL_MIN and b[3] - b[1] >= _MURAL_MIN
    if w is None and h is None:
        # gpt-4o-mini fills the required fields only: "present": true and nothing else lost
        # the classroom portrait (ac3dbc02, 2026-12-12). The box in the frame, else a typical
        # portrait's size, stands in for the size on the wall; the Studio lets the owner move it.
        if sane_box:
            w, h = b[2] - b[0], b[3] - b[1]
            x = b[0] if x is None else x
            y = b[1] if y is None else y
        else:
            w, h = _MURAL_DEFAULT_W, _MURAL_DEFAULT_H
    if w is None or h is None or w < _MURAL_MIN or h < _MURAL_MIN:
        return None
    x = min(x if x is not None else (1 - w) / 2, 1 - w)
    y = min(y if y is not None else (1 - h) / 2, 1 - h)
    colours: list[str] = []
    raw = m.get("colors")
    for c in raw if isinstance(raw, list) else []:
        hx = _hex(c)
        if hx and hx not in colours:
            colours.append(hx)
        if len(colours) == _MURAL_COLOURS:
            break
    out: dict = {"x": round(x, 3), "y": round(y, 3), "width": round(w, 3),
                 "height": round(h, 3), "colors": colours}
    if sane_box and 0 <= image_index < n_images:
        out["_box"] = [round(v, 4) for v in b]
        out["_image_index"] = image_index
    return out


def _parse_wall(e: object, n_images: int) -> dict | None:
    if not isinstance(e, dict):
        return None
    idx = e.get("image_index")
    if isinstance(idx, bool) or not isinstance(idx, int) or not 0 <= idx < n_images:
        return None
    kind = e.get("kind")
    color = _hex(e.get("color"))
    if kind not in WALL_KINDS or color is None:
        return None
    out: dict = {"image_index": idx, "kind": kind, "color": color}
    if kind in ("oboy", "decor_plaster") and _hex(e.get("accent_color")):
        out["accent_color"] = _hex(e["accent_color"])
    if kind == "tile":
        h = e.get("tile_height_mm")
        if (not isinstance(h, bool) and isinstance(h, int)
                and _TILE_H_MIN <= h < _TILE_H_MAX):
            out["tile_height_mm"] = h
    pattern = _parse_pattern(e.get("wall_pattern"), color)
    if pattern is not None:
        out["pattern"] = pattern
        if kind == "oboy" and _painted_pattern(pattern):
            # Broad stripes, a slant or arrows are paint: the classroom's blue wall with
            # yellow and black stripes came back as wallpaper (ac3dbc02, 2026-12-12), and the
            # Studio draws no pattern on wallpaper.
            out["kind"] = "paint"
            out.pop("accent_color", None)
    mural = _parse_mural(e.get("mural"), n_images, idx)
    if mural is not None:
        out["mural"] = mural
    out["confidence"] = _confidence(e.get("confidence"))
    return out


#: Printed wallpaper stripes repeat closer than this (m, centre to centre); wider are painted.
_PAINTED_STRIPE_MIN_SPACING = 0.3


def _painted_pattern(p: dict) -> bool:
    """Whether a pattern can't be printed wallpaper: a diagonal, a chevron band, panels, or
    stripes at least :data:`_PAINTED_STRIPE_MIN_SPACING` apart."""
    if p["type"] == "stripes":
        return p.get("spacing_m", 0.0) >= _PAINTED_STRIPE_MIN_SPACING
    return True


def _parse_floor(f: object) -> dict | None:
    if not isinstance(f, dict):
        return None
    if f.get("type") not in FLOOR_TYPES or not _is_hex(f.get("color")):
        return None
    return {"type": f["type"], "color": f["color"],
            "confidence": _confidence(f.get("confidence"))}


def _parse_ceiling(c: object) -> dict | None:
    if not isinstance(c, dict):
        return None
    if c.get("kind") not in CEILING_KINDS or not _is_hex(c.get("color")):
        return None
    out: dict = {"kind": c["kind"], "color": c["color"]}
    if isinstance(c.get("tiered"), bool):
        out["tiered"] = c["tiered"]
        step = c.get("step_cm")
        if c["tiered"] and not isinstance(step, bool) and isinstance(step, (int, float)) \
                and math.isfinite(step) and step < MIN_TIER_STEP_CM:
            # «Two levels» with no step between them: a cornice (office daa356c3).
            out["tiered"] = False
    out["confidence"] = _confidence(c.get("confidence"))
    return out


def parse_surface_answer(tool_input: dict) -> tuple[dict | None, dict | None]:
    """Validate a ``report_surfaces`` tool input: ``(floor, ceiling)``, each or ``None``."""
    if not isinstance(tool_input, dict):
        raise FinishAnswerError("surface answer is not an object")
    return _parse_floor(tool_input.get("floor")), _parse_ceiling(tool_input.get("ceiling"))


def parse_projectors(tool_input: object) -> int:
    """How many ceiling projectors a ``report_surfaces`` answer counted (0-2; 0 for junk)."""
    n = tool_input.get("projectors") if isinstance(tool_input, dict) else None
    if isinstance(n, bool) or not isinstance(n, (int, float)) or not math.isfinite(n):
        return 0
    return max(0, min(2, int(round(n))))


def _count(v: object, hi: int) -> int:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        return 0
    return max(0, min(hi, int(round(v))))


def parse_ceiling_spots(tool_input: object) -> int:
    """The spots a ``report_finish`` (wall) answer counted on the ceiling; 0 for none or junk."""
    return _count(tool_input.get("ceiling_spots") if isinstance(tool_input, dict) else None, MAX_SPOTS)


#: A radiator from the yes/no answer alone, where the wall's window is (equipment_boxes centres it).
RADIATOR_ANSWER_CONFIDENCE = 0.6


def radiator_from_answer(tool_input: object, objects: list[dict], wall_id: str,
                         geometry: dict | None) -> list[dict]:
    """*objects* with a radiator added when the wall call said one is under a window, the wall has a
    window in *geometry* and no radiator is listed yet."""
    if not (isinstance(tool_input, dict) and tool_input.get("radiator_under_window") is True):
        return objects
    if any(o.get("type") == "radiator" for o in objects):
        return objects
    walls = (geometry or {}).get("walls") if isinstance(geometry, dict) else None
    wall = next((w for w in walls or [] if isinstance(w, dict) and str(w.get("id")) == wall_id), None)
    if not any(isinstance(e, dict) and e.get("type") == "deraza" for e in (wall or {}).get("elements") or []):
        return objects
    return [*objects, {"type": "radiator", "count": 1, "mount": "wall", "x": 0.5,
                       "confidence": RADIATOR_ANSWER_CONFIDENCE}]


def floor_area(geometry: object) -> float | None:
    """The room's floor area (m²) from its ``vertices``; None without three of them."""
    verts = geometry.get("vertices") if isinstance(geometry, dict) else None
    pts = [(float(v[0]), float(v[1])) for v in verts or []
           if isinstance(v, (list, tuple)) and len(v) >= 2
           and all(isinstance(c, (int, float)) and not isinstance(c, bool) for c in v[:2])]
    if len(pts) < 3:
        return None
    a = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
            for i in range(len(pts)))
    return abs(a) / 2 or None


def parse_spot_spacing(tool_input: object) -> float | None:
    """The spacing (m) of the spot grid a ``report_surfaces`` answer saw over the whole ceiling;
    None for no grid, no spacing or junk."""
    lights = tool_input.get("lights") if isinstance(tool_input, dict) else None
    if not isinstance(lights, dict) or lights.get("spot_grid") is not True:
        return None
    v = lights.get("spot_spacing_m")
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v <= 0:
        return None
    return float(v)


def merge_lights(ceiling: dict | None, wall_spots: list[int], spacing: float | None = None,
                 area: float | None = None) -> dict | None:
    """The ceiling call's count with the spots raised to the most any wall call saw (each wall
    frame shows part of the ceiling; the same spots are seen from several walls, so no sum), and
    to the grid's count when the ceiling call saw the spots in a grid with *spacing* m between
    them over a room of *area* m² (:data:`SPOT_SPACING_MIN_M`)."""
    spots = max([*wall_spots, (ceiling or {}).get("spots", 0)], default=0)
    if spacing and area and spots >= SPOT_GRID_MIN_SEEN:
        s = max(SPOT_SPACING_MIN_M, min(spacing, SPOT_SPACING_MAX_M))
        spots = max(spots, min(MAX_SPOTS, int(round(area / (s * s)))))
    out = {"chandeliers": (ceiling or {}).get("chandeliers", 0), "spots": spots}
    return out if any(out.values()) else None


def parse_lights(tool_input: object) -> dict | None:
    """``{"chandeliers": n, "spots": n}`` a ``report_surfaces`` answer counted; ``None`` when it
    gave none or junk, or counted nothing."""
    lights = tool_input.get("lights") if isinstance(tool_input, dict) else None
    if not isinstance(lights, dict):
        return None
    out = {"chandeliers": _count(lights.get("chandeliers"), MAX_CHANDELIERS),
           "spots": _count(lights.get("spots"), MAX_SPOTS)}
    return out if any(out.values()) else None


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


#: A captured wall shorter than this (m) is a sliver at a corner: its frame shows the two
#: walls beside it, so it is mapped to none and its frames are not sent (ac3dbc02 had a
#: 13 cm piece mapped onto the 6.7 m wall next to it).
MIN_FRAME_WALL_M = 0.5


def captured_wall_ids(raw: dict, geometry: dict) -> list[str | None]:
    """For each ``raw["captured"]["walls"][i]``, the Studio wall id it lies on.

    Re-runs the converter's own corner pipeline on the stored dumps to recover
    the origin shift, then picks the nearest Studio edge to the wall's centre.
    The dumps are rounded to 0.1 mm, so the recomputed origin may be off by
    millimetres — irrelevant for nearest-edge picking. ``None`` for an entry
    that can't be read or mapped, or shorter than :data:`MIN_FRAME_WALL_M`; ``[]`` when
    there are no captured walls.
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
        if s is None or s.dimensions.x < MIN_FRAME_WALL_M:
            out.append(None)
            continue
        hit = _nearest_wall(corners, _sub(_world_to_plane(s.transform), origin))
        if hit is None or hit[0] >= len(studio_walls):
            out.append(None)
            continue
        out.append(str(studio_walls[hit[0]]["id"]))
    return out


def merge_walls(per_image: list[tuple[str, dict]]) -> dict[str, dict]:
    """Several results on one wall id → keep the one with the higher confidence.

    A pattern seen on any frame of the wall is kept even when a more confident frame
    saw it plain (a close-up between two strips looks plain): the most confident
    pattern goes onto the winner when it has none. A mural likewise (the other frame
    may show the wall's other half), whatever the winner's kind.
    """
    merged: dict[str, dict] = {}
    patterned: dict[str, dict] = {}
    with_mural: dict[str, dict] = {}
    for wid, res in per_image:
        cur = merged.get(wid)
        if cur is None or res.get("confidence", 0.0) > cur.get("confidence", 0.0):
            merged[wid] = res
        for key, best_of in (("pattern", patterned), ("mural", with_mural)):
            if key in res:
                best = best_of.get(wid)
                if best is None or res.get("confidence", 0.0) > best.get("confidence", 0.0):
                    best_of[wid] = res
    for wid, src in patterned.items():
        if "pattern" not in merged[wid] and merged[wid].get("kind") in _PATTERN_WALL_KINDS:
            merged[wid] = {**merged[wid], "pattern": src["pattern"]}
    for wid, src in with_mural.items():
        if "mural" not in merged[wid]:
            merged[wid] = {**merged[wid], "mural": src["mural"]}
    return merged


#: Walls the Studio draws a pattern on (a tile or wallpaper wall never shows one).
_PATTERN_WALL_KINDS = ("paint", "panel", "other")
#: Only a repeating pattern is copied across the room: a diagonal, a chevron band over a
#: window or a mural is one wall's decor.
_INFER_PATTERN_TYPES = ("stripes", "panels")
#: Inferring a pattern onto the opposite wall (office re-scan 2026-12-11: wall 7 lost the
#: walnut strips that its twin, wall 1, kept): only from a pattern the model was sure of,
#: onto a wall that is parallel (≤ 10°), faces it across the room, overlaps it along its
#: length by ≥ 60 % of the shorter of the two, is ≥ 1.5 m long, has a photo of its own
#: (so its kind and colour are known) and the same base colour within this RGB distance.
_INFER_MIN_CONF = FINISH_CONFIDENCE_MIN
_INFER_MAX_ANGLE = math.radians(10)
_INFER_MIN_OVERLAP = 0.6
_INFER_MIN_LEN = 1.5
_INFER_MAX_COLOUR_DIST = 30.0


def _rgb_distance(a: str, b: str) -> float:
    ca = [int(a[i:i + 2], 16) for i in (1, 3, 5)]
    cb = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
    return math.dist(ca, cb)


def _studio_edges(geometry: dict) -> dict[str, tuple[tuple[float, float], tuple[float, float]]]:
    """Studio wall id → its two ends: ``walls[i]`` runs from ``vertices[i]`` to ``vertices[i+1]``."""
    verts = geometry.get("vertices") if isinstance(geometry, dict) else None
    walls = geometry.get("walls") if isinstance(geometry, dict) else None
    if not isinstance(verts, list) or not isinstance(walls, list) or len(verts) < 3:
        return {}
    try:
        pts = [(float(v[0]), float(v[1])) for v in verts]
    except (TypeError, ValueError, IndexError):
        return {}
    out = {}
    for i, w in enumerate(walls[:len(pts)]):
        if isinstance(w, dict) and w.get("id") is not None:
            out[str(w["id"])] = (pts[i], pts[(i + 1) % len(pts)])
    return out


def _faces_across(a, b) -> bool:
    """Whether edge *b* is parallel to *a*, long enough and overlaps it along its length."""
    (ax, ay), (bx, by) = a
    dx, dy = bx - ax, by - ay
    la = math.hypot(dx, dy)
    (cx, cy), (ex, ey) = b
    lb = math.hypot(ex - cx, ey - cy)
    if la < _INFER_MIN_LEN or lb < _INFER_MIN_LEN:
        return False
    cos = abs(dx * (ex - cx) + dy * (ey - cy)) / (la * lb)
    if cos < math.cos(_INFER_MAX_ANGLE):
        return False
    ux, uy = dx / la, dy / la
    t1 = (cx - ax) * ux + (cy - ay) * uy
    t2 = (ex - ax) * ux + (ey - ay) * uy
    overlap = min(la, max(t1, t2)) - max(0.0, min(t1, t2))
    # Not the same line (a wall split in two is not "opposite").
    gap = abs((cx - ax) * -uy + (cy - ay) * ux)
    return gap > 0.5 and overlap >= _INFER_MIN_OVERLAP * min(la, lb)


def infer_opposite_patterns(walls: dict[str, dict], geometry: dict) -> dict[str, dict]:
    """Copy a confident pattern onto the opposite parallel wall when that wall has a
    photo, no pattern of its own, a kind that shows one and the same base colour.

    The copy carries ``"inferred": True`` (the Studio reads only the pattern fields it
    knows). The source walls and anything that does not qualify are returned unchanged.
    """
    edges = _studio_edges(geometry)
    if not edges:
        return walls
    out = dict(walls)
    # A window wall's frames show the window and its curtains, not the wall: a pattern is never
    # guessed onto it (office 24fffda9, 2026-12-19: the flag wall's end slats landed on it).
    windowed = {str(w.get("id")) for w in (geometry.get("walls") or []) if isinstance(w, dict)
                and any(isinstance(e, dict) and e.get("type") == "deraza" for e in w.get("elements") or [])}
    for src_id, src in walls.items():
        p = src.get("pattern")
        if (not p or p.get("inferred") or src.get("confidence", 0.0) < _INFER_MIN_CONF
                or p.get("type") not in _INFER_PATTERN_TYPES or src_id not in edges):
            continue
        for dst_id, dst in walls.items():
            if (dst_id == src_id or dst_id not in edges or "pattern" in out[dst_id] or dst_id in windowed
                    or dst.get("kind") not in _PATTERN_WALL_KINDS
                    or not _is_hex(dst.get("color")) or not _is_hex(src.get("color"))
                    or _rgb_distance(src["color"], dst["color"]) > _INFER_MAX_COLOUR_DIST
                    or not _faces_across(edges[src_id], edges[dst_id])):
                continue
            out[dst_id] = {**dst, "pattern": {**p, "inferred": True}}
    return out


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
    "These {n} images show one room. Each image is preceded by its label "
    "\"Image <i> of {n}\". Report the room's CURRENT (existing, old) finish by calling "
    "report_finish. Return exactly {n} wall entries, one for EVERY image_index from 0 "
    "to {last}, even when two images show the same wall or look alike.{context}\n"
    "1. Finish: the kind (paint, wallpaper -> oboy, ceramic tile, decorative wall panels -> "
    "panel, decorative plaster -> decor_plaster, or other), the dominant "
    "colour as #RRGGBB, for wallpaper or decorative plaster the accent (pattern) colour, and "
    "for tile the height "
    "in mm where the tile stops if it stops below the ceiling. Wallpaper (oboy) is printed "
    "paper with a small repeating motif or thin printed stripes; broad painted stripes, "
    "slanted bands and arrows are paint with a wall_pattern. Tile or wallpaper: real ceramic "
    "tile is a grid of separate plates with grout joints (thin straight lines, usually every "
    "20-60 cm) and plate edges, often with a gloss break at each plate. Marble-look wallpaper "
    "is one continuous surface whose veins run across the whole wall with no grout and no "
    "grid: that is oboy, not tile, even when it shines. With no grout lines you can see, do "
    "not report tile. In Uzbekistan living rooms and bedrooms very often have marble-look "
    "wallpaper or decorative plaster (venetian or textured, a continuous trowelled surface, "
    "often grey or beige with large irregular lighter silvery or pearly patches like clouds "
    "or stone, with no repeat and no seams: decor_plaster, not oboy); ceramic tile "
    "on walls is usual in the bathroom and kitchen. Offices and halls often have panel walls: "
    "large sheets (often stone-, concrete- or marble-look grey, or wood-look) with straight "
    "vertical joints every 0.5-1.2 m and no grout grid: panel, with the joints as wall_pattern "
    "panels, or wood slats over part of it as stripes. The dominant colour is the "
    "colour of the wall surface itself that covers the largest area of the wall: not the "
    "brightest highlight, a reflection, a lit spot or a shadow. On a striped wall it is the "
    "background the stripes run over, even when the stripes are brighter; a chevron band or "
    "slanted bands over part of the wall do not change it: it is the plain wall around them. "
    "When you pick "
    "the colour, ignore everything mounted on or standing in front of the wall: TVs, "
    "monitors and other screens, lights and lamps, windows, doors, pictures, furniture, "
    "decor and people (they still go into objects below). A dark wall stays dark even "
    "when bright objects hang on it.\n"
    "2. Pattern: if the wall is composite, add its wall_pattern: stripes when strips of a "
    "second finish (often wood or a darker paint) run over the base, with the strip colour, "
    "what it is, one strip's width and the distance from one strip's centre to the next in "
    "metres (use the wall height given above, or about 2.7 m, as the scale), and whether "
    "they run vertical or horizontal; panels when the wall is made of large panels with "
    "visible joints, with the joint colour and one panel's width; diagonal when wide "
    "stripes run at a slant, even over only part of the wall, with angle_deg from the "
    "floor (negative when they fall to the right) and, when they alternate two colours, "
    "second_color; chevron when a band of arrows or a zigzag runs along the wall (often "
    "above a window), with its colour, band_top_m below the ceiling, band_height_m and "
    "which way the arrows point. The colour above stays the base colour. Use "
    "wall_pattern type none for a plain wall.\n"
    "3. Mural: if a large picture or portrait is painted or printed straight onto the wall "
    "(often multicoloured pop art, no frame), set mural present with x, y, width and "
    "height as fractions of the wall, its main colours and its box in the image; present "
    "false otherwise.\n"
    "4. Objects: list EVERY monitor, PC tower, air conditioner (a white box high up near "
    "the ceiling), projector (hanging from the ceiling), whiteboard (a large white board, "
    "interactive or not), heating radiator (white ribbed metal sections on the wall low "
    "down, usually just below the window sill; report it even when a curtain or a chair hides "
    "most of it and only a few ribs show below the window) and TV visible anywhere in the images, on this wall or on the "
    "desks and floor in front of it, grouped by type with a count, where along the wall "
    "they are, how they are mounted and, for desks, how far out from the wall; for a row "
    "of monitors count every screen you can see. An empty list when there are none. Do "
    "not list laptops, pictures or windows.\n"
    "5. Radiator: set radiator_under_window true when a heating radiator is on the wall "
    "below a window in any image, even partly hidden by a curtain, a chair or a desk; false "
    "otherwise.\n"
    "6. Ceiling spots: in ceiling_spots, count the small round recessed spot lights "
    "(downlights) on the ceiling you can see in the images, the same light once; 0 when "
    "none.\n"
    "7. Chairs: which chairs the room has: office (swivel, on castors), visitor (four "
    "fixed legs or a sled base, standing at desks), dining, or none.\n"
    "8. Floor: the type (carpet, tile, laminate, parquet, linoleum or concrete) and colour "
    "only if the floor is clearly visible; leave floor out otherwise. Use a low "
    "confidence when unsure."
)
_SURFACES_PROMPT = (
    "These {n} images show the floor and the ceiling of one room. Each image is preceded "
    "by its label \"Image <i> of {n}, floor\" or \"Image <i> of {n}, ceiling\". Report "
    "the CURRENT (existing, old) finish by calling report_surfaces. Floor: the material "
    "(carpet: soft textile with no joints; tile: hard squares with grout lines; laminate "
    "or parquet: wooden planks or strips; linoleum: a smooth seamless sheet; concrete: bare "
    "or polished screed) and its dominant colour. Ceiling: the kind (plain: painted plaster "
    "or plasterboard; grid: a suspended grid of tiles or open cells; panels: slats, rack or "
    "cassette panels; stretch: a stretch film, often glossy; other) and the colour of the "
    "ceiling surface or grid itself. Set tiered true for a two-level ceiling, very common in "
    "Uzbekistan: a lowered plasterboard box or border runs along the walls, with its own "
    "vertical face (a step at least about 10 cm deep) where it meets the higher middle; tiered "
    "false for one flat level. A flat (often stretch) ceiling with only a thin cornice, "
    "moulding or skirting strip where it meets the walls is one level: tiered false, however "
    "dark that strip is. In step_cm give the depth of the step between the levels in cm (0 "
    "for one level). Report the colour that covers the largest area as "
    "#RRGGBB. Ignore lights and spot lights, lamps, vents, cables, furniture, rugs on "
    "a different floor, people, reflections and bright highlights; a dark ceiling stays "
    "dark around bright lights. Leave a surface out when no image shows it. Use a low "
    "confidence when unsure. In projectors, count the projectors hanging from the ceiling "
    "(0 when there are none). In lights, count the chandeliers (a large hanging or "
    "ceiling-mounted lamp, often with crystals) and the spot lights (small round recessed "
    "downlights, often in a row along the lowered border) you can see; 0 when none. "
    "Set spot_grid true when the spots are spread in a regular grid over the whole ceiling "
    "(rows and columns), false for a single line, a border or a few in one place, and give "
    "spot_spacing_m, the distance between two neighbouring spots in metres (the room's "
    "ceiling is about 2.7 m high; a spot is about 8-10 cm wide)."
)
_SYSTEM_SURFACES = "You read the existing floor and ceiling finish of a room from photos."
_SYSTEM = "You read the existing wall and floor finish of a room from photos."
_EXT = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic"}
#: OpenAI "low" detail: one 512 px pass, ~2.8k tokens an image in gpt-4o-mini instead of
#: ~25k for a 1280 px frame at "high". Enough for a wall's dominant colour and kind.
IMAGE_DETAIL = "low"
#: Floor and ceiling frames (≤ 2 each) go at "high": at 512 px a grey carpet, grey tile and
#: concrete look alike and a ceiling grid blurs into a flat colour. ~25.5k tokens a frame in
#: gpt-4o-mini, about $0.004; at most 4 frames, so ≤ ~$0.016 a scan on top of the walls.
SURFACE_IMAGE_DETAIL = "high"


def _max_tokens(n_images: int) -> int:
    """Room for one wall entry per image (~45 tokens, ~110 with a pattern, ~200 with a
    pattern and a mural) plus the floor."""
    return 300 + 220 * n_images + 150  # + objects and chairs (~20 tokens an entry)


def _request(encoded: list[tuple[str, str]], labels: list[str],
             prompt: str = _PROMPT, detail: str = IMAGE_DETAIL, context: str = "") -> list[dict]:
    n = len(encoded)
    blocks: list[dict] = [{"type": "text",
                           "text": prompt.format(n=n, last=n - 1, context=context)}]
    for i, ((data, media_type), label) in enumerate(zip(encoded, labels)):
        blocks.append({"type": "text", "text": f"Image {i} of {n}{label}:"})
        image: dict = {"type": "image", "source": {
            "type": "base64", "media_type": media_type, "data": data,
        }}
        if not vision_model().startswith("gemini"):  # OpenAI-only knob
            image["detail"] = detail
        blocks.append(image)
    return [{"role": "user", "content": blocks}]


async def _ask(encoded: list[tuple[str, str]], labels: list[str], context: str = ""):
    return await call_llm(
        model=vision_model(),
        system=_SYSTEM,
        messages=_request(encoded, labels, context=context),
        tools=[FINISH_TOOL],
        tool_choice="report_finish",
        max_tokens=_max_tokens(len(encoded)),
        max_retries=2,
        timeout=60,
    )


async def _ask_surfaces(encoded: list[tuple[str, str]], kinds: list[str]):
    return await call_llm(
        model=vision_model(),
        system=_SYSTEM_SURFACES,
        messages=_request(encoded, [f", {k}" for k in kinds],
                          prompt=_SURFACES_PROMPT, detail=SURFACE_IMAGE_DETAIL),
        tools=[SURFACES_TOOL],
        tool_choice="report_surfaces",
        max_tokens=400,  # + tiered, step and lights with their grid (~50 tokens)
        max_retries=2,
        timeout=60,
    )


def _tool_input(resp, name: str = "report_finish") -> dict:
    tool = next((b for b in resp.content
                 if isinstance(b, ToolUseBlock) and b.name == name), None)
    if tool is None:
        raise FinishAnswerError(f"model did not call {name}")
    return tool.input


def _patterns_given(tool_input: object) -> int:
    """How many wall entries the model gave a non-plain ``wall_pattern`` (for the log)."""
    walls = tool_input.get("walls") if isinstance(tool_input, dict) else None
    if not isinstance(walls, list):
        return 0
    return sum(1 for e in walls if isinstance(e, dict) and isinstance(e.get("wall_pattern"), dict)
               and e["wall_pattern"].get("type") not in (None, "none"))


def _type_counts(objects: object) -> dict[str, int]:
    """``{type: entries}`` of an objects list (raw or parsed), for the log."""
    out: dict[str, int] = {}
    for o in objects if isinstance(objects, list) else []:
        t = o.get("type") if isinstance(o, dict) else None
        if isinstance(t, str):
            out[t[:20]] = out.get(t[:20], 0) + 1
    return out


def _murals_given(tool_input: object) -> int:
    """How many wall entries said a mural is present (before parsing), for the log."""
    walls = tool_input.get("walls") if isinstance(tool_input, dict) else None
    return sum(1 for e in walls if isinstance(e, dict) and isinstance(e.get("mural"), dict)
               and e["mural"].get("present") is True) if isinstance(walls, list) else 0


#: A projector counted on the ceiling frames: below a wall's own sighting (usually ≥ 0.7).
CEILING_PROJECTOR_CONFIDENCE = 0.6

#: A mural crop's longest side in px, and a margin around the model's box (its boxes run tight).
MURAL_CROP_MAX_PX = 768
_MURAL_CROP_PAD = 0.02


def crop_mural(data: bytes, box: list[float]) -> bytes | None:
    """The part of a frame inside *box* (``[left, top, right, bottom]`` fractions), padded a
    little, upright, at most :data:`MURAL_CROP_MAX_PX` a side, as JPEG; ``None`` when the
    image can't be read or the box is empty."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    try:
        with Image.open(io.BytesIO(data)) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            w, h = im.size
            left, top, right, bottom = box
            if right <= left or bottom <= top:
                return None
            pad = _MURAL_CROP_PAD
            rect = (max(0, round((left - pad) * w)), max(0, round((top - pad) * h)),
                    min(w, round((right + pad) * w)), min(h, round((bottom + pad) * h)))
            if rect[2] - rect[0] < 8 or rect[3] - rect[1] < 8:
                return None
            crop = im.crop(rect)
            crop.thumbnail((MURAL_CROP_MAX_PX, MURAL_CROP_MAX_PX))
            out = io.BytesIO()
            crop.save(out, "JPEG", quality=85)
            return out.getvalue()
    except (UnidentifiedImageError, OSError, ValueError):
        return None


# ── backlit frames ────────────────────────────────────────────────────────
# Facing a window the phone exposes for the daylight and the wall around it comes out far
# darker than it is: classroom 28b77c10 (2026-12-12) had its yellow window wall (windows over
# 46 % of it) come back #000000 with a #000000 chevron band. Measured here, free (no AI call).
#: A pixel at or above this grey level is blown out (a window, a lamp).
_BLOWN_PX = 235
#: A frame is backlit when at least this share of it is blown out ...
_BACKLIT_BLOWN_SHARE = 0.10
#: ... and the median grey of the rest is below this (the wall underexposed).
_BACKLIT_REST_MEDIAN = 100
#: A backlit frame is brightened (linear gain, at most _LIFT_MAX) so the rest's median
#: reaches this grey level; the window, already white, stays white.
_LIFT_TARGET = 125
_LIFT_MAX = 1.8
_LIFT_MIN = 1.15
#: A wall answer this dark (luminance 0…1) from a backlit frame or a wall mostly window,
#: or this light from a backlit frame, is kept below FINISH_CONFIDENCE_MIN: the Studio then
#: shows it unticked instead of painting the wall black. Another frame of the wall wins.
_DARK_LUM = 0.12
_LIGHT_LUM = 0.94
_WINDOW_WALL_SHARE = 0.3
EXTREME_CONFIDENCE = 0.45


def frame_light(data: bytes) -> tuple[bool, float]:
    """``(backlit, gain)`` of a frame: whether a bright window has left the rest of it
    underexposed, and the gain that brings the rest back (1.0 when not backlit or unreadable)."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    try:
        with Image.open(io.BytesIO(data)) as im:
            im = ImageOps.exif_transpose(im).convert("L")
            im.thumbnail((160, 160))
            hist = im.histogram()
    except (UnidentifiedImageError, OSError, ValueError):
        return False, 1.0
    total = sum(hist)
    rest = hist[:_BLOWN_PX]
    n_rest = sum(rest)
    if not total or not n_rest or (total - n_rest) / total < _BACKLIT_BLOWN_SHARE:
        return False, 1.0
    acc, median = 0, 0
    for level, count in enumerate(rest):
        acc += count
        if acc * 2 >= n_rest:
            median = level
            break
    if median >= _BACKLIT_REST_MEDIAN:
        return False, 1.0
    return True, min(_LIFT_MAX, _LIFT_TARGET / max(median, 1))


def relight(data: bytes, media_type: str) -> tuple[bytes, str, bool]:
    """A wall frame as sent to the model: a backlit one brightened (as JPEG). Returns
    ``(bytes, media type, backlit)``; anything unreadable goes as it came."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    backlit, gain = frame_light(data)
    if not backlit or gain < _LIFT_MIN:
        return data, media_type, backlit
    try:
        with Image.open(io.BytesIO(data)) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            lut = [min(255, round(v * gain)) for v in range(256)]
            out = io.BytesIO()
            im.point(lut * 3).save(out, "JPEG", quality=90)
            return out.getvalue(), "image/jpeg", True
    except (UnidentifiedImageError, OSError, ValueError):
        return data, media_type, True


def _luminance(color: str) -> float:
    r, g, b = (int(color[i:i + 2], 16) for i in (1, 3, 5))
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255


def guard_extreme(wall: dict, backlit: bool, share: float) -> bool:
    """Keep a near-black answer from a backlit frame or a wall that is mostly window (*share*
    ≥ :data:`_WINDOW_WALL_SHARE`), or a near-white one from a backlit frame, below the
    confidence the Studio applies. Changes *wall* in place; ``True`` when it did."""
    lum = _luminance(wall["color"])
    if not (lum < _DARK_LUM and (backlit or share >= _WINDOW_WALL_SHARE)
            or lum > _LIGHT_LUM and backlit):
        return False
    wall["confidence"] = min(wall.get("confidence", 0.0), EXTREME_CONFIDENCE)
    return True


#: Stores a mural crop (JPEG bytes) and returns ``{"image_key", "image_url"}``; the router
#: passes one bound to the room, tests a fake. No crop is kept without one.
StoreImage = Callable[[bytes], Awaitable[dict]]


async def _keep_mural_crops(walls: dict[str, dict], images: list[tuple[bytes, str]],
                            store_image: StoreImage | None, room_id: str) -> None:
    """Turn each mural's private box into a stored crop (``image_key``/``image_url``) and
    drop the private keys. A crop that fails leaves the mural drawn from its colours."""
    for wid, w in walls.items():
        m = w.get("mural")
        if not m:
            continue
        box, idx = m.pop("_box", None), m.pop("_image_index", None)
        if store_image is None or box is None or idx is None or not 0 <= idx < len(images):
            continue
        try:
            data = await asyncio.to_thread(crop_mural, images[idx][0], box)
            if data is not None:
                stored = await store_image(data)
                m["image_key"], m["image_url"] = stored["image_key"], stored["image_url"]
        except Exception as exc:  # noqa: BLE001 — the mural stays, without its picture
            log.warning("finish_mural_crop_failed", room_id=room_id, wall=wid,
                        error=type(exc).__name__)


_ELEMENT_WORDS = {"deraza": "a window", "eshik": "a door"}
#: Dry rooms (room_scan_checks.DRY_ROOM_TYPES), named for the wall calls: tile there is rare.
_DRY_ROOM_NAMES = {"mehmonxona": "a living room", "yotoqxona": "a bedroom",
                   "bolalar": "a children's room", "kabinet": "a study", "ofis": "an office",
                   "sinf": "a classroom"}


def room_type_note(room_type: object) -> str:
    """One sentence for every wall call of a dry room: tile on its walls is rare (living room
    f6bae692 came back with tile for marble-look wallpaper). ``""`` elsewhere."""
    name = _DRY_ROOM_NAMES.get(room_type) if isinstance(room_type, str) else None
    if not name:
        return ""
    return (f" This room is {name}: ceramic tile on its walls is rare, so report tile only "
            "when you can see grout joints.")
#: A desk row long enough to name in the prompt (m).
_HINT_ROW_MIN_M = 1.0


def room_hint(scan_objects: list[dict] | None) -> str:
    """One sentence on the desk rows and chairs the scan found, for every wall call: the
    model then knows a row of screens in a frame is one of several rows (the classroom
    ac3dbc02 came back with 2 monitors for ~20). ``""`` when the scan has no desk row."""
    objs = [o for o in (scan_objects or []) if isinstance(o, dict)]
    try:
        rows = [o for o in merge_table_rows(objs) if isinstance(o, dict) and _row_table(o)
                and _axis(o)[2] >= _HINT_ROW_MIN_M]
    except Exception:  # noqa: BLE001 — a hint, never a failure
        return ""
    if not rows:
        return ""
    chairs = sum(1 for o in objs if o.get("category") == "chair")
    rows_txt = "1 desk row" if len(rows) == 1 else f"{len(rows)} desk rows"
    chairs_txt = f" and {chairs} chairs" if chairs else ""
    return f" The 3D scan found {rows_txt}{chairs_txt} in this room."


#: Told on a wall with a window: facing the daylight the phone exposes for the window and the
#: wall around it comes out far darker than it is (classroom 28b77c10, 2026-12-12: the yellow
#: window wall came back #000000).
_WINDOW_NOTE = (" The window is far brighter than the wall, so the wall around it may look "
                "darker in the image than it is: report its colour as in normal room light.")


def window_share(wall_id: str, geometry: dict | None, ceiling_h: float | None) -> float:
    """How much of the wall's area (length × *ceiling_h*, 2.7 m when unknown) its windows
    cover, 0…1; 0 for an unknown wall."""
    walls = (geometry or {}).get("walls") if isinstance(geometry, dict) else None
    wall = next((w for w in walls or [] if isinstance(w, dict) and str(w.get("id")) == wall_id),
                None)
    length = _number(wall.get("length")) if wall else None
    if not length or length <= 0:
        return 0.0
    h = _number(ceiling_h)
    h = h if h and 1.5 <= h <= 6 else 2.7
    area = 0.0
    for e in wall.get("elements") or []:
        if isinstance(e, dict) and e.get("type") == "deraza":
            w, eh = _number(e.get("width")), _number(e.get("height"))
            if w and eh and w > 0 and eh > 0:
                area += min(w, length) * min(eh, h)
    return max(0.0, min(1.0, area / (length * h)))


def wall_context(wall_id: str, geometry: dict | None, ceiling_h: float | None,
                 hint: str = "") -> str:
    """What the scan knows about one wall, for its call: length, height and its windows and
    doors (a scale for stripe spacing and mural size), then *hint*."""
    walls = (geometry or {}).get("walls") if isinstance(geometry, dict) else None
    wall = next((w for w in walls or [] if isinstance(w, dict) and str(w.get("id")) == wall_id),
                None)
    parts: list[str] = []
    length = _number(wall.get("length")) if wall else None
    if length and length > 0:
        parts.append(f"about {length:.1f} m long")
    h = _number(ceiling_h)
    if h and 1.5 <= h <= 6:
        parts.append(f"{h:.1f} m high")
    text = f" The images show wall {wall_id}"
    if parts:
        text += ": " + " and ".join(parts)
    kinds = []
    for e in (wall or {}).get("elements") or []:
        word = _ELEMENT_WORDS.get(e.get("type")) if isinstance(e, dict) else None
        if word and word not in kinds:
            kinds.append(word)
    if kinds:
        text += (", with " if parts else " with ") + " and ".join(kinds)
    text += "."
    if "a window" in kinds:
        text += _WINDOW_NOTE
    return text + hint


async def analyze_finish(
    *,
    user_id: str,
    room_id: str,
    source: Literal["photos", "scan_frames"],
    images: list[tuple[bytes, str]],
    wall_ids: list[str | None] | None,
    surface_images: list[tuple[bytes, str, str]] | None = None,
    geometry: dict | None = None,
    store_image: StoreImage | None = None,
    scan_objects: list[dict] | None = None,
    ceiling_h: float | None = None,
    room_type: str | None = None,
) -> dict:
    """Read the finish from *images*; returns the ``finish_analysis`` dict.

    Walls: for photos, one vision call over all images (low detail). For scan frames,
    one call per Studio wall id with only that wall's frames (≤ 2), all at once: over
    every frame in one call the model collapsed similar frames into a few answers and
    let a colour stick to the wrong wall. A failing wall call loses only that wall;
    all of them failing fails the analysis. A frame on no wall is not sent.

    Floor and ceiling: scan frames may come with *surface_images* ``(bytes, media type,
    "floor" | "ceiling")``. They get their own call (high detail, ``report_surfaces``),
    run alongside the walls; its floor wins over a floor glimpsed in wall frames. A
    failing surface call keeps the walls. Photos never have surface images.

    With the room's *geometry* (scan frames only), a confident pattern is copied onto
    the opposite parallel wall of the same base colour (:func:`infer_opposite_patterns`).
    Each wall call is told that wall's length, height (*ceiling_h*), windows and doors and
    the desk rows and chairs in *scan_objects* (:func:`wall_context`). A ceiling projector
    counted on the ceiling frames joins the objects when no wall saw one.

    A wall frame left underexposed by a bright window is sent brightened (:func:`relight`),
    and a near-black (or washed-out) answer from it, or from a wall that is mostly window,
    is kept below :data:`FINISH_CONFIDENCE_MIN` (:func:`guard_extreme`).

    A mural the model boxed in a frame is cropped from that frame and kept through
    *store_image* (our storage, never a link elsewhere) before the frames are deleted.

    The images only exist on disk for the duration of the calls and are deleted in
    ``finally``. Does not charge (the router does); any failure refunds the try.
    """
    ids = (wall_ids or []) if source == "scan_frames" else []
    surfaces = list(surface_images or []) if source == "scan_frames" else []
    work: Path | None = None
    try:
        FINISH_WORK_DIR.mkdir(parents=True, exist_ok=True)
        work = Path(tempfile.mkdtemp(dir=FINISH_WORK_DIR))

        def encode(prefix: str, data: bytes, media_type: str, i: int) -> tuple[str, str]:
            path = work / f"{prefix}{i}.{_EXT.get(media_type, 'img')}"
            path.write_bytes(data)
            return base64.b64encode(path.read_bytes()).decode("ascii"), media_type

        backlit = [False] * len(images)
        sent = list(images)
        if source == "scan_frames":
            # The model sees a backlit frame brightened; the mural crop uses the original.
            lit = await asyncio.to_thread(lambda: [relight(d, t) for d, t in images])
            sent = [(d, t) for d, t, _ in lit]
            backlit = [b for _, _, b in lit]
            if any(backlit):
                log.info("finish_frame_light", room_id=room_id, frames=len(images),
                         backlit=sum(backlit),
                         lifted=sum(1 for (a, _), (b, _) in zip(images, sent) if a is not b))
        encoded = [encode("", d, t, i) for i, (d, t) in enumerate(sent)]
        surf_encoded = [encode("s", d, t, i) for i, (d, t, _) in enumerate(surfaces)]
        surf_kinds = [k for _, _, k in surfaces]
        labels = [
            f", wall {ids[i]}" if i < len(ids) and ids[i] is not None else ""
            for i in range(len(encoded))
        ]
        # Counts only (never the pictures or the answer): which step lost a floor,
        # a ceiling or a pattern can then be read from the log.
        log.info("finish_request", room_id=room_id, source=source, walls=len(encoded),
                 unmapped=sum(1 for i in range(len(encoded)) if i >= len(ids) or ids[i] is None)
                 if source == "scan_frames" else 0,
                 floor=surf_kinds.count("floor"), ceiling=surf_kinds.count("ceiling"))

        # Equipment per wall and chair votes (room_scan_extras); photos have no wall, so chairs only.
        extras: list[tuple[str, list[dict]]] = []
        chair_votes: list[tuple[str, float]] = []
        wall_spots: list[int] = []

        def _vote(chairs: str | None, walls: list[dict]) -> None:
            if chairs:
                chair_votes.append((chairs, max((w.get("confidence", 0.0) for w in walls), default=0.5)))

        async def walls_pass() -> tuple[list[tuple[str, dict]], dict | None]:
            if not encoded:
                return [], None
            if source == "photos":
                answer = _tool_input(await _ask(encoded, labels))
                walls, floor = parse_finish_answer(answer, len(images))
                _vote(parse_extras(answer)[1], walls)
                _log_walls(walls, _patterns_given(answer), floor)
                return [("ALL", w) for w in walls], floor
            # One call per wall, with only that wall's frames (prod d92686db, 2026-12-11:
            # over all frames at once the model copied the long walls' light grey onto
            # the dark back wall). A frame on no wall is not sent.
            groups: dict[str, list[int]] = {}
            for i in range(len(encoded)):
                if i < len(ids) and ids[i] is not None:
                    groups.setdefault(ids[i], []).append(i)

            hint = room_hint(scan_objects) + room_type_note(room_type)

            async def one(wid: str, idx: list[int]):
                answer = _tool_input(await _ask([encoded[i] for i in idx],
                                                [labels[i] for i in idx],
                                                wall_context(wid, geometry, ceiling_h, hint)))
                walls, floor = parse_finish_answer(answer, len(idx))
                share = window_share(wid, geometry, ceiling_h)
                guarded = sum(guard_extreme(w, backlit[idx[w["image_index"]]], share)
                              for w in walls)
                for w in walls:  # this call's image order -> the request's, for the crop
                    if "_image_index" in w.get("mural", {}):
                        w["mural"]["_image_index"] = idx[w["mural"]["_image_index"]]
                objects, chairs = parse_extras(answer)
                objects = radiator_from_answer(answer, objects, wid, geometry)
                # Types only (never the pictures): which wall saw what, and what parsing dropped.
                log.info("finish_wall_objects", room_id=room_id, wall=wid, frames=len(idx),
                         given=_type_counts(answer.get("objects") if isinstance(answer, dict)
                                            else None),
                         kept=_type_counts(objects), murals_given=_murals_given(answer),
                         backlit=sum(backlit[i] for i in idx), extreme=guarded)
                extras.append((wid, objects))
                wall_spots.append(parse_ceiling_spots(answer))
                _vote(chairs, walls)
                return wid, walls, floor, _patterns_given(answer)

            results = await asyncio.gather(*(one(w, i) for w, i in groups.items()),
                                           return_exceptions=True)
            ok = [r for r in results if not isinstance(r, BaseException)]
            failed = [r for r in results if isinstance(r, BaseException)]
            if failed:
                log.warning("finish_wall_calls_failed", room_id=room_id, failed=len(failed),
                            calls=len(results), error=type(failed[0]).__name__)
            if not ok and failed:
                raise failed[0]
            per_image = [(wid, w) for wid, walls, _, _ in ok for w in walls]
            floor = next((f for _, _, f, _ in ok if f is not None), None)
            _log_walls([w for _, w in per_image], sum(g for *_, g in ok), floor)
            return per_image, floor

        def _log_walls(parsed: list[dict], given: int, floor: dict | None) -> None:
            kinds: dict[str, int] = {}
            for w in parsed:
                kinds[w["kind"]] = kinds.get(w["kind"], 0) + 1
            log.info("finish_walls_parsed", room_id=room_id, entries=len(parsed), kinds=kinds,
                     patterns_given=given, patterns_kept=sum(1 for w in parsed if "pattern" in w),
                     murals=sum(1 for w in parsed if "mural" in w),
                     floor=floor is not None)

        async def surfaces_pass() -> tuple[dict | None, dict | None, int, dict | None, float | None]:
            if not surf_encoded:
                return None, None, 0, None, None
            try:
                answer = _tool_input(
                    await _ask_surfaces(surf_encoded, surf_kinds), "report_surfaces")
                found = parse_surface_answer(answer)
            except Exception as exc:  # noqa: BLE001 — keep the walls
                log.warning("finish_surfaces_failed", room_id=room_id,
                            error=type(exc).__name__)
                return None, None, 0, None, None
            projectors = parse_projectors(answer) if "ceiling" in surf_kinds else 0
            lights = parse_lights(answer) if "ceiling" in surf_kinds else None
            spacing = parse_spot_spacing(answer) if "ceiling" in surf_kinds else None
            ceiling_given = answer.get("ceiling") if isinstance(answer, dict) else None
            log.info("finish_surfaces", room_id=room_id, images=len(surf_encoded),
                     floor=found[0] is not None, ceiling=found[1] is not None,
                     projectors=projectors, lights=lights, spot_spacing=spacing,
                     tiered=bool(found[1] and found[1].get("tiered")),
                     step_cm=ceiling_given.get("step_cm") if isinstance(ceiling_given, dict) else None)
            return found[0], found[1], projectors, lights, spacing

        walls_res, (surf_floor, ceiling, projectors, lights, spacing) = await asyncio.gather(
            walls_pass(), surfaces_pass(), return_exceptions=False)
        if projectors:
            # Wall id "": on no wall; equipment_boxes hangs it over the room's middle. A wall's
            # own projector entry (more confident, placed by that wall) wins in merge_extras.
            extras.append(("", [{"type": "projector", "count": projectors, "mount": "ceiling",
                                 "x": 0.5, "confidence": CEILING_PROJECTOR_CONFIDENCE}]))
        per_image, floor = walls_res
        lights = merge_lights(lights, wall_spots, spacing, floor_area(geometry))
        if wall_spots:
            log.info("finish_lights", room_id=room_id, wall_spots=wall_spots, lights=lights)
        floor = surf_floor or floor
        merged = {wid: {k: v for k, v in w.items() if k != "image_index"}
                  for wid, w in merge_walls(per_image).items()}
        if source == "scan_frames" and geometry:
            before = sum(1 for w in merged.values() if "pattern" in w)
            merged = infer_opposite_patterns(merged, geometry)
            after = sum(1 for w in merged.values() if "pattern" in w)
            log.info("finish_patterns", room_id=room_id, walls=len(merged),
                     patterns=before, inferred=after - before)
        if not merged and floor is None and ceiling is None:
            raise FinishAnswerError("nothing usable in the finish answer")
        await _keep_mural_crops(merged, images, store_image, room_id)
        objects, chair_kind = merge_extras(sorted(extras), chair_votes)
        log.info("finish_extras", room_id=room_id, entries=len(objects),
                 pieces=sum(o["count"] for o in objects), chairs=chair_kind)
    except Exception:
        await _safe_refund(user_id, room_id, source)
        raise
    finally:
        if work is not None:
            shutil.rmtree(work, ignore_errors=True)
    return {
        "source": source,
        "analyzed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "walls": merged,
        "floor": floor,
        "ceiling": ceiling,
        # Ceiling lights counted on the ceiling frames, spots raised to the walls' best view and to
        # the grid the ceiling frame saw (over the floor area), or None.
        "lights": lights,
        # Wall-relative; the router adds the placed boxes as "equipment" (room_scan_extras).
        "objects": objects,
        "chair_kind": chair_kind,
    }
