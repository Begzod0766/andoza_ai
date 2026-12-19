"""Room scan phase 2 — finish answer parsing and captured-wall → Studio-wall mapping."""
from __future__ import annotations

import json
import math
from pathlib import Path

import pytest

from app.schemas.room_scan import parse_captured_room
from app.services.room_finish import (
    FINISH_CONFIDENCE_MIN,
    FINISH_TOOL,
    FinishAnswerError,
    MIN_FRAME_WALL_M,
    captured_wall_ids,
    merge_walls,
    parse_finish_answer,
)
from app.services.room_scan_converter import (
    _build_corners,
    _min_corner,
    _straighten_traced,
    convert_captured_room,
)

_FIX = Path(__file__).parent / "fixtures"


def _wall(**kw):
    base = {"image_index": 0, "kind": "paint", "color": "#AABBCC", "confidence": 0.9}
    base.update(kw)
    return base


# ── constants ─────────────────────────────────────────────────────────────
def test_constants_and_tool_shape():
    assert FINISH_CONFIDENCE_MIN == 0.5
    assert FINISH_TOOL["name"] == "report_finish"
    props = FINISH_TOOL["input_schema"]["properties"]
    assert "walls" in props and "floor" in props
    item = props["walls"]["items"]["properties"]
    for k in ("image_index", "kind", "color", "accent_color", "tile_height_mm", "confidence"):
        assert k in item


# ── parse ─────────────────────────────────────────────────────────────────
def test_parse_keeps_valid_wall_and_floor():
    walls, floor = parse_finish_answer(
        {"walls": [_wall(image_index=1, kind="tile", color="#ffffff",
                         tile_height_mm=1500, confidence=0.8)],
         "floor": {"type": "laminate", "color": "#8B5A2B", "confidence": 0.7}},
        n_images=2,
    )
    assert walls == [{"image_index": 1, "kind": "tile", "color": "#ffffff",
                      "tile_height_mm": 1500, "confidence": 0.8}]
    assert floor == {"type": "laminate", "color": "#8B5A2B", "confidence": 0.7}


def test_parse_drops_unknown_kind_and_bad_colour():
    walls, floor = parse_finish_answer(
        {"walls": [_wall(kind="marble"), _wall(color="beige"), _wall(color="#ABC"),
                   _wall(kind="oboy", color="#112233")],
         "floor": {"type": "marble", "color": "#112233", "confidence": 0.9}},
        n_images=1,
    )
    # "#ABC" is a short hex, read as #AABBCC since 2026-12-11; a colour name is still dropped.
    assert [w["kind"] for w in walls] == ["paint", "oboy"]
    assert walls[0]["color"] == "#AABBCC"
    assert floor is None
    _, floor2 = parse_finish_answer(
        {"walls": [], "floor": {"type": "tile", "color": "grey", "confidence": 0.9}}, n_images=1)
    assert floor2 is None


def test_parse_accent_only_for_oboy_and_height_only_for_tile():
    walls, _ = parse_finish_answer(
        {"walls": [
            _wall(kind="oboy", accent_color="#010203", tile_height_mm=1200),
            _wall(kind="paint", accent_color="#010203", tile_height_mm=1200),
            _wall(kind="tile", accent_color="#010203", tile_height_mm=1200),
            _wall(kind="tile", tile_height_mm=200),
            _wall(kind="tile", tile_height_mm=3500),
            _wall(kind="tile", tile_height_mm="abc"),
            _wall(kind="oboy", accent_color="red"),
        ]},
        n_images=1,
    )
    assert walls[0]["accent_color"] == "#010203" and "tile_height_mm" not in walls[0]
    assert "accent_color" not in walls[1] and "tile_height_mm" not in walls[1]
    assert walls[2]["tile_height_mm"] == 1200 and "accent_color" not in walls[2]
    for w in walls[3:6]:
        assert w["kind"] == "tile" and "tile_height_mm" not in w
    assert "accent_color" not in walls[6]


