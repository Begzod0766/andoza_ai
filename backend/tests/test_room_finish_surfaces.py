"""Floor and ceiling frames of a LiDAR scan (owner's office, 2026-12-11): a carpet read as
«tile» or not at all, a black open-grid ceiling never analysed, a dark back wall read light grey.

The fake LLM answers by tool, so the order of the two concurrent calls does not matter.
"""
from __future__ import annotations

import os

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-unit-tests-only-32chars!!")
os.environ.setdefault("AI_FEATURES_ENABLED", "true")
os.environ.setdefault("ANTHROPIC_API_KEY", "test-key")

from unittest.mock import patch

import pytest
from fakeredis.aioredis import FakeRedis as AsyncFakeRedis

from app.services import room_finish as rf
from app.services.llm import LLMMessage, ToolUseBlock, _budget_key


@pytest.fixture
def redis():
    r = AsyncFakeRedis()
    with patch("app.services.llm.get_redis", return_value=r):
        yield r


@pytest.fixture(autouse=True)
def work_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(rf, "FINISH_WORK_DIR", tmp_path)
    monkeypatch.setattr(rf, "vision_model", lambda: "gpt-4o-mini")
    return tmp_path


WALL_IMGS = [(b"\xff\xd8w0", "image/jpeg"), (b"\xff\xd8w1", "image/jpeg")]
FLOOR = (b"\xff\xd8f0", "image/jpeg", "floor")
CEIL = (b"\xff\xd8c0", "image/jpeg", "ceiling")
CARPET = {"type": "carpet", "color": "#9A9A98", "confidence": 0.8}
GRID = {"kind": "grid", "color": "#1C1C1C", "confidence": 0.7}


def _wall(i, color="#C8C8C4"):
    return {"image_index": i, "kind": "paint", "color": color, "confidence": 0.8}


class FakeLLM:
    """Answers report_finish and report_surfaces with what it was given; records each call."""

    def __init__(self, walls=None, wall_floor=None, surfaces=None, surfaces_error=None):
        self.walls = walls if walls is not None else [_wall(0), _wall(1)]
        self.wall_floor = wall_floor
        self.surfaces = surfaces if surfaces is not None else {"floor": CARPET, "ceiling": GRID}
        self.surfaces_error = surfaces_error
        self.calls: dict[str, list[dict]] = {}

    async def __call__(self, **kw):
        tool = kw["tool_choice"]
        self.calls.setdefault(tool, []).append(kw)
        if tool == "report_finish":
            return LLMMessage([ToolUseBlock(name=tool,
                                            input={"walls": self.walls, "floor": self.wall_floor})])
        if self.surfaces_error:
            raise self.surfaces_error
        return LLMMessage([ToolUseBlock(name=tool, input=self.surfaces)])


def _images(kw):
    return [b for b in kw["messages"][0]["content"] if b["type"] == "image"]


def _texts(kw):
    return [b["text"] for b in kw["messages"][0]["content"] if b["type"] == "text"]


async def _run(fake, images=WALL_IMGS, wall_ids=("0", "1"), surfaces=(FLOOR, CEIL)):
    with patch("app.services.room_finish.call_llm", fake):
        return await rf.analyze_finish(
            user_id="u", room_id="r", source="scan_frames", images=list(images),
            wall_ids=list(wall_ids), surface_images=list(surfaces))


# ── tool and parsing ──────────────────────────────────────────────────────
def test_floor_types_include_carpet_and_ceiling_kinds():
    assert "carpet" in rf.FLOOR_TYPES
    assert set(rf.CEILING_KINDS) == {"plain", "grid", "panels", "stretch", "other"}
    props = rf.SURFACES_TOOL["input_schema"]["properties"]
    assert props["floor"]["properties"]["type"]["enum"] == list(rf.FLOOR_TYPES)
    assert props["ceiling"]["properties"]["kind"]["enum"] == list(rf.CEILING_KINDS)
    # report_finish's floor takes carpet too (old clients: the floor only from wall frames).
    assert "carpet" in rf.FINISH_TOOL["input_schema"]["properties"]["floor"]["properties"]["type"]["enum"]


