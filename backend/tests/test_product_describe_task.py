"""app.tasks.product_describe: a live product is described from its picture; vision only when switched on."""
import io
import uuid
from types import SimpleNamespace

import pytest
from PIL import Image

from app.config import settings
from app.services import product_describe_queue as queue
from app.tasks import product_describe as task


def _png(hex_: str) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (40, 40), hex_).save(buf, "PNG")
    return buf.getvalue()


class _Result:
    def __init__(self, row):
        self.row = row

    def scalar_one_or_none(self):
        return self.row


class _Session:
    def __init__(self, row):
        self.row, self.updates, self.committed = row, [], False

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def execute(self, stmt):
        if stmt.__class__.__name__ == "Update":
            self.updates.append(stmt.compile().params)
            return None
        return _Result(self.row)

    async def commit(self):
        self.committed = True


def _factory(row):
    session = _Session(row)
    return session, (lambda: session)


async def test_live_wallpaper_gets_colours_without_vision(monkeypatch):
    row = SimpleNamespace(id=uuid.uuid4(), storage_key="wallpapers/x.png")
    session, factory = _factory(row)
    monkeypatch.setattr(task.pd, "load_picture", lambda kind, r: _async(_png("#24452c")))
    asked = []
    monkeypatch.setattr(task.pd, "describe_pattern", lambda *a: asked.append(a))
    monkeypatch.setattr(settings, "AI_DESCRIBE_VISION", False)
    out = await task.run_describe("oboy", str(row.id), session_factory=factory)
    assert out["status"] == "described"
    assert asked == []
    assert session.committed and session.updates[0]["ai_colors"]
    assert session.updates[0]["ai_pattern"] is None


async def test_not_eligible_is_skipped():
    session, factory = _factory(None)
    out = await task.run_describe("oboy", str(uuid.uuid4()), session_factory=factory)
    assert out == {"status": "skipped"}
    assert session.updates == []


async def test_floor_without_face_is_skipped(monkeypatch):
    row = SimpleNamespace(id=uuid.uuid4(), category="plitka", texture_url=None, tile_w_mm=None, tile_h_mm=None)
    session, factory = _factory(row)
    out = await task.run_describe("material", str(row.id), session_factory=factory)
    assert out == {"status": "skipped"}


async def test_vision_switched_on_reads_the_pattern(monkeypatch):
    row = SimpleNamespace(id=uuid.uuid4(), storage_key="wallpapers/x.png")
    session, factory = _factory(row)
    monkeypatch.setattr(task.pd, "load_picture", lambda kind, r: _async(_png("#24452c")))

    async def vision(image, kind):
        return "floral"
    monkeypatch.setattr(task.pd, "describe_pattern", vision)
    monkeypatch.setattr(settings, "AI_DESCRIBE_VISION", True)
    out = await task.run_describe("oboy", str(row.id), session_factory=factory)
    assert out["ai_pattern"] == "floral"


async def test_broken_picture_writes_nothing(monkeypatch):
    row = SimpleNamespace(id=uuid.uuid4(), storage_key="wallpapers/x.png")
    session, factory = _factory(row)
    monkeypatch.setattr(task.pd, "load_picture", lambda kind, r: _async(b"not an image"))
    out = await task.run_describe("oboy", str(row.id), session_factory=factory)
    assert out == {"status": "failed"}
    assert session.updates == []


def test_only_floor_materials_are_queued(monkeypatch):
    queued = []
    monkeypatch.setattr(queue, "enqueue_describe_after_commit", lambda db, kind, rid: queued.append((kind, rid)))
    queue.describe_material_after_commit(None, SimpleNamespace(id="a", category="boyoq"))
    queue.describe_material_after_commit(None, SimpleNamespace(id="b", category="plitka"))
    assert queued == [("material", "b")]


def test_enqueue_never_raises(monkeypatch):
    def boom(*a):
        raise RuntimeError("broker down")
    monkeypatch.setattr(task.describe_product_task, "delay", boom)
    queue.enqueue_describe("oboy", "x")


async def _async(value):
    return value
