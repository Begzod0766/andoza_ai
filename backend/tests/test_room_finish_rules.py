"""Rules the finish prompts give the vision model, and what they add to the answer (mocked LLM only).

The real living room f6bae692 (2026-12-18): marble-look wallpaper on all four walls came back as
wallpaper, «other» and tile; a two-level plasterboard ceiling with a cornice and spots as «plain»;
a chandelier, 8+ spots and a radiator under the window were never reported.
"""
from __future__ import annotations

import os

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-unit-tests-only-32chars!!")
os.environ.setdefault("AI_FEATURES_ENABLED", "true")
os.environ.setdefault("ANTHROPIC_API_KEY", "test-key")

from unittest.mock import patch

import pytest

from app.services import room_finish as rf
from app.services import room_scan_extras as rx
from app.services.llm import LLMMessage, ToolUseBlock


@pytest.fixture(autouse=True)
def work_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(rf, "FINISH_WORK_DIR", tmp_path)
    monkeypatch.setattr(rf, "vision_model", lambda: "gpt-4o-mini")
    return tmp_path


WALL = [(b"\xff\xd8w0", "image/jpeg")]
CEIL = (b"\xff\xd8c0", "image/jpeg", "ceiling")
_WALL_ANSWER = {"walls": [{"image_index": 0, "kind": "oboy", "color": "#E1CFC5",
                           "wall_pattern": {"type": "none"}, "mural": {"present": False},
                           "confidence": 0.9}],
                "objects": [{"type": "radiator", "count": 1, "mount": "wall", "x": 0.5,
                             "height_m": 0.1, "confidence": 0.8}],
                "chairs": "none"}
_TIERED = {"kind": "plain", "color": "#D0D0D0", "tiered": True, "confidence": 0.8}


class FakeLLM:
    def __init__(self, surfaces=None):
        self.surfaces = surfaces if surfaces is not None else {
            "ceiling": _TIERED, "projectors": 0, "lights": {"chandeliers": 1, "spots": 9}}
        self.calls: dict[str, list[dict]] = {}

    async def __call__(self, **kw):
        tool = kw["tool_choice"]
        self.calls.setdefault(tool, []).append(kw)
        return LLMMessage([ToolUseBlock(name=tool, input=_WALL_ANSWER if tool == "report_finish"
                                        else self.surfaces)])


def _prompt(kw) -> str:
    return next(b["text"] for b in kw["messages"][0]["content"] if b["type"] == "text")


async def _run(fake, room_type=None, surfaces=(CEIL,)):
    with patch("app.services.room_finish.call_llm", fake):
        return await rf.analyze_finish(
            user_id="u", room_id="r", source="scan_frames", images=list(WALL), wall_ids=["0"],
            surface_images=list(surfaces), room_type=room_type)


# ── wall rules ────────────────────────────────────────────────────────────
async def test_wall_prompt_tells_marble_wallpaper_from_real_tile():
    fake = FakeLLM()
    await _run(fake)
    p = _prompt(fake.calls["report_finish"][0]).lower()
    for words in (("grout", "joints"), ("marble",), ("decorative plaster",), ("uzbekistan",),
                  ("bathroom", "kitchen")):
        assert all(w in p for w in words), words
    assert "no grout" in p


async def test_wall_calls_are_told_a_dry_rooms_type():
    fake = FakeLLM()
    await _run(fake, room_type="mehmonxona")
    p = _prompt(fake.calls["report_finish"][0]).lower()
    assert "living room" in p and "tile" in p and "rare" in p


@pytest.mark.parametrize("room_type", ["hammom", "oshxona", None, "nonsense"])
def test_room_type_note_is_silent_where_tile_is_normal(room_type):
    assert rf.room_type_note(room_type) == ""


@pytest.mark.parametrize("room_type,name", [("yotoqxona", "bedroom"), ("bolalar", "children"),
                                            ("kabinet", "study"), ("ofis", "office"),
                                            ("sinf", "classroom"), ("mehmonxona", "living room")])
def test_room_type_note_names_every_dry_room(room_type, name):
    assert name in rf.room_type_note(room_type).lower()


async def test_wall_prompt_asks_for_radiators_and_the_answer_keeps_them():
    fake = FakeLLM()
    res = await _run(fake)
    assert "radiator" in _prompt(fake.calls["report_finish"][0]).lower()
    assert [o["type"] for o in res["objects"]] == ["radiator"]
    assert res["objects"][0]["mount"] == "wall"


def test_radiator_is_an_equipment_type_with_a_box():
    assert "radiator" in rx.EQUIPMENT_TYPES
    assert rx.EQUIPMENT_LABELS["radiator"] == "Radiator"
    assert rx.DEFAULT_MOUNT["radiator"] == "wall"
    w, d, h = rx.SIZES["radiator"]
    assert 0.4 <= w <= 1.2 and d <= 0.15 and 0.3 <= h <= 0.7
    enum = rf.FINISH_TOOL["input_schema"]["properties"]["objects"]["items"]["properties"]["type"]["enum"]
    assert "radiator" in enum


# ── ceiling and lights ────────────────────────────────────────────────────
async def test_surface_prompt_describes_a_two_level_ceiling_and_lights():
    fake = FakeLLM()
    await _run(fake)
    p = _prompt(fake.calls["report_surfaces"][0]).lower()
    for w in ("two-level", "plasterboard", "cornice", "chandelier", "spot"):
        assert w in p, w


async def test_tiered_ceiling_and_light_counts_are_kept():
    res = await _run(FakeLLM())
    assert res["ceiling"] == _TIERED
    assert res["lights"] == {"chandeliers": 1, "spots": 9}


def test_surfaces_tool_asks_for_tiered_and_lights():
    props = rf.SURFACES_TOOL["input_schema"]["properties"]
    assert props["ceiling"]["properties"]["tiered"]["type"] == "boolean"
    assert "tiered" in props["ceiling"]["required"]
    lights = props["lights"]["properties"]
    assert lights["chandeliers"]["type"] == "integer" and lights["spots"]["type"] == "integer"
    assert "lights" in rf.SURFACES_TOOL["input_schema"]["required"]


@pytest.mark.parametrize("answer,want", [
    ({"chandeliers": 1, "spots": 9}, {"chandeliers": 1, "spots": 9}),
    ({"chandeliers": 2.6, "spots": "8"}, {"chandeliers": 3, "spots": 0}),
    ({"chandeliers": -1, "spots": 500}, {"chandeliers": 0, "spots": rf.MAX_SPOTS}),
    ({"chandeliers": 0, "spots": 0}, None),
    ("junk", None),
    (None, None),
])
def test_parse_lights(answer, want):
    assert rf.parse_lights({"lights": answer}) == want


def test_tiered_must_be_a_boolean():
    c = rf.parse_surface_answer({"ceiling": {**_TIERED, "tiered": "yes"}})[1]
    assert "tiered" not in c
    c = rf.parse_surface_answer({"ceiling": {**_TIERED, "tiered": False}})[1]
    assert c["tiered"] is False


async def test_without_ceiling_frames_lights_are_null():
    res = await _run(FakeLLM(), surfaces=())
    assert res["lights"] is None
