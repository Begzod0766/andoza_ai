"""Objects RoomPlan misses or mislabels (2026-12-12, computer classroom 44ef415a): desk rows joined
from scanned tables, «dining» chairs re-typed, and monitors / PCs / AC / projector / whiteboard / TV
read by the per-wall vision call and placed as boxes. No real AI call: the vision model is a mock."""
from __future__ import annotations

import json
import math
import os

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-unit-tests-only-32chars!!")
os.environ.setdefault("AI_FEATURES_ENABLED", "true")
os.environ.setdefault("ANTHROPIC_API_KEY", "test-key")

from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fakeredis.aioredis import FakeRedis as AsyncFakeRedis

from app.services import room_finish as rf
from app.services.llm import LLMMessage, ToolUseBlock
from app.services.room_finish import FINISH_TOOL
from app.services.room_scan_extras import (
    CHAIR_KINDS, EQUIPMENT_TYPES, MAX_PER_TYPE, MOUNTS, apply_chair_kind, equipment_boxes,
    merge_extras, merge_table_rows, parse_extras,
)
from app.services.room_scan_match import match_scan_objects

_ROOM = json.loads((Path(__file__).parent / "fixtures" / "room_scan_classroom.json").read_text())


def _table(x, y, w, d=0.7, h=0.78, rot=0.0, **kw):
    return {"category": "table", "x": x, "y": y, "width": w, "depth": d, "height": h,
            "rotation": rot, "confidence": "high", **kw}


def _chair(attrs=None, **kw):
    return {"category": "chair", "x": 1.0, "y": 1.0, "width": 0.5, "depth": 0.55, "height": 0.85,
            "rotation": 0.0, "confidence": "high", "attributes": attrs or ["ChairType.dining"],
            "subtype": "dining_chair", **kw}


# ── table rows (geometry only) ────────────────────────────────────────────────
def test_two_touching_collinear_tables_become_one_row():
    out = merge_table_rows([_table(1.0, 2.0, 1.2), _table(2.25, 2.02, 1.2)])
    assert len(out) == 1
    row = out[0]
    assert row["merged_from"] == [0, 1] and row["_index"] == 0
    assert row["width"] == pytest.approx(2.45, abs=0.01)
    assert row["x"] == pytest.approx(1.625, abs=0.01)
    assert row["depth"] == pytest.approx(0.7)


def test_a_row_joins_across_a_short_gap_and_works_when_rotated():
    rot = math.radians(85)
    ux, uy = math.cos(rot), math.sin(rot)
    tabs = [_table(4 + ux * k * 2.0, 1 + uy * k * 2.0, 1.2, rot=rot) for k in range(3)]  # 0.8 m gaps
    out = merge_table_rows(tabs)
    assert len(out) == 1 and out[0]["merged_from"] == [0, 1, 2]
    assert out[0]["width"] == pytest.approx(5.2, abs=0.01)
    assert out[0]["rotation"] == pytest.approx(rot, abs=1e-4)


def test_a_flipped_table_on_the_same_line_still_joins():
    out = merge_table_rows([_table(1.0, 2.0, 1.2, rot=0.0), _table(2.25, 2.0, 1.2, rot=math.pi)])
    assert len(out) == 1


@pytest.mark.parametrize("other", [
    _table(2.25, 2.6, 1.2),                     # side by side, not in line
    _table(3.4, 2.0, 1.2),                      # 1.2 m apart
    _table(2.25, 2.0, 1.2, rot=math.radians(30)),  # crossed
    _table(2.25, 2.0, 1.2, h=0.45),             # a coffee table
    _table(2.25, 2.0, 1.2, d=1.3),              # much deeper
    _table(2.25, 2.0, 1.2, attributes=["TableShapeType.circularElliptic"]),
])
def test_tables_that_are_not_one_row_stay_apart(other):
    out = merge_table_rows([_table(1.0, 2.0, 1.2), other])
    assert len(out) == 2 and not any(o.get("merged_from") for o in out)


def test_other_objects_pass_through_in_order_with_their_index():
    objs = [_chair(), _table(1.0, 2.0, 1.2), {"category": "sofa", "x": 0, "y": 0}, _table(2.25, 2.0, 1.2)]
    out = merge_table_rows(objs)
    assert [o["category"] for o in out] == ["chair", "table", "sofa"]
    assert [o["_index"] for o in out] == [0, 1, 2]
    assert objs[1].get("merged_from") is None  # the input is not changed


