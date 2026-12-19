"""Finish analysis service: limits, one vision call, images deleted."""
from __future__ import annotations

import datetime
import json
import os

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-unit-tests-only-32chars!!")
os.environ.setdefault("AI_FEATURES_ENABLED", "true")
os.environ.setdefault("ANTHROPIC_API_KEY", "test-key")

from unittest.mock import AsyncMock, patch

import pytest
from fakeredis.aioredis import FakeRedis as AsyncFakeRedis

from app.services import room_finish as rf
from app.services.llm import (
    BudgetExceededError, LLMMessage, TextBlock, ToolUseBlock, _budget_key,
)


@pytest.fixture
def redis():
    r = AsyncFakeRedis()
    with patch("app.services.llm.get_redis", return_value=r):
        yield r


@pytest.fixture(autouse=True)
def work_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(rf, "FINISH_WORK_DIR", tmp_path)
    return tmp_path


def _wall(i, conf=0.8, color="#AABBCC"):
    return {"image_index": i, "kind": "paint", "color": color, "confidence": conf}


def _answer(walls, floor=None):
    return LLMMessage([ToolUseBlock(name="report_finish",
                                    input={"walls": walls, "floor": floor})])


IMGS = [(b"\xff\xd8aaa", "image/jpeg"), (b"\xff\xd8bbb", "image/jpeg"),
        (b"\x89PNGccc", "image/png")]


async def _count(redis, user, pool):
    v = await redis.get(_budget_key(user, pool))
    return int(v) if v else 0


async def test_photos_result_is_room_level_ALL():
    floor = {"type": "parquet", "color": "#112233", "confidence": 0.7}
    m = AsyncMock(return_value=_answer([_wall(0, 0.4), _wall(1, 0.9, "#010203")], floor))
    with patch("app.services.room_finish.call_llm", m):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                      images=IMGS[:2], wall_ids=None)
    assert set(res["walls"]) == {"ALL"}
    assert res["walls"]["ALL"]["color"] == "#010203"
    assert res["floor"]["type"] == "parquet"


async def test_frames_result_is_per_studio_wall():
    m = AsyncMock(return_value=_answer([_wall(0, 0.4), _wall(1, 0.9, "#010203"), _wall(2, 0.6)]))
    with patch("app.services.room_finish.call_llm", m):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=IMGS, wall_ids=["0", "0", "2"])
    assert set(res["walls"]) == {"0", "2"}
    assert res["walls"]["0"]["color"] == "#010203"


async def test_frames_drop_none_ids():
    m = AsyncMock(return_value=_answer([_wall(0), _wall(1)]))
    with patch("app.services.room_finish.call_llm", m):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=IMGS[:2], wall_ids=[None, "1"])
    assert set(res["walls"]) == {"1"}


async def test_images_deleted_after_analysis(work_dir):
    seen = {}

    async def fake(**kw):
        seen["files"] = [p for p in work_dir.rglob("*") if p.is_file()]
        return _answer([_wall(0)])

    with patch("app.services.room_finish.call_llm", AsyncMock(side_effect=fake)):
        await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                images=IMGS[:2], wall_ids=None)
    assert len(seen["files"]) == 2
    assert list(work_dir.rglob("*")) == []


async def test_images_deleted_when_model_fails(work_dir, redis):
    await rf.charge_finish("u", "r", "photos")
    m = AsyncMock(side_effect=RuntimeError("boom"))
    with patch("app.services.room_finish.call_llm", m):
        with pytest.raises(RuntimeError):
            await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                    images=IMGS, wall_ids=None)
    assert list(work_dir.rglob("*")) == []
    assert await _count(redis, "u", "finish_photos:r") == 0
    assert await _count(redis, "u", "finish_photos") == 0


