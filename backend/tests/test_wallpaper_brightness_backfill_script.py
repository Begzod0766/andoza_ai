"""scripts/wallpaper_brightness_backfill.py: the server's brightness suggestion for approved oboys
uploaded before it existed (#607/#609).

Storage is an in-memory dict, the database is stubbed (_load/_save), and the pictures are made
here: nothing paid, nothing on disk.
"""
from __future__ import annotations

import io
import sys
import uuid
from pathlib import Path
from unittest.mock import AsyncMock, patch

import numpy as np
import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import wallpaper_brightness_backfill as script  # noqa: E402

from app.models.wallpaper import Wallpaper  # noqa: E402
from app.services.wallpaper_tone import auto_brightness  # noqa: E402

GREY_WHITE = 160  # a white paper photographed grey («Almaty»-like): p95 ≈ 165
DARK = 90  # a dark paper: auto 1.0 (#609)


def _photo(level: int) -> bytes:
    rng = np.random.default_rng(level)
    px = np.clip(level + rng.normal(0, 3, (120, 160)), 0, 255).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(np.stack([px] * 3, -1)).save(buf, "JPEG", quality=95)
    return buf.getvalue()


def _row(name: str, key: str, **kw) -> Wallpaper:
    w = Wallpaper(
        id=uuid.uuid4(), name=name, kind="oboy", storage_key=f"wallpapers/{key}.jpg", content_type="image/jpeg",
        size_bytes=10, sha256=uuid.uuid4().hex * 2, status="approved", flattened=False,
        brightness=1.0, brightness_auto=None, brightness_is_auto=False, image_rev=0,
    )
    for k, v in kw.items():
        setattr(w, k, v)
    return w


class Store:
    def __init__(self, files: dict[str, bytes]):
        self.files = dict(files)
        self.uploads: list[str] = []

    async def download(self, key: str) -> bytes:
        return self.files[key]

    async def upload(self, data: bytes, key: str, content_type: str | None = None) -> str:
        self.files[key] = data
        self.uploads.append(key)
        return key


@pytest.fixture
def scene():
    store = Store({
        "wallpapers/white.jpg": _photo(GREY_WHITE),
        "wallpapers/dark.jpg": _photo(DARK),
        # «home»: the shop set 0.85, so its base is kept at pre-tone and the picture is the darkened copy.
        "wallpapers/pre-tone/home.jpg": _photo(GREY_WHITE),
        "wallpapers/home.jpg": _photo(140),
    })
    rows = [
        _row("Almaty", "white"),
        _row("Dark", "dark"),
        _row("home", "home", brightness=0.85),
    ]
    return store, rows


AUTO = auto_brightness(_photo(GREY_WHITE))


def test_the_photos_measure_as_expected():
    assert 1.4 <= AUTO <= 1.6
    assert auto_brightness(_photo(DARK)) == 1.0


async def _main(rows, store, argv):
    saved: list[Wallpaper] = []

    async def save(w):
        saved.append(w)

    with patch.object(script, "_load", AsyncMock(return_value=rows)), \
         patch.object(script, "_save", AsyncMock(side_effect=save)), \
         patch("app.services.wallpaper_photo.download_file", AsyncMock(side_effect=store.download)), \
         patch("app.services.wallpaper_photo.upload_file", AsyncMock(side_effect=store.upload)):
        code = await script.main(argv)
    return saved, code


async def test_dry_run_is_the_default_and_writes_nothing(scene, capsys):
    store, rows = scene
    before = dict(store.files)
    saved, code = await _main(rows, store, [])
    assert code == 0
    assert saved == [] and store.uploads == [] and store.files == before
    for w in rows:
        assert w.brightness_auto is None and w.brightness_is_auto is False and w.image_rev == 0
    assert rows[2].brightness == 0.85 and rows[0].brightness == 1.0
    out = capsys.readouterr().out
    assert "dry-run" in out and "yozilmadi" in out
    assert "Almaty" in out and f"brightness 1.00 -> {AUTO:.2f}" in out
    assert "home" in out and "brightness 0.85 -> 0.85" in out and "qo'lda" in out
    assert "p95=" in out


async def test_explicit_dry_run_flag_writes_nothing(scene):
    store, rows = scene
    saved, _ = await _main(rows, store, ["--dry-run"])
    assert saved == [] and store.uploads == []


async def test_apply_brightens_an_untouched_row_and_bumps_image_rev(scene):
    store, rows = scene
    original = store.files["wallpapers/white.jpg"]
    saved, code = await _main(rows, store, ["--apply"])
    assert code == 0
    almaty = rows[0]
    assert almaty.brightness == pytest.approx(AUTO)
    assert almaty.brightness_auto == pytest.approx(AUTO)
    assert almaty.brightness_is_auto is True
    assert almaty.image_rev == 1
    # set_brightness: the base kept at pre-tone, the picture rewritten brighter under its own key.
    assert store.files["wallpapers/pre-tone/white.jpg"] == original
    assert store.files["wallpapers/white.jpg"] != original
    assert almaty in saved


async def test_apply_keeps_a_value_the_shop_set(scene):
    store, rows = scene
    home_picture = store.files["wallpapers/home.jpg"]
    await _main(rows, store, ["--apply"])
    home = rows[2]
    assert home.brightness == 0.85 and home.brightness_is_auto is False and home.image_rev == 0
    # Measured on the base (pre-tone), like the seller card: the white value, not the darkened picture's value.
    assert home.brightness_auto == pytest.approx(AUTO)
    assert store.files["wallpapers/home.jpg"] == home_picture
    assert not any("home" in k for k in store.uploads)


async def test_a_dark_row_gets_auto_one_and_no_picture(scene):
    store, rows = scene
    await _main(rows, store, ["--apply"])
    dark = rows[1]
    assert dark.brightness == 1.0 and dark.brightness_auto == 1.0 and dark.brightness_is_auto is True
    assert dark.image_rev == 0
    assert not any("dark" in k for k in store.uploads)


async def test_a_second_run_changes_nothing(scene):
    store, rows = scene
    await _main(rows, store, ["--apply"])
    uploads = len(store.uploads)
    saved, _ = await _main(rows, store, ["--apply"])
    assert saved == [] and len(store.uploads) == uploads
    assert rows[0].image_rev == 1


async def test_ids_limit_the_run(scene, capsys):
    store, rows = scene
    ghost = uuid.uuid4()
    load = AsyncMock(return_value=[rows[0]])
    with patch.object(script, "_load", load), patch.object(script, "_save", AsyncMock()), \
         patch("app.services.wallpaper_photo.download_file", AsyncMock(side_effect=store.download)), \
         patch("app.services.wallpaper_photo.upload_file", AsyncMock(side_effect=store.upload)):
        await script.main(["--ids", str(rows[0].id), str(ghost)])
    assert load.await_args.args[0] == [rows[0].id, ghost]
    out = capsys.readouterr().out
    assert f"topilmadi (yoki approved oboy emas): {ghost}" in out


async def test_an_unreadable_picture_is_skipped(capsys):
    store = Store({})
    rows = [_row("Gone", "gone")]
    saved, code = await _main(rows, store, ["--apply"])
    assert saved == [] and code == 0
    assert rows[0].brightness_auto is None
    assert "O'TKAZILDI" in capsys.readouterr().out