def test_the_classroom_scan_gives_two_desk_rows():
    out = merge_table_rows(_ROOM["objects"])
    rows = [o for o in out if o["category"] == "table"]
    assert sorted(len(r["merged_from"]) for r in rows) == [2, 3]
    long_row = next(r for r in rows if len(r["merged_from"]) == 3)
    assert long_row["width"] == pytest.approx(5.48, abs=0.05)
    assert len(out) == len(_ROOM["objects"]) - 3
    # one of row B's pieces was RoomPlan's «dining table»: the joined row is a row of desks
    assert all(r.get("subtype") is None and not any(a.startswith("TableType.") for a in r["attributes"])
               for r in rows)


# ── chairs ────────────────────────────────────────────────────────────────────
def test_the_models_chair_kind_wins():
    out = apply_chair_kind([_chair()], "office", None)
    assert out[0]["subtype_override"] == "office_chair"
    assert apply_chair_kind([_chair()], "dining", "sinf")[0].get("subtype_override") is None


def test_without_an_answer_a_work_room_or_a_desk_row_makes_visitor_chairs():
    assert apply_chair_kind([_chair()], None, "sinf")[0]["subtype_override"] == "visitor_chair"
    with_row = merge_table_rows([_table(1.0, 2.0, 1.2), _table(2.25, 2.0, 1.2), _chair()])
    assert apply_chair_kind(with_row, None, None)[-1]["subtype_override"] == "visitor_chair"
    assert apply_chair_kind([_chair()], None, "oshxona")[0].get("subtype_override") is None


def test_swivel_chairs_and_stools_are_never_changed():
    swivel = _chair(["ChairType.swivel"], subtype="office_chair")
    stool = _chair(["ChairType.stool"], subtype="stool")
    out = apply_chair_kind([swivel, stool], "visitor", "sinf")
    assert all("subtype_override" not in o for o in out)


def test_the_classroom_matches_name_seven_visitor_chairs_and_one_row_per_desk_line():
    objs = apply_chair_kind(merge_table_rows(_ROOM["objects"]), None, None)
    ms = match_scan_objects(objs, [], _ROOM["geometry"], kitchen=False)
    chairs = [m for m in ms if m.category == "chair"]
    assert sorted(m.subtype for m in chairs) == ["office_chair"] + ["visitor_chair"] * 7
    assert {m.label for m in chairs} == {"Ofis stuli", "Mehmon stuli"}
    tables = [m for m in ms if m.category == "table"]
    assert len(tables) == 2 and all(m.merged_from for m in tables)
    assert {m.label for m in tables} == {"Stol"}
    assert all(m.index in m.merged_from for m in tables)


# ── the model's answer ────────────────────────────────────────────────────────
def test_tool_asks_for_objects_and_chairs_on_every_call():
    schema = FINISH_TOOL["input_schema"]
    assert {"objects", "chairs"} <= set(schema["required"])
    item = schema["properties"]["objects"]["items"]
    assert item["properties"]["type"]["enum"] == list(EQUIPMENT_TYPES)
    assert item["properties"]["mount"]["enum"] == list(MOUNTS)
    assert set(item["required"]) == {"type", "count", "mount", "x", "confidence"}
    assert schema["properties"]["chairs"]["enum"] == list(CHAIR_KINDS)
    assert {"monitor", "pc", "ac", "projector", "whiteboard", "tv", "radiator"} == set(EQUIPMENT_TYPES)


def test_parse_keeps_valid_entries_and_clamps():
    objs, chairs = parse_extras({"objects": [
        {"type": "monitor", "count": 99, "mount": "desk", "x": 1.7, "confidence": 0.9, "off_wall_m": 0.5},
        {"type": "ac", "count": 1, "mount": "desk", "x": 0.1, "confidence": 0.8, "height_m": 2.2},
        {"type": "projector", "count": 1, "mount": "wall", "x": 0.5, "confidence": 0.7},
        {"type": "laptop", "count": 3, "mount": "desk", "x": 0.5, "confidence": 0.9},
        {"type": "tv", "count": 1, "mount": "wall", "x": 0.5, "confidence": 0.2},
        "junk",
    ], "chairs": "visitor"})
    assert [o["type"] for o in objs] == ["monitor", "ac", "projector"]
    assert objs[0]["count"] == 30 and objs[0]["x"] == 1.0 and objs[0]["off_wall_m"] == 0.5
    assert objs[1]["mount"] == "wall" and objs[1]["height_m"] == 2.2
    assert objs[2]["mount"] == "ceiling"
    assert chairs == "visitor"