def test_parse_clamps_confidence():
    walls, floor = parse_finish_answer(
        {"walls": [_wall(confidence=7), _wall(confidence=-1), _wall(confidence="high"),
                   _wall(confidence=None)],
         "floor": {"type": "concrete", "color": "#808080", "confidence": 3}},
        n_images=1,
    )
    assert [w["confidence"] for w in walls] == [1.0, 0.0, 0.0, 0.0]
    assert floor["confidence"] == 1.0


def test_parse_drops_out_of_range_image_index():
    walls, _ = parse_finish_answer(
        {"walls": [_wall(image_index=0), _wall(image_index=2), _wall(image_index=-1),
                   _wall(image_index="1"), _wall(image_index=True)]},
        n_images=2,
    )
    assert [w["image_index"] for w in walls] == [0]


def test_parse_rejects_empty_answer():
    with pytest.raises(FinishAnswerError):
        parse_finish_answer("just prose", n_images=1)  # type: ignore[arg-type]
    with pytest.raises(FinishAnswerError):
        parse_finish_answer({}, n_images=1)
    with pytest.raises(FinishAnswerError):
        parse_finish_answer({"note": "nothing"}, n_images=1)


# ── mapping ───────────────────────────────────────────────────────────────
def _convert(name: str):
    room = parse_captured_room(json.loads((_FIX / name).read_text()))
    return room, convert_captured_room(room)


def test_captured_walls_map_to_studio_ids():
    room, conv = _convert("captured_room_rect.json")
    geometry = conv.geometry.model_dump()
    ids = captured_wall_ids(conv.raw, geometry)

    assert len(ids) == len(conv.raw["captured"]["walls"])
    assert set(ids) == {"0", "1", "2", "3"}
    assert len(set(ids)) == len(ids)

    # Expected: the Studio edge whose midpoint is nearest the wall's centre.
    origin = _min_corner(_straighten_traced(_build_corners(room.walls))[0])
    verts = geometry["vertices"]
    n = len(verts)
    for wall, got in zip(room.walls, ids):
        c = (wall.transform.m[12] - origin[0], wall.transform.m[14] - origin[1])
        mids = [((verts[i][0] + verts[(i + 1) % n][0]) / 2,
                 (verts[i][1] + verts[(i + 1) % n][1]) / 2) for i in range(n)]
        best = min(range(n), key=lambda i: math.dist(mids[i], c))
        assert got == geometry["walls"][best]["id"]


def test_mapping_survives_dropped_walls():
    # real_scan2: 6 captured walls fold into 5 Studio walls (a corner is dropped).
    _, conv = _convert("captured_room_real_scan2.json")
    geometry = conv.geometry.model_dump()
    ids = captured_wall_ids(conv.raw, geometry)
    valid = {w["id"] for w in geometry["walls"]}
    assert len(conv.raw["captured"]["walls"]) != len(geometry["walls"])
    assert len(ids) == len(conv.raw["captured"]["walls"])
    for dump, i in zip(conv.raw["captured"]["walls"], ids):
        # A sliver at a corner maps to none (MIN_FRAME_WALL_M); every other wall to a Studio wall.
        assert i is None if dump["dims"][0] < MIN_FRAME_WALL_M else i in valid


def test_mapping_real_scan1_all_valid():
    _, conv = _convert("captured_room_real_scan1.json")
    geometry = conv.geometry.model_dump()
    ids = captured_wall_ids(conv.raw, geometry)
    valid = {w["id"] for w in geometry["walls"]}
    assert len(ids) == len(conv.raw["captured"]["walls"])
    assert all(i in valid for i in ids)


def test_mapping_without_captured_walls_is_empty():
    assert captured_wall_ids({}, {"walls": [], "vertices": None}) == []
    assert captured_wall_ids({"captured": {"walls": []}}, {"walls": []}) == []


# ── merge ─────────────────────────────────────────────────────────────────
def test_merge_keeps_higher_confidence():
    a = {"kind": "paint", "color": "#111111", "confidence": 0.6}
    b = {"kind": "tile", "color": "#222222", "confidence": 0.9}
    c = {"kind": "oboy", "color": "#333333", "confidence": 0.4}
    d = {"kind": "paint", "color": "#444444", "confidence": 0.7}
    merged = merge_walls([("0", a), ("0", b), ("0", c), ("1", d)])
    assert merged == {"0": b, "1": d}