def test_surfaces_tool_is_portable():
    def walk(node):
        if isinstance(node, dict):
            for k, v in node.items():
                yield k, v
                yield from walk(v)
        elif isinstance(node, list):
            for v in node:
                yield from walk(v)
    found = list(walk(rf.SURFACES_TOOL["input_schema"]))
    assert not [k for k, _ in found if k == "pattern"]
    assert not [v for k, v in found if k == "type" and isinstance(v, list)]


def test_parse_surfaces_keeps_valid_and_drops_junk():
    assert rf.parse_surface_answer({"floor": CARPET, "ceiling": GRID}) == (CARPET, GRID)
    assert rf.parse_surface_answer({"floor": {"type": "marble", "color": "#111111", "confidence": 1},
                                    "ceiling": {"kind": "grid", "color": "black", "confidence": 1}}) \
        == (None, None)
    floor, ceiling = rf.parse_surface_answer({"ceiling": {"kind": "stretch", "color": "#FFFFFF",
                                                          "confidence": 9}})
    assert floor is None and ceiling == {"kind": "stretch", "color": "#FFFFFF", "confidence": 1.0}
    with pytest.raises(rf.FinishAnswerError):
        rf.parse_surface_answer("nope")


# ── analysis ──────────────────────────────────────────────────────────────
async def test_floor_and_ceiling_come_from_their_own_high_detail_call():
    fake = FakeLLM(wall_floor={"type": "tile", "color": "#EEEEEE", "confidence": 0.9})
    res = await _run(fake)
    assert res["floor"] == CARPET  # the floor frames win over a floor glimpsed in wall frames
    assert res["ceiling"] == GRID
    assert set(res["walls"]) == {"0", "1"}

    assert len(fake.calls["report_finish"]) == 2  # one per wall
    for walls_kw in fake.calls["report_finish"]:
        assert len(_images(walls_kw)) == 1
        assert all(b["detail"] == "low" for b in _images(walls_kw))

    (surf_kw,) = fake.calls["report_surfaces"]
    assert surf_kw["tools"] == [rf.SURFACES_TOOL]
    imgs = _images(surf_kw)
    assert [b["source"]["data"] for b in imgs] == [
        rf.base64.b64encode(FLOOR[0]).decode(), rf.base64.b64encode(CEIL[0]).decode()]
    assert all(b["detail"] == "high" for b in imgs)
    texts = _texts(surf_kw)
    assert "Image 0 of 2, floor:" in texts and "Image 1 of 2, ceiling:" in texts


async def test_surface_prompt_names_floor_materials_and_ceiling_kinds():
    fake = FakeLLM()
    await _run(fake)
    prompt = _texts(fake.calls["report_surfaces"][0])[0].lower()
    for word in ("carpet", "tile", "laminate", "concrete", "grid", "stretch", "lights"):
        assert word in prompt, word


async def test_wall_prompt_asks_for_the_dominant_colour_not_screens_or_highlights():
    fake = FakeLLM()
    await _run(fake)
    prompt = _texts(fake.calls["report_finish"][0])[0].lower()
    for word in ("dominant", "largest", "tv", "screen", "lights", "highlight", "furniture"):
        assert word in prompt, word


async def test_failing_surface_call_keeps_walls_and_wall_floor_without_refund(redis):
    await rf.charge_finish("u", "r", "scan_frames")
    wall_floor = {"type": "laminate", "color": "#806040", "confidence": 0.6}
    fake = FakeLLM(wall_floor=wall_floor, surfaces_error=RuntimeError("boom"))
    res = await _run(fake)
    assert set(res["walls"]) == {"0", "1"}
    assert res["floor"] == wall_floor and res["ceiling"] is None
    assert int(await redis.get(_budget_key("u", "finish_scan_frames:r"))) == 1


async def test_only_surface_frames_make_one_call():
    fake = FakeLLM()
    res = await _run(fake, images=[], wall_ids=[])
    assert "report_finish" not in fake.calls
    assert res["walls"] == {} and res["floor"] == CARPET and res["ceiling"] == GRID