def test_an_old_answer_without_the_new_fields_gives_nothing():
    assert parse_extras({"walls": []}) == ([], None)
    assert parse_extras({"objects": "x", "chairs": "none"}) == ([], None)
    assert parse_extras(None) == ([], None)


def test_merge_keeps_one_projector_and_caps_each_type():
    per_wall = [
        ("0", [{"type": "projector", "count": 1, "mount": "ceiling", "x": 0.5, "confidence": 0.6},
               {"type": "monitor", "count": 30, "mount": "desk", "x": 0.5, "confidence": 0.9}]),
        ("2", [{"type": "projector", "count": 2, "mount": "ceiling", "x": 0.3, "confidence": 0.8},
               {"type": "monitor", "count": 30, "mount": "desk", "x": 0.5, "confidence": 0.8}]),
    ]
    out, chair = merge_extras(per_wall, [("visitor", 0.9), ("office", 0.5), ("visitor", 0.6)])
    proj = [o for o in out if o["type"] == "projector"]
    assert len(proj) == 1 and proj[0]["wall_id"] == "2" and proj[0]["count"] == 2
    assert sum(o["count"] for o in out if o["type"] == "monitor") == MAX_PER_TYPE["monitor"]
    assert chair == "visitor"


# ── boxes ─────────────────────────────────────────────────────────────────────
def _boxes(entries):
    return equipment_boxes(entries, _ROOM["geometry"], merge_table_rows(_ROOM["objects"]),
                           _ROOM["ceiling_h"])


def test_a_whiteboard_hangs_on_its_wall_at_the_given_place():
    # wall 4 runs (0, 0.508) -> (5.677, 0) along the bottom; x 0.55 from its left end seen facing it
    [b] = _boxes([{"type": "whiteboard", "count": 1, "mount": "wall", "x": 0.55, "height_m": 0.9,
                   "confidence": 0.9, "wall_id": "4"}])
    assert b["wall_id"] == "4" and b["elevation"] == 0.9
    assert b["y"] < 0.6  # against the bottom wall
    assert 2.6 < b["x"] < 3.6  # facing the bottom wall from inside, its left end is at x = 0
    assert b["width"] == 1.8


def test_wall_boxes_stay_under_the_ceiling():
    [b] = _boxes([{"type": "ac", "count": 1, "mount": "wall", "x": 0.1, "height_m": 4.0,
                   "confidence": 0.9, "wall_id": "3"}])
    assert b["elevation"] + b["height"] <= _ROOM["ceiling_h"] + 1e-9


def test_desk_monitors_go_onto_the_desk_row_there():
    out = _boxes([{"type": "monitor", "count": 6, "mount": "desk", "x": 0.5, "off_wall_m": 2.0,
                   "confidence": 0.9, "wall_id": "3"}])  # left wall, row B at x ~2.03
    row_b = [b for b in out if abs(b["x"] - 2.03) < 0.25]  # the row leans ~5°
    assert len(row_b) == 6  # the model's 6 beat row B's 4 chairs
    assert all(b["elevation"] == pytest.approx(0.82, abs=0.01) for b in row_b)
    ys = sorted(b["y"] for b in row_b)
    assert ys[-1] - ys[0] > 3.0  # spread along the 4.3 m row
    # Two long rows: row A, which no frame showed, gets one monitor for each of its 5 chairs.
    assert len(out) == 11


def test_desk_monitors_with_no_row_there_stand_along_the_wall():
    out = _boxes([{"type": "monitor", "count": 4, "mount": "desk", "x": 0.5, "off_wall_m": 0.4,
                   "confidence": 0.9, "wall_id": "0"}])  # right wall: RoomPlan found no desk there
    monitors = [b for b in out if b["type"] == "monitor" and b["x"] > 5.0]
    assert len(monitors) == 4
    assert all(b["elevation"] == 0.75 for b in monitors)
    # The scan's two desk rows are filled a monitor a chair (5 + 4).
    assert sum(1 for b in out if b["type"] == "monitor") == 13
    [desk] = [b for b in out if b["type"] == "desk"]  # the desk RoomPlan missed, drawn under them
    assert desk["elevation"] == 0 and desk["height"] == 0.75 and desk["width"] == pytest.approx(2.3)