async def test_failing_refund_does_not_mask_original_error(redis):
    m = AsyncMock(side_effect=RuntimeError("boom"))
    with patch("app.services.room_finish.call_llm", m), \
         patch("app.services.room_finish.refund_finish",
               AsyncMock(side_effect=ConnectionError("redis down"))):
        with pytest.raises(RuntimeError, match="boom"):
            await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                    images=IMGS, wall_ids=None)


async def test_result_has_full_contract():
    floor = {"type": "tile", "color": "#112233", "confidence": 0.7}
    m = AsyncMock(return_value=_answer([_wall(0)], floor))
    with patch("app.services.room_finish.call_llm", m):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                      images=IMGS[:1], wall_ids=None)
    assert res["source"] == "photos"
    ts = datetime.datetime.fromisoformat(res["analyzed_at"])
    assert ts.tzinfo is not None
    assert set(res) == {"source", "analyzed_at", "walls", "floor", "ceiling", "lights", "objects",
                        "chair_kind"}
    assert res["ceiling"] is None
    assert res["walls"]["ALL"]["kind"] == "paint"
    assert res["floor"] == floor


async def test_one_call_with_all_images():
    m = AsyncMock(return_value=_answer([_wall(0)]))
    with patch("app.services.room_finish.call_llm", m):
        await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                images=IMGS, wall_ids=None)
    m.assert_awaited_once()
    kw = m.await_args.kwargs
    assert kw["tool_choice"] == "report_finish"
    assert kw["tools"] == [rf.FINISH_TOOL]
    assert "user_id" not in kw or kw["user_id"] is None
    msgs = kw["messages"]
    assert len(msgs) == 1 and msgs[0]["role"] == "user"
    blocks = [b for b in msgs[0]["content"] if b["type"] == "image"]
    assert len(blocks) == len(IMGS)
    assert blocks[2]["source"]["media_type"] == "image/png"


async def test_plain_text_answer_is_failure_and_refunds(redis):
    await rf.charge_finish("u", "r", "photos")
    m = AsyncMock(return_value=LLMMessage([TextBlock(text="looks blue")]))
    with patch("app.services.room_finish.call_llm", m):
        with pytest.raises(rf.FinishAnswerError):
            await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                    images=IMGS, wall_ids=None)
    assert await _count(redis, "u", "finish_photos:r") == 0
    assert await _count(redis, "u", "finish_photos") == 0


async def test_room_limit_photos(redis):
    for _ in range(3):
        await rf.charge_finish("u", "r1", "photos")
    with pytest.raises(BudgetExceededError):
        await rf.charge_finish("u", "r1", "photos")
    await rf.charge_finish("u", "r2", "photos")
    assert await _count(redis, "u", "finish_photos:r1") == 3
    assert await _count(redis, "u", "finish_photos") == 4


async def test_user_limit_photos(redis):
    rooms = ["a", "b", "c", "d"]
    for i in range(10):
        await rf.charge_finish("u", rooms[i // 3], "photos")
    with pytest.raises(BudgetExceededError):
        await rf.charge_finish("u", "e", "photos")
    assert await _count(redis, "u", "finish_photos:e") == 0
    assert await _count(redis, "u", "finish_photos") == 10


async def test_frames_have_their_own_pool(redis):
    for i in range(10):
        await rf.charge_finish("u", f"r{i // 3}", "photos")
    with pytest.raises(BudgetExceededError):
        await rf.charge_finish("u", "x", "photos")
    for i in range(40):
        await rf.charge_finish("u", f"f{i // 3}", "scan_frames")
    with pytest.raises(BudgetExceededError):
        await rf.charge_finish("u", "fz", "scan_frames")


async def test_result_never_contains_image_bytes():
    m = AsyncMock(return_value=_answer([_wall(0)]))
    with patch("app.services.room_finish.call_llm", m):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                      images=IMGS, wall_ids=None)
    s = json.dumps(res)
    assert "base64" not in s and "data:" not in s


@pytest.mark.parametrize("source,walls,wall_ids", [
    ("photos", [{"image_index": 0, "kind": "marble", "color": "#AABBCC", "confidence": 0.9}], None),
    ("scan_frames", [_wall(0), _wall(1)], [None, None]),
])
async def test_answer_with_nothing_usable_is_failure_and_refunds(redis, source, walls, wall_ids):
    await rf.charge_finish("u", "r", source)
    m = AsyncMock(return_value=_answer(walls, {"type": "marble", "color": "#112233", "confidence": 0.9}))
    with patch("app.services.room_finish.call_llm", m):
        with pytest.raises(rf.FinishAnswerError):
            await rf.analyze_finish(user_id="u", room_id="r", source=source,
                                    images=IMGS[:2], wall_ids=wall_ids)
    assert await _count(redis, "u", f"finish_{source}:r") == 0
    assert await _count(redis, "u", f"finish_{source}") == 0


async def test_floor_only_answer_is_kept():
    floor = {"type": "parquet", "color": "#112233", "confidence": 0.7}
    m = AsyncMock(return_value=_answer([], floor))
    with patch("app.services.room_finish.call_llm", m):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                      images=IMGS[:1], wall_ids=None)
    assert res["walls"] == {} and res["floor"] == floor


