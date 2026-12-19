"""app.tasks.wallpaper_flatten: a shop's new photo is measured in the background and evened out
only when it bands, through the card's own switch (backup first, ``image_rev`` up), and switching
it off on the card puts the upload back. Storage and the database are stubbed.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from unittest.mock import patch

import pytest

from app.models.wallpaper import Wallpaper
from app.services import wallpaper_flatten_queue as queue
from app.services.wallpaper_photo import backup_key_for, served_url, set_flattened
from app.tasks import wallpaper_flatten as task
from tests import _band_images as img

KEY = "wallpapers/new.jpg"


def _row(**kw) -> Wallpaper:
    w = Wallpaper(
        id=uuid.uuid4(), name="Yangi oboy", kind="oboy", store_id=uuid.uuid4(), storage_key=KEY,
        content_type="image/jpeg", size_bytes=10, sha256="a" * 64, status="pending",
        flattened=False, image_rev=0, created_at=datetime.now(timezone.utc),
    )
    for k, v in kw.items():
        setattr(w, k, v)
    return w


class _Result:
    def __init__(self, row):
        self.row = row

    def scalar_one_or_none(self):
        return self.row


class _Session:
    def __init__(self, row):
        self.row, self.committed, self.rolled_back = row, False, False

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def execute(self, stmt):
        return _Result(self.row)

    async def commit(self):
        self.committed = True

    async def rollback(self):
        self.rolled_back = True


class _Bucket:
    def __init__(self, files):
        self.files, self.writes = dict(files), []

    async def download(self, key):
        if key not in self.files:
            raise FileNotFoundError(key)
        return self.files[key]

    async def upload(self, data, key, content_type=""):
        self.writes.append(key)
        self.files[key] = data
        return f"/media/{key}"


@pytest.fixture
def bucket():
    b = _Bucket({})
    with patch("app.services.wallpaper_photo.download_file", side_effect=b.download), \
         patch("app.services.wallpaper_photo.upload_file", side_effect=b.upload):
        yield b


async def _run(row, key=KEY):
    session = _Session(row)
    out = await task.run_auto_flatten(str(row.id) if row else str(uuid.uuid4()), key, session_factory=lambda: session)
    return out, session


async def test_banded_photo_is_flattened_with_a_backup(bucket):
    original = img.banded()
    bucket.files[KEY] = original
    w = _row()
    out, session = await _run(w)
    assert out["status"] == "flattened" and out["after"] < out["before"]
    assert bucket.writes == [backup_key_for(KEY), KEY]
    assert bucket.files[backup_key_for(KEY)] == original and bucket.files[KEY] != original
    assert (w.flattened, w.image_rev) == (True, 1)
    assert session.committed
    assert served_url("/media/" + KEY, w.image_rev).endswith("?v=1")


async def test_switching_off_on_the_card_puts_the_upload_back(bucket):
    original = img.banded()
    bucket.files[KEY] = original
    w = _row()
    await _run(w)
    await set_flattened(w, False)
    assert bucket.files[KEY] == original
    assert (w.flattened, w.image_rev) == (False, 2)


async def test_even_photo_is_not_touched(bucket):
    bucket.files[KEY] = img.even()
    w = _row()
    out, _ = await _run(w)
    assert out["status"] == "skipped" and out["reason"] == "even"
    assert bucket.writes == [] and not w.flattened and w.image_rev == 0


async def test_stripes_are_not_touched(bucket):
    bucket.files[KEY] = img.stripes()
    w = _row()
    out, _ = await _run(w)
    assert out["reason"] == "stripes" and bucket.writes == []


async def test_known_stripes_pattern_is_not_touched(bucket):
    bucket.files[KEY] = img.banded()
    w = _row(ai_pattern="stripes")
    out, _ = await _run(w)
    assert out["reason"] == "stripes" and bucket.writes == []


async def test_a_flattening_that_makes_it_worse_is_not_written(bucket):
    bucket.files[KEY] = img.banded()
    w = _row()

    async def worse(data):
        return img.worse()

    with patch("app.services.wallpaper_photo.flattened_bytes", side_effect=worse):
        out, _ = await _run(w)
    assert out["reason"] == "no_gain" and out["after"] > out["before"]
    assert bucket.writes == [] and not w.flattened


@pytest.mark.parametrize("change", ["another_photo", "already_on", "deleted"])
async def test_a_row_that_changed_meanwhile_is_skipped(bucket, change):
    bucket.files[KEY] = img.banded()
    w = None if change == "deleted" else _row(
        storage_key="wallpapers/newer.jpg" if change == "another_photo" else KEY,
        flattened=change == "already_on",
    )
    out, _ = await _run(w)
    assert out == {"status": "skipped", "reason": "changed"}
    assert bucket.writes == []


async def test_unreadable_photo_fails_quietly(bucket):
    bucket.files[KEY] = b"not an image"
    w = _row()
    out, session = await _run(w)
    assert out == {"status": "failed"}
    assert bucket.writes == [] and session.rolled_back and not session.committed


class TestQueue:
    def test_only_a_shops_oboy_as_uploaded_is_queued(self):
        hooks = []
        with patch.object(queue, "run_after_commit", side_effect=lambda db, hook: hooks.append(hook)):
            queue.auto_flatten_after_commit(None, _row())
            queue.auto_flatten_after_commit(None, _row(store_id=None))  # a user's own covering
            queue.auto_flatten_after_commit(None, _row(kind="suvoq"))
            queue.auto_flatten_after_commit(None, _row(flattened=True))  # switched on in the form
        assert len(hooks) == 1

    async def test_the_hook_sends_the_row_and_its_photo(self):
        hooks, sent = [], []
        w = _row()
        with patch.object(queue, "run_after_commit", side_effect=lambda db, hook: hooks.append(hook)), \
             patch.object(queue, "enqueue_auto_flatten", side_effect=lambda *a: sent.append(a)):
            queue.auto_flatten_after_commit(None, w)
            await hooks[0]()
        assert sent == [(str(w.id), KEY)]

    def test_enqueue_never_raises(self, monkeypatch):
        def boom(*a, **k):
            raise RuntimeError("broker down")

        monkeypatch.setattr(task.auto_flatten_task, "delay", boom)
        queue.enqueue_auto_flatten("x", KEY)


async def test_a_photo_brightened_in_the_same_request_is_measured_from_its_base(bucket):
    """POST with brightness: the picture is already brightened when this runs. The measurement and
    the pre-flatten backup use the base (pre-tone), and the brightness is put back on top."""
    from app.services.wallpaper_photo import tone_base_key_for

    original = img.banded()
    bucket.files[tone_base_key_for(KEY)] = original
    bucket.files[KEY] = b"brightened copy, not the base"
    w = _row(brightness=1.4)
    out, _ = await _run(w)
    assert out["status"] == "flattened"
    assert bucket.files[backup_key_for(KEY)] == original
    flat = bucket.files[tone_base_key_for(KEY)]
    assert flat != original
    assert bucket.files[KEY] not in (flat, original)
    assert (w.flattened, w.brightness, w.image_rev) == (True, 1.4, 1)
