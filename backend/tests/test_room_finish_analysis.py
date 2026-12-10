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
    assert set(res) == {"source", "analyzed_at", "walls", "floor"}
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
    m = AsyncMock(return_value=_answer(walls, {"type": "carpet", "color": "#112233", "confidence": 0.9}))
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