async def test_stored_walls_have_no_image_index_and_call_has_timeout():
    m = AsyncMock(return_value=_answer([_wall(0)]))
    with patch("app.services.room_finish.call_llm", m):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                      images=IMGS[:1], wall_ids=None)
    assert "image_index" not in res["walls"]["ALL"]
    assert m.await_args.kwargs["timeout"] == 60


# ── every wall gets an answer (prod 2026-12-10: 6–7 frames → only 3 walls) ──
SIX = [(b"\xff\xd8" + bytes([i]), "image/jpeg") for i in range(6)]


def _images_in(kw):
    return [b for b in kw["messages"][0]["content"] if b["type"] == "image"]


def _texts_in(kw):
    return [b["text"] for b in kw["messages"][0]["content"] if b["type"] == "text"]


import re as _re

_LABEL = _re.compile(r"^Image (\d+) of (\d+), wall (\S+):$")


def _walls_labelled(kw):
    """The wall id of each image in one report_finish call, from its labels."""
    out = []
    for t in _texts_in(kw):
        m = _LABEL.match(t)
        if m:
            out.append(m.group(3))
    return out


class CopyingModel:
    """Answers one entry per image but gives every entry the colour of the call's
    FIRST image: what gpt-4o-mini did with many similar frames in one call (prod
    2026-12-10/11). Colours by wall id in *colours*. Records each call."""

    def __init__(self, colours, fail_for=()):
        self.colours, self.fail_for, self.calls = colours, set(fail_for), []

    async def __call__(self, **kw):
        self.calls.append(kw)
        walls = _walls_labelled(kw)
        if self.fail_for & set(walls):
            raise RuntimeError("boom")
        first = self.colours[walls[0]]
        return _answer([_wall(i, color=first) for i in range(len(walls))])


# ── one call per wall (prod d92686db, 2026-12-11: the dark back wall came back with the
# long walls' light grey; one call over every frame lets an answer stick to the wrong
# image) ─────────────────────────────────────────────────────────────────────
async def test_each_wall_gets_its_own_call_with_only_its_frames():
    ids = ["0", "7", "6", "0", "7"]
    model = CopyingModel({"0": "#C9C9C9", "6": "#C8C8C8", "7": "#4A4A4D"})
    imgs = SIX[:5]
    with patch("app.services.room_finish.call_llm", model):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=imgs, wall_ids=ids)
    assert sorted(tuple(_walls_labelled(kw)) for kw in model.calls) == [
        ("0", "0"), ("6",), ("7", "7")]
    for kw in model.calls:
        wid = _walls_labelled(kw)[0]
        sent = [b["source"]["data"] for b in _images_in(kw)]
        assert sent == [rf.base64.b64encode(imgs[i][0]).decode()
                        for i, w in enumerate(ids) if w == wid]
    assert res["walls"]["7"]["color"] == "#4A4A4D"  # not a long wall's grey
    assert res["walls"]["0"]["color"] == "#C9C9C9"
    assert res["walls"]["6"]["color"] == "#C8C8C8"