def test_tool_schema_is_portable_no_union_types_or_patterns():
    """Gemini's OpenAI-compatible function schema rejects type arrays and `pattern`."""
    def keys(node):
        if isinstance(node, dict):
            for k, v in node.items():
                yield k, v
                yield from keys(v)
        elif isinstance(node, list):
            for v in node:
                yield from keys(v)
    found = list(keys(FINISH_TOOL["input_schema"]))
    assert not [k for k, _ in found if k == "pattern"]
    assert not [v for k, v in found if k == "type" and isinstance(v, list)]
    floor = FINISH_TOOL["input_schema"]["properties"]["floor"]
    assert floor["type"] == "object"
    assert FINISH_TOOL["input_schema"]["required"] == ["walls", "objects", "chairs", "ceiling_spots", "radiator_under_window"]


# ── wall pattern (#4, 2026-12-11) ─────────────────────────────────────────
from app.services.room_finish import ACCENT_KINDS, PATTERN_TYPES  # noqa: E402

_STRIPES = {"type": "stripes", "accent_color": "#6B4A2E", "accent_kind": "wood",
            "accent_width_m": 0.6, "spacing_m": 2.0, "orientation": "vertical"}


def test_tool_offers_pattern_without_type_arrays():
    item = FINISH_TOOL["input_schema"]["properties"]["walls"]["items"]["properties"]
    p = item["wall_pattern"]
    assert p["type"] == "object"
    assert p["properties"]["type"]["enum"] == list(PATTERN_TYPES)
    assert p["properties"]["accent_kind"]["enum"] == list(ACCENT_KINDS)
    assert "none" in PATTERN_TYPES and "stripes" in PATTERN_TYPES and "panels" in PATTERN_TYPES
    # Gemini's OpenAI endpoint rejects type arrays anywhere in the schema.
    assert all(not isinstance(v.get("type"), list) for v in p["properties"].values())


def test_parse_keeps_stripes_pattern():
    walls, _ = parse_finish_answer(
        {"walls": [_wall(kind="other", color="#C9C9C6", wall_pattern=dict(_STRIPES))]}, n_images=1)
    assert walls[0]["pattern"] == _STRIPES
    assert walls[0]["color"] == "#C9C9C6"  # the base stays the wall colour


def test_parse_wall_without_pattern_is_unchanged():
    walls, _ = parse_finish_answer({"walls": [_wall()]}, n_images=1)
    assert "pattern" not in walls[0]


@pytest.mark.parametrize("bad", [
    {"type": "none", "accent_color": "#000000", "spacing_m": 1.0},
    {"type": "polka_dots", "accent_color": "#000000", "spacing_m": 1.0},
    {"accent_color": "#000000", "spacing_m": 1.0},
    "stripes",
])
def test_parse_drops_bad_pattern_but_keeps_wall(bad):
    walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern=bad)]}, n_images=1)
    assert len(walls) == 1 and "pattern" not in walls[0]


# Office re-scan 2026-12-11 (room 1687f83a): the model gave 4 patterns, 2 were kept. Sane but
# incomplete answers are now filled in instead of dropped.
@pytest.mark.parametrize("given, expected", [
    # no strip width → a default narrower than the period
    ({"type": "stripes", "accent_color": "#6B4A2E", "spacing_m": 1.5},
     {"accent_width_m": 0.15, "spacing_m": 1.5}),
    # width ≥ spacing: the model gave the gap between strips → period = width + gap
    ({"type": "stripes", "accent_color": "#6B4A2E", "accent_width_m": 0.6, "spacing_m": 0.5},
     {"accent_width_m": 0.6, "spacing_m": 1.1}),
    # out of range → clamped, not dropped
    ({"type": "stripes", "accent_color": "#6B4A2E", "accent_width_m": 0.5, "spacing_m": 40},
     {"accent_width_m": 0.5, "spacing_m": 6.0}),
    # no spacing → a default period
    ({"type": "stripes", "accent_color": "#6B4A2E", "accent_width_m": 0.2},
     {"accent_width_m": 0.2, "spacing_m": 0.6}),
    # numbers as strings
    ({"type": "stripes", "accent_color": "#6B4A2E", "accent_width_m": "0.2", "spacing_m": "0.9 m"},
     {"accent_width_m": 0.2, "spacing_m": 0.9}),
])
def test_parse_fills_incomplete_stripes(given, expected):
    walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern=given)]}, n_images=1)
    p = walls[0]["pattern"]
    assert p["type"] == "stripes"
    assert {k: p[k] for k in expected} == expected
    assert p["accent_width_m"] < p["spacing_m"]


