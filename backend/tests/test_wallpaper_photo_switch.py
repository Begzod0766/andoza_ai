"""The «Fotoni tekislash» switch on one wallpaper: on writes the evened-out photo, off puts it back.

Rooms keep a wallpaper's picture URL in their saved design, so the file is rewritten IN PLACE under
its own key, and the picture as it was is copied to ``wallpapers/pre-flatten/…`` FIRST: a crash in
between leaves the old picture in place and a backup to restore from. The public URL gains a
``?v=`` that changes on every switch, because /media is served ``immutable`` for a year and a
browser that has the old bytes would otherwise never ask again. Storage is stubbed.
"""
from __future__ import annotations

import io
import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import numpy as np
import pytest
from PIL import Image

from app.models.wallpaper import Wallpaper
from app.services.wallpaper_photo import (
    FlattenUnavailable,
    backup_key_for,
    served_url,
    set_brightness,
    set_flattened,
    tone_base_key_for,
)


def _photo() -> bytes:
    y, x = np.mgrid[0:300, 0:400]
    base = 170 + 15 * np.sin(x / 5.0) * np.cos(y / 7.0) + 10 * (y < 20)
    buf = io.BytesIO()
    Image.fromarray(np.clip(np.stack([base] * 3, -1), 0, 255).astype(np.uint8)).save(buf, "JPEG", quality=95)
    return buf.getvalue()


def _wp(**kw) -> Wallpaper:
    w = Wallpaper(
        id=uuid.uuid4(), name="Asl oboy", kind="oboy", storage_key="wallpapers/abc.jpg",
        content_type="image/jpeg", size_bytes=10, sha256="a" * 64, status="approved",
        flattened=False, image_rev=0, created_at=datetime.now(timezone.utc),
    )
    for k, v in kw.items():
        setattr(w, k, v)
    return w


class Store:
    """An in-memory bucket that records the order of writes."""

    def __init__(self, files: dict[str, bytes]):
        self.files = dict(files)
        self.writes: list[str] = []

    async def download(self, key: str) -> bytes:
        if key not in self.files:
            raise FileNotFoundError(key)
        return self.files[key]

    async def upload(self, data: bytes, key: str, content_type: str = "") -> str:
        self.writes.append(key)
        self.files[key] = data
        return f"/media/{key}"


@pytest.fixture
def store():
    s = Store({"wallpapers/abc.jpg": _photo()})
    with patch("app.services.wallpaper_photo.download_file", side_effect=s.download), \
         patch("app.services.wallpaper_photo.upload_file", side_effect=s.upload):
        yield s


def test_backup_key_keeps_the_name():
    assert backup_key_for("wallpapers/abc.jpg") == "wallpapers/pre-flatten/abc.jpg"


async def test_on_backs_up_first_then_writes_in_place(store):
    original = store.files["wallpapers/abc.jpg"]
    w = _wp()
    await set_flattened(w, True)
    assert store.writes == ["wallpapers/pre-flatten/abc.jpg", "wallpapers/abc.jpg"]
    assert store.files["wallpapers/pre-flatten/abc.jpg"] == original
    assert store.files["wallpapers/abc.jpg"] != original
    assert store.files["wallpapers/abc.jpg"][:3] == b"\xff\xd8\xff"
    assert (w.flattened, w.image_rev) == (True, 1)


async def test_off_restores_the_backup(store):
    original = store.files["wallpapers/abc.jpg"]
    w = _wp()
    await set_flattened(w, True)
    await set_flattened(w, False)
    assert store.files["wallpapers/abc.jpg"] == original
    assert (w.flattened, w.image_rev) == (False, 2)


async def test_switching_to_where_it_already_is_writes_nothing(store):
    w = _wp()
    await set_flattened(w, False)
    assert store.writes == [] and w.image_rev == 0


async def test_a_second_on_never_backs_up_a_flattened_copy(store):
    """Off then on again: the backup is still the photo as uploaded, not a flattened one."""
    original = store.files["wallpapers/abc.jpg"]
    w = _wp()
    await set_flattened(w, True)
    await set_flattened(w, False)
    await set_flattened(w, True)
    assert store.files["wallpapers/pre-flatten/abc.jpg"] == original


async def test_a_picture_kept_elsewhere_is_refused(store):
    w = _wp(storage_key="https://example.com/x.jpg")
    with pytest.raises(FlattenUnavailable):
        await set_flattened(w, True)
    assert store.writes == [] and w.flattened is False


