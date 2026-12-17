"""scripts/wallpaper_flatten.py: «Fotoni tekislash» for wallpapers already in the library.

A dry run is the default and writes nothing: it names the wallpaper, its key and the backup key,
and measures how strongly the picture quilts now and would after. ``--apply`` goes through the very
same switch the wallpaper card uses (backup first). Storage and the database are stubbed.
"""
from __future__ import annotations

import io
import sys
import uuid
from pathlib import Path
from unittest.mock import AsyncMock, patch

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import wallpaper_flatten as script  # noqa: E402

from app.models.wallpaper import Wallpaper  # noqa: E402


def _quilted() -> bytes:
    h, w = 400, 500
    y, x = np.mgrid[0:h, 0:w]
    base = 175 + 15 * np.sin(x / 5.0) * np.cos(y / 7.0)
    yy = (np.arange(h) + 0.5) / h
    base = base * (1 + 0.05 * np.exp(-(((yy - 0.03) / 0.02) ** 2)) - 0.04 * np.exp(-(((yy - 0.12) / 0.04) ** 2)))[:, None]
    buf = io.BytesIO()
    Image.fromarray(np.clip(np.stack([base] * 3, -1), 0, 255).astype(np.uint8)).save(buf, "JPEG", quality=95)
    return buf.getvalue()


def _row(**kw) -> Wallpaper:
    w = Wallpaper(
        id=uuid.UUID("bfc34454-b3f3-4d27-8932-7328c6037343"), name="Asl oboy", kind="oboy",
        storage_key="wallpapers/4bfd8ed7.jpg", content_type="image/jpeg", size_bytes=10, sha256="a" * 64,
        status="approved", flattened=False, image_rev=0,
    )
    for k, v in kw.items():
        setattr(w, k, v)
    return w


def test_band_strength_drops_after_flattening():
    data = _quilted()
    from app.services.wallpaper_cleanup import flatten_photo

    before, after = script.band_strength(data), script.band_strength(flatten_photo(data))
    assert before > 5 and after < before / 2


async def test_dry_run_writes_nothing(capsys):
    w = _row()
    with patch.object(script, "_load", AsyncMock(return_value=w)), \
         patch.object(script, "_save", AsyncMock()) as save, \
         patch("app.services.wallpaper_photo.download_file", AsyncMock(return_value=_quilted())), \
         patch("app.services.wallpaper_photo.upload_file", AsyncMock()) as up:
        await script.main(["--id", str(w.id)])
    up.assert_not_awaited()
    save.assert_not_awaited()
    out = capsys.readouterr().out
    assert "dry-run" in out and "Asl oboy" in out
    assert "wallpapers/pre-flatten/4bfd8ed7.jpg" in out
    assert "yozilmadi" in out


async def test_apply_goes_through_the_switch(capsys):
    w = _row()
    with patch.object(script, "_load", AsyncMock(return_value=w)), \
         patch.object(script, "_save", AsyncMock()) as save, \
         patch.object(script, "set_flattened", AsyncMock()) as sw, \
         patch("app.services.wallpaper_photo.download_file", AsyncMock(return_value=_quilted())):
        await script.main(["--id", str(w.id), "--apply"])
    sw.assert_awaited_once_with(w, True)
    save.assert_awaited_once_with(w)


async def test_already_on_is_left_alone(capsys):
    w = _row(flattened=True, image_rev=1)
    with patch.object(script, "_load", AsyncMock(return_value=w)), \
         patch.object(script, "set_flattened", AsyncMock()) as sw:
        await script.main(["--id", str(w.id), "--apply"])
    sw.assert_not_awaited()
    assert "allaqachon" in capsys.readouterr().out