def test_projector_hangs_from_the_ceiling_and_unknown_walls_are_dropped():
    out = _boxes([{"type": "projector", "count": 1, "mount": "ceiling", "x": 0.5, "confidence": 0.8,
                   "wall_id": "0"},
                  {"type": "tv", "count": 1, "mount": "wall", "x": 0.5, "confidence": 0.8, "wall_id": "9"}])
    assert [b["type"] for b in out] == ["projector"]
    assert out[0]["elevation"] + out[0]["height"] < _ROOM["ceiling_h"]
    assert out[0]["elevation"] > 2.0
    assert equipment_boxes(out, {}, [], 2.7) == []


# ── end to end, mocked model ──────────────────────────────────────────────────
@pytest.fixture
def _env(tmp_path, monkeypatch):
    monkeypatch.setattr(rf, "FINISH_WORK_DIR", tmp_path)
    with patch("app.services.llm.get_redis", return_value=AsyncFakeRedis()):
        yield


async def test_analysis_returns_each_walls_objects_and_the_chair_kind(_env):
    wall = {"image_index": 0, "kind": "paint", "color": "#1E9BD7", "confidence": 0.9,
            "wall_pattern": {"type": "none"}, "mural": {"present": False}}

    async def fake(**kw):
        label = [b["text"] for b in kw["messages"][0]["content"] if b["type"] == "text"][1]
        objects = ([{"type": "whiteboard", "count": 1, "mount": "wall", "x": 0.55, "confidence": 0.9}]
                   if "wall 4" in label else
                   [{"type": "ac", "count": 1, "mount": "wall", "x": 0.1, "confidence": 0.8}])
        return LLMMessage([ToolUseBlock(name="report_finish", input={
            "walls": [wall], "objects": objects, "chairs": "visitor"})])

    with patch("app.services.room_finish.call_llm", AsyncMock(side_effect=fake)):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=[(b"x", "image/jpeg")] * 2, wall_ids=["3", "4"])
    assert {(o["type"], o["wall_id"]) for o in res["objects"]} == {("ac", "3"), ("whiteboard", "4")}
    assert res["chair_kind"] == "visitor"


async def test_an_answer_without_objects_still_gives_the_finish(_env):
    wall = {"image_index": 0, "kind": "paint", "color": "#1E9BD7", "confidence": 0.9,
            "wall_pattern": {"type": "none"}, "mural": {"present": False}}
    m = AsyncMock(return_value=LLMMessage([ToolUseBlock(name="report_finish", input={"walls": [wall]})]))
    with patch("app.services.room_finish.call_llm", m):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=[(b"x", "image/jpeg")], wall_ids=["3"])
    assert res["objects"] == [] and res["chair_kind"] is None
    assert res["walls"]["3"]["color"] == "#1E9BD7"


# ── a radiator goes under the window of its wall (2026-12-19) ──────────────────
_F6 = json.loads((Path(__file__).parent / "fixtures" / "room_scan_f6bae692.json").read_text())


def _window_centre(geometry, wall_id):
    from app.services.plumbing import _room_walls
    verts = geometry["vertices"]
    mx = sum(v[0] for v in verts) / len(verts)
    my = sum(v[1] for v in verts) / len(verts)
    w = next(x for x in _room_walls(geometry) if x["id"] == wall_id)
    e = next(e for x in geometry["walls"] if x["id"] == wall_id for e in x["elements"] if e["type"] == "deraza")
    t = (e["position"] - 0.5) * w["length"]
    return w["midX"] + w["dirX"] * t + mx, w["midZ"] + w["dirZ"] * t + my, w


def test_a_radiator_is_centred_under_the_window_of_its_wall():
    g = _F6["geometry"]
    [b] = equipment_boxes([{"type": "radiator", "count": 1, "mount": "wall", "x": 0.1,
                            "confidence": 0.9, "wall_id": "1"}], g, [], _F6["ceiling_h"])
    cx, cy, w = _window_centre(g, "1")
    along = (b["x"] - cx) * w["dirX"] + (b["y"] - cy) * w["dirZ"]
    assert abs(along) < 0.01  # not at 0.1 of the wall where the model put it
    assert b["wall_id"] == "1" and b["elevation"] == 0.12