@pytest.mark.parametrize("raw_type", ["Stripes", "strips", "stripe", "slats", "lines"])
def test_parse_accepts_stripe_synonyms(raw_type):
    walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern={**_STRIPES, "type": raw_type})]},
                                   n_images=1)
    assert walls[0]["pattern"]["type"] == "stripes"


@pytest.mark.parametrize("raw_type", ["Panels", "panel", "paneling", "panelling"])
def test_parse_accepts_panel_synonyms(raw_type):
    walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern={
        "type": raw_type, "accent_color": "#333333", "spacing_m": 1.2})]}, n_images=1)
    assert walls[0]["pattern"]["type"] == "panels"


@pytest.mark.parametrize("raw, want", [
    ("6B4A2E", "#6B4A2E"), ("#6b4a2e", "#6b4a2e"), ("#6B4A2EFF", "#6B4A2E"), ("#a53", "#AA5533"),
])
def test_parse_normalises_accent_hex(raw, want):
    walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern={**_STRIPES, "accent_color": raw})]},
                                   n_images=1)
    assert walls[0]["pattern"]["accent_color"] == want


def test_parse_normalises_wall_hex_instead_of_dropping_the_wall():
    walls, _ = parse_finish_answer({"walls": [_wall(color="D1CFCF")]}, n_images=1)
    assert walls[0]["color"] == "#D1CFCF"


@pytest.mark.parametrize("kind, want", [("wood", "#7A5230"), ("stone", "#8C8C88")])
def test_parse_missing_accent_colour_defaults_by_kind(kind, want):
    walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern={
        "type": "stripes", "accent_kind": kind, "accent_color": "brown",
        "accent_width_m": 0.2, "spacing_m": 0.6})]}, n_images=1)
    assert walls[0]["pattern"]["accent_color"] == want


def test_parse_missing_accent_colour_otherwise_darkens_the_base():
    walls, _ = parse_finish_answer({"walls": [_wall(color="#C8C8C8", wall_pattern={
        "type": "panels", "spacing_m": 1.2})]}, n_images=1)
    assert walls[0]["pattern"]["accent_color"] == "#828282"


def test_parse_panels_without_spacing_get_a_default_width():
    walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern={
        "type": "panels", "accent_color": "#333333", "spacing_m": True})]}, n_images=1)
    assert walls[0]["pattern"]["spacing_m"] == 1.2


def test_parse_pattern_defaults_and_clamps():
    walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern={
        "type": "panels", "accent_color": "#333333", "spacing_m": 1.2,
        "accent_kind": "glitter", "orientation": "diagonal", "accent_width_m": 9,
    })]}, n_images=1)
    assert walls[0]["pattern"] == {"type": "panels", "accent_color": "#333333",
                                   "accent_kind": "other", "spacing_m": 1.2,
                                   "orientation": "vertical"}


def test_parse_pattern_rounds_metres():
    walls, _ = parse_finish_answer({"walls": [_wall(wall_pattern={
        **_STRIPES, "accent_width_m": 0.6123456, "spacing_m": 1.98765})]}, n_images=1)
    assert walls[0]["pattern"]["accent_width_m"] == 0.61
    assert walls[0]["pattern"]["spacing_m"] == 1.99