async def test_ceiling_only_answer_is_kept():
    fake = FakeLLM(walls=[], surfaces={"ceiling": GRID})
    res = await _run(fake, images=[], wall_ids=[], surfaces=[CEIL])
    assert res["ceiling"] == GRID and res["floor"] is None


async def test_nothing_usable_anywhere_fails_and_refunds(redis):
    await rf.charge_finish("u", "r", "scan_frames")
    fake = FakeLLM(walls=[], surfaces={})
    with pytest.raises(rf.FinishAnswerError):
        await _run(fake, images=[], wall_ids=[])
    assert await redis.get(_budget_key("u", "finish_scan_frames:r")) in (None, b"0")


async def test_without_surface_frames_there_is_no_surface_call_and_ceiling_is_null():
    fake = FakeLLM()
    res = await _run(fake, surfaces=[])
    assert "report_surfaces" not in fake.calls
    assert res["ceiling"] is None


async def test_photos_ignore_surface_images():
    fake = FakeLLM()
    with patch("app.services.room_finish.call_llm", fake):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                      images=WALL_IMGS, wall_ids=None, surface_images=[FLOOR])
    assert "report_surfaces" not in fake.calls
    assert res["ceiling"] is None


async def test_surface_images_are_deleted(work_dir):
    seen = []

    class Spy(FakeLLM):
        async def __call__(self, **kw):
            seen.extend(p.name for p in work_dir.rglob("*") if p.is_file())
            return await super().__call__(**kw)

    await _run(Spy())
    assert seen  # the images were on disk during the calls
    assert not [p for p in work_dir.rglob("*") if p.is_file()]


# ── counts in the log (2026-12-11: a scan came back with no floor, no ceiling and no
# pattern, and the logs could not tell which step lost them) ─────────────────────
def _event(logs, name):
    found = [e for e in logs if e["event"] == name]
    assert len(found) == 1, [e["event"] for e in logs]
    return found[0]


async def test_log_counts_frames_per_surface():
    from structlog.testing import capture_logs
    with capture_logs() as logs:
        await _run(FakeLLM(), surfaces=(FLOOR, CEIL, (b"\xff\xd8f1", "image/jpeg", "floor")))
    e = _event(logs, "finish_request")
    assert (e["walls"], e["floor"], e["ceiling"]) == (2, 2, 1)


async def test_log_says_when_the_phone_sent_no_floor_or_ceiling_frame():
    # The payload the app sent for the office when the user never looked 50° down or up.
    from structlog.testing import capture_logs
    with capture_logs() as logs:
        res = await _run(FakeLLM(), surfaces=())
    e = _event(logs, "finish_request")
    assert (e["walls"], e["floor"], e["ceiling"]) == (2, 0, 0)
    assert res["floor"] is None and res["ceiling"] is None


async def test_log_counts_parsed_wall_fields_and_dropped_patterns():
    from structlog.testing import capture_logs
    stripes = {"type": "stripes", "accent_color": "#5A3A22", "accent_kind": "wood",
               "accent_width_m": 0.12, "spacing_m": 1.2, "orientation": "vertical"}
    # A missing width is filled in since 2026-12-11; an unknown type is still dropped.
    unknown = {**stripes, "type": "polka_dots"}
    by_wall = {"0": stripes, "1": unknown}

    class PerWall(FakeLLM):
        async def __call__(self, **kw):
            if kw["tool_choice"] == "report_finish":
                wid = _texts(kw)[1].split("wall ")[1].rstrip(":")
                return LLMMessage([ToolUseBlock(name="report_finish", input={"walls": [
                    {**_wall(0), "kind": "other", "wall_pattern": by_wall[wid]}]})])
            return await super().__call__(**kw)

    with capture_logs() as logs:
        await _run(PerWall())
    e = _event(logs, "finish_walls_parsed")
    assert e["entries"] == 2
    assert e["kinds"] == {"other": 2}
    assert (e["patterns_given"], e["patterns_kept"]) == (2, 1)
    # Counts only: never a colour or anything else from the answer.
    assert "#5A3A22" not in repr(logs) and "#C8C8C4" not in repr(logs)