def test_a_radiator_stays_under_a_low_sill():
    g = json.loads(json.dumps(_F6["geometry"]))
    win = g["walls"][1]["elements"][0]
    win.update(sill_height=0.6, height=1.5)
    [b] = equipment_boxes([{"type": "radiator", "count": 1, "mount": "wall", "x": 0.5,
                            "confidence": 0.9, "wall_id": "1"}], g, [], _F6["ceiling_h"])
    assert b["elevation"] + b["height"] <= 0.6 - 0.04


def test_a_radiator_on_a_wall_without_a_window_stays_where_the_model_put_it():
    g = _F6["geometry"]
    [b] = equipment_boxes([{"type": "radiator", "count": 1, "mount": "wall", "x": 0.5,
                            "confidence": 0.9, "wall_id": "2"}], g, [], _F6["ceiling_h"])
    [ref] = equipment_boxes([{"type": "whiteboard", "count": 1, "mount": "wall", "x": 0.5,
                              "confidence": 0.9, "wall_id": "2"}], g, [], _F6["ceiling_h"])
    assert abs(b["x"] - ref["x"]) < 0.1 and abs(b["y"] - ref["y"]) < 0.1


# ── office 24fffda9 (2026-12-19): monitors on the conference table, a TV RoomPlan saw ─────────
_OF = json.loads((Path(__file__).parent / "fixtures" / "room_scan_24fffda9.json").read_text())
_OF_ENTRIES = [  # finish_analysis.objects as the model answered
    {"x": 0.6, "type": "monitor", "count": 3, "mount": "desk", "wall_id": "4", "height_m": 0.4, "confidence": 0.9},
    {"x": 0.5, "type": "pc", "count": 1, "mount": "desk", "wall_id": "4", "height_m": 0.8, "confidence": 0.9},
    {"x": 0.95, "type": "tv", "count": 1, "mount": "wall", "wall_id": "5", "confidence": 0.9},
    {"x": 0.9, "type": "tv", "count": 1, "mount": "wall", "wall_id": "4", "confidence": 0.7},
]


def _of_boxes(entries=_OF_ENTRIES, objects=None):
    objs = merge_table_rows(_OF["room_scan"]["objects"] if objects is None else objects)
    return equipment_boxes(entries, _OF["geometry"], objs, _OF["ceiling_h"])


def test_office_desk_items_go_onto_the_conference_table_not_a_desk_in_the_bookcase():
    boxes = _of_boxes()
    assert not any(b["type"] == "desk" for b in boxes)
    table = next(o for o in _OF["room_scan"]["objects"] if o["category"] == "table")
    on_desk = [b for b in boxes if b["type"] in ("monitor", "pc")]
    assert len(on_desk) == 4
    for b in on_desk:
        assert math.hypot(b["x"] - table["x"], b["y"] - table["y"]) <= table["width"] / 2 + 0.01
        assert b["elevation"] == pytest.approx(table["height"], abs=0.01)


def test_no_model_tv_when_roomplan_scanned_the_tv():
    assert not any(b["type"] == "tv" for b in _of_boxes())
    without = [o for o in _OF["room_scan"]["objects"] if o["category"] != "television"]
    assert sum(b["type"] == "tv" for b in _of_boxes(objects=without)) == 2


def test_a_desk_item_with_free_floor_there_still_gets_a_plain_desk():
    # the same answer with the bookcase and cabinet gone and the table a narrow desk row: nothing
    # stands there and no meeting table is near, so the old rule holds
    free = [o if o["category"] != "table" else {**o, "depth": 0.7}
            for o in _OF["room_scan"]["objects"] if o["category"] != "storage"]
    assert any(b["type"] == "desk" for b in _of_boxes(objects=free))


def test_a_desk_item_with_free_floor_by_the_meeting_table_goes_onto_it():
    # since daa356c3 (2026-12-19): the 1.38 m deep conference table 1.3 m off takes them
    free = [o for o in _OF["room_scan"]["objects"] if o["category"] != "storage"]
    assert not any(b["type"] == "desk" for b in _of_boxes(objects=free))


def test_a_four_legged_chair_is_never_made_an_office_chair():
    four = _chair(["ChairType.dining", "ChairLegType.four"])
    assert apply_chair_kind([four], "office", "ofis")[0]["subtype_override"] == "visitor_chair"
    assert apply_chair_kind([_chair()], "office", "ofis")[0]["subtype_override"] == "office_chair"