async def test_a_failing_wall_call_loses_only_that_wall_and_does_not_refund(redis):
    await rf.charge_finish("u", "r", "scan_frames")
    model = CopyingModel({"0": "#111111", "1": "#222222"}, fail_for={"1"})
    with patch("app.services.room_finish.call_llm", model):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=IMGS[:2], wall_ids=["0", "1"])
    assert set(res["walls"]) == {"0"}
    assert await _count(redis, "u", "finish_scan_frames:r") == 1


async def test_every_wall_call_failing_is_a_failure_and_refunds(redis):
    await rf.charge_finish("u", "r", "scan_frames")
    model = CopyingModel({"0": "#111111", "1": "#222222"}, fail_for={"0", "1"})
    with patch("app.services.room_finish.call_llm", model):
        with pytest.raises(Exception):
            await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                    images=IMGS[:2], wall_ids=["0", "1"])
    assert await _count(redis, "u", "finish_scan_frames:r") == 0


async def test_frames_on_no_wall_are_not_sent():
    model = CopyingModel({"0": "#111111"})
    with patch("app.services.room_finish.call_llm", model):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=IMGS[:2], wall_ids=[None, "0"])
    (kw,) = model.calls
    assert [b["source"]["data"] for b in _images_in(kw)] == [
        rf.base64.b64encode(IMGS[1][0]).decode()]
    assert set(res["walls"]) == {"0"}


async def test_photos_are_one_call():
    m = AsyncMock(return_value=_answer([_wall(0)]))
    with patch("app.services.room_finish.call_llm", m):
        await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                images=IMGS, wall_ids=None)
    m.assert_awaited_once()


async def test_wall_indexes_map_through_captured_wall_ids():
    """Router flow: frame wall_indexes → captured_wall_ids → Studio ids in the result."""
    from tests.test_room_finish import _convert
    _, conv = _convert("captured_room_rect.json")
    ids = rf.captured_wall_ids(conv.raw, conv.geometry.model_dump())
    wall_indexes = [3, 0, 2, 1]  # phone order differs from captured order
    wall_ids = [ids[i] for i in wall_indexes]
    model = CopyingModel({ids[cap]: f"#00000{cap}" for cap in wall_indexes})
    with patch("app.services.room_finish.call_llm", model):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=SIX[:4], wall_ids=wall_ids)
    assert set(res["walls"]) == set(ids)
    for cap in wall_indexes:
        assert res["walls"][ids[cap]]["color"] == f"#00000{cap}"


def test_wall_pattern_is_required_so_the_model_decides_on_every_wall():
    # gpt-4o-mini tends to fill only the required fields; the office's walnut stripes
    # never came back. "none" stays allowed for a plain wall.
    item = rf.FINISH_TOOL["input_schema"]["properties"]["walls"]["items"]
    assert "wall_pattern" in item["required"]
    assert "none" in item["properties"]["wall_pattern"]["properties"]["type"]["enum"]


async def test_floor_stays_null_when_no_frame_shows_it():
    m = AsyncMock(return_value=_answer([_wall(0), _wall(1)]))
    with patch("app.services.room_finish.call_llm", m):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=IMGS[:2], wall_ids=["0", "1"])
    assert res["floor"] is None
    assert set(res["walls"]) == {"0", "1"}