# ── a pattern seen on one frame of a wall is not lost in the merge ─────────
def test_merge_keeps_a_pattern_from_the_less_confident_frame():
    plain = {"kind": "other", "color": "#D6D2C4", "confidence": 0.9}
    striped = {"kind": "other", "color": "#D1CFCF", "confidence": 0.6, "pattern": dict(_STRIPES)}
    merged = merge_walls([("7", plain), ("7", striped)])
    assert merged["7"]["color"] == "#D6D2C4"  # the more confident colour still wins
    assert merged["7"]["pattern"] == _STRIPES


# ── the opposite long wall gets the same strips (inferred) ─────────────────
from app.services.room_finish import infer_opposite_patterns  # noqa: E402

# A 5.45 × 11.1 m office like room 1687f83a: wall "1" (x = 5.45) and wall "3" (x = 0) are the
# long walls facing each other; "0" and "2" are the short ones.
_OFFICE = {
    "vertices": [[0, 0], [5.45, 0], [5.45, 11.1], [0, 11.1]],
    "walls": [{"id": "0"}, {"id": "1"}, {"id": "2"}, {"id": "3"}],
}


def _w(color, pattern=None, kind="other", conf=0.8):
    out = {"kind": kind, "color": color, "confidence": conf}
    if pattern is not None:
        out["pattern"] = dict(pattern)
    return out


def test_opposite_parallel_wall_with_the_same_base_gets_the_pattern():
    walls = {"0": _w("#3A3A3A", kind="paint"), "1": _w("#D1CFCF", _STRIPES),
             "2": _w("#A86B4C"), "3": _w("#D6D2C4")}
    out = infer_opposite_patterns(walls, _OFFICE)
    assert out["3"]["pattern"] == {**_STRIPES, "inferred": True}
    assert out["3"]["color"] == "#D6D2C4"
    assert "pattern" not in out["0"] and "pattern" not in out["2"]
    assert out["1"]["pattern"] == _STRIPES  # the source is untouched


def test_no_inference_across_different_base_colours():
    walls = {"1": _w("#D1CFCF", _STRIPES), "3": _w("#3A3A3A")}
    assert "pattern" not in infer_opposite_patterns(walls, _OFFICE)["3"]


def test_no_inference_from_an_unsure_pattern_or_onto_a_wall_with_its_own():
    panels = {"type": "panels", "accent_color": "#333333", "accent_kind": "other",
              "spacing_m": 1.2, "orientation": "vertical"}
    unsure = {"1": _w("#D1CFCF", _STRIPES, conf=0.3), "3": _w("#D6D2C4")}
    assert "pattern" not in infer_opposite_patterns(unsure, _OFFICE)["3"]
    own = {"1": _w("#D1CFCF", _STRIPES), "3": _w("#D6D2C4", panels)}
    assert infer_opposite_patterns(own, _OFFICE)["3"]["pattern"] == panels


def test_no_inference_onto_a_wall_with_no_photo_or_tile():
    assert "3" not in infer_opposite_patterns({"1": _w("#D1CFCF", _STRIPES)}, _OFFICE)
    tiled = {"1": _w("#D1CFCF", _STRIPES), "3": _w("#D6D2C4", kind="tile")}
    assert "pattern" not in infer_opposite_patterns(tiled, _OFFICE)["3"]


def test_no_inference_onto_a_short_parallel_jog():
    # An L-shaped room: the 0.6 m jog "4" is parallel to wall "1" but too short to be "opposite".
    geom = {"vertices": [[0, 0], [5, 0], [5, 6], [3, 6], [3, 5.4], [0, 5.4]],
            "walls": [{"id": str(i)} for i in range(6)]}
    walls = {"1": _w("#D1CFCF", _STRIPES), "3": _w("#D6D2C4"), "5": _w("#D6D2C4")}
    out = infer_opposite_patterns(walls, geom)
    assert "pattern" not in out["3"]  # 0.6 m, inside, parallel to wall 1
    assert out["5"]["pattern"]["inferred"] is True  # the 5.4 m opposite wall


def test_inference_tolerates_bad_geometry():
    walls = {"1": _w("#D1CFCF", _STRIPES), "3": _w("#D6D2C4")}
    assert infer_opposite_patterns(walls, {}) == walls
    assert infer_opposite_patterns(walls, {"vertices": [[0, 0]], "walls": []}) == walls