async def test_an_unreadable_picture_is_refused_and_untouched(store):
    store.files["wallpapers/abc.jpg"] = b"not an image"
    w = _wp()
    with pytest.raises(FlattenUnavailable):
        await set_flattened(w, True)
    assert store.writes == [] and w.flattened is False


def test_served_url_changes_with_every_switch():
    assert served_url("https://x/media/wallpapers/abc.jpg", 0) == "https://x/media/wallpapers/abc.jpg"
    assert served_url("https://x/media/wallpapers/abc.jpg", 2) == "https://x/media/wallpapers/abc.jpg?v=2"


# ── Brightness (spec 2026-12-19-wallpaper-brightness) ─────────────────────────


def _mean(data: bytes) -> float:
    return float(np.asarray(Image.open(io.BytesIO(data)).convert("L")).mean())


async def test_brightness_backs_up_the_base_first_then_writes_in_place(store):
    original = store.files["wallpapers/abc.jpg"]
    w = _wp()
    await set_brightness(w, 1.3)
    assert store.writes == ["wallpapers/pre-tone/abc.jpg", "wallpapers/abc.jpg"]
    assert store.files["wallpapers/pre-tone/abc.jpg"] == original
    assert _mean(store.files["wallpapers/abc.jpg"]) > _mean(original) + 15
    assert (w.brightness, w.image_rev) == (1.3, 1)
    assert tone_base_key_for("wallpapers/abc.jpg") == "wallpapers/pre-tone/abc.jpg"


async def test_brightness_never_stacks(store):
    """1.3 then 1.3 again (or 1.6 then 1.3) is always computed from the base."""
    w = _wp()
    await set_brightness(w, 1.3)
    once = store.files["wallpapers/abc.jpg"]
    await set_brightness(w, 1.6)
    await set_brightness(w, 1.3)
    assert abs(_mean(store.files["wallpapers/abc.jpg"]) - _mean(once)) < 1.0
    assert w.image_rev == 3


async def test_back_to_one_restores_the_base_exactly(store):
    original = store.files["wallpapers/abc.jpg"]
    w = _wp()
    await set_brightness(w, 0.7)
    await set_brightness(w, 1.0)
    assert store.files["wallpapers/abc.jpg"] == original
    assert (w.brightness, w.image_rev) == (1.0, 2)


async def test_the_same_brightness_writes_nothing(store):
    w = _wp()
    await set_brightness(w, 1.0)
    w2 = _wp(brightness=1.2)
    store.files["wallpapers/pre-tone/abc.jpg"] = store.files["wallpapers/abc.jpg"]
    await set_brightness(w2, 1.2)
    assert store.writes == [] and w.image_rev == 0 and w2.image_rev == 0


async def test_flatten_on_a_brightened_picture_works_from_the_base(store):
    """The pre-flatten backup is the upload, never a brightened copy; the result is brightened."""
    original = store.files["wallpapers/abc.jpg"]
    w = _wp()
    await set_brightness(w, 1.4)
    await set_flattened(w, True)
    assert store.files["wallpapers/pre-flatten/abc.jpg"] == original
    flat_base = store.files["wallpapers/pre-tone/abc.jpg"]
    assert flat_base != original
    assert _mean(store.files["wallpapers/abc.jpg"]) > _mean(flat_base) + 15
    await set_flattened(w, False)
    assert store.files["wallpapers/pre-tone/abc.jpg"] == original
    assert _mean(store.files["wallpapers/abc.jpg"]) > _mean(original) + 15
    await set_brightness(w, 1.0)
    assert store.files["wallpapers/abc.jpg"] == original
    assert (w.flattened, w.brightness) == (False, 1.0)


async def test_brightness_on_a_flattened_picture_keeps_the_flat_base(store):
    w = _wp()
    await set_flattened(w, True)
    flat = store.files["wallpapers/abc.jpg"]
    await set_brightness(w, 1.5)
    assert store.files["wallpapers/pre-tone/abc.jpg"] == flat
    await set_brightness(w, 1.0)
    assert store.files["wallpapers/abc.jpg"] == flat


async def test_brightness_on_a_picture_kept_elsewhere_is_refused(store):
    w = _wp(storage_key="https://example.com/x.jpg")
    with pytest.raises(FlattenUnavailable):
        await set_brightness(w, 1.3)
    assert store.writes == [] and w.brightness in (None, 1.0)