async def test_low_detail_and_room_for_every_entry(monkeypatch):
    monkeypatch.setattr(rf, "vision_model", lambda: "gpt-4o-mini")
    m = AsyncMock(return_value=_answer([_wall(i) for i in range(6)]))
    with patch("app.services.room_finish.call_llm", m):
        await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                images=SIX, wall_ids=["0", "1", "2", "3", "4", "5"])
    assert m.await_count == 6  # one call per wall
    for call in m.await_args_list:
        kw = call.kwargs
        assert all(b["detail"] == "low" for b in _images_in(kw))
        assert kw["max_tokens"] >= 60
        assert "exactly 1 wall entries" in _texts_in(kw)[0]
    assert rf._max_tokens(24) >= 24 * 60  # 24 frames × ~45 tokens must fit at the cap


async def test_gemini_gets_no_detail_key(monkeypatch):
    monkeypatch.setattr(rf, "vision_model", lambda: "gemini-2.5-flash-lite")
    m = AsyncMock(return_value=_answer([_wall(0)]))
    with patch("app.services.room_finish.call_llm", m):
        await rf.analyze_finish(user_id="u", room_id="r", source="photos",
                                images=IMGS[:1], wall_ids=None)
    assert "detail" not in _images_in(m.await_args.kwargs)[0]


def test_openai_conversion_passes_detail():
    from app.services.llm import _to_openai_messages
    msgs = _to_openai_messages([{"role": "user", "content": [
        {"type": "image", "detail": "low",
         "source": {"type": "base64", "media_type": "image/jpeg", "data": "AA=="}},
        {"type": "image",
         "source": {"type": "base64", "media_type": "image/jpeg", "data": "AA=="}},
    ]}])
    parts = msgs[0]["content"]
    assert parts[0]["image_url"]["detail"] == "low"
    assert "detail" not in parts[1]["image_url"]


async def test_pattern_reaches_the_result_and_prompt_asks_for_it():
    stripes = {"type": "stripes", "accent_color": "#6B4A2E", "accent_kind": "wood",
               "accent_width_m": 0.6, "spacing_m": 2.0, "orientation": "vertical"}
    m = AsyncMock(return_value=_answer([{**_wall(0), "kind": "other", "wall_pattern": stripes}]))
    with patch("app.services.room_finish.call_llm", m):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=IMGS[:1], wall_ids=["0"])
    assert res["walls"]["0"]["pattern"] == stripes
    prompt = _texts_in(m.await_args.kwargs)[0]
    assert "wall_pattern" in prompt and "stripes" in prompt and "panels" in prompt


def test_max_tokens_has_room_for_a_pattern_on_every_entry():
    # A wall entry with a pattern is ~90 tokens.
    assert rf._max_tokens(24) >= 24 * 110


async def test_frames_infer_the_opposite_wall_pattern_from_the_room_geometry():
    stripes = {"type": "stripes", "accent_color": "#6B4A2E", "accent_kind": "wood",
               "accent_width_m": 0.2, "spacing_m": 0.6, "orientation": "vertical"}
    answers = {
        "1": _answer([{**_wall(0, color="#D1CFCF"), "kind": "other", "wall_pattern": stripes}]),
        "3": _answer([{**_wall(0, color="#D6D2C4"), "kind": "other",
                       "wall_pattern": {"type": "none"}}]),
    }

    async def fake(**kw):
        text = _texts_in(kw)[0] + " ".join(_texts_in(kw))
        return answers["1"] if "wall 1" in text else answers["3"]

    geometry = {"vertices": [[0, 0], [5.45, 0], [5.45, 11.1], [0, 11.1]],
                "walls": [{"id": "0"}, {"id": "1"}, {"id": "2"}, {"id": "3"}]}
    with patch("app.services.room_finish.call_llm", AsyncMock(side_effect=fake)):
        res = await rf.analyze_finish(user_id="u", room_id="r", source="scan_frames",
                                      images=IMGS[:2], wall_ids=["1", "3"], geometry=geometry)
    assert res["walls"]["1"]["pattern"] == stripes
    assert res["walls"]["3"]["pattern"] == {**stripes, "inferred": True}
