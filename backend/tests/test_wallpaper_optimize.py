"""Uploaded wallpapers are stored small enough for the studio (mobile measure 2026-12-10:
a 2.9 MB PNG held a furnished room's first open)."""
from __future__ import annotations

import io

import numpy as np
from PIL import Image

from app.services.wallpaper_optimize import MAX_SIDE, SMALL_BYTES, optimize_wallpaper


def _photo(w: int, h: int, fmt: str = "PNG", alpha: bool = False) -> bytes:
    """Noisy, photo-like pixels: they do not compress away as a flat colour would."""
    rng = np.random.default_rng(1)
    base = np.linspace(0, 255, w * h * 3).reshape(h, w, 3)
    px = np.clip(base + rng.normal(0, 30, (h, w, 3)), 0, 255).astype(np.uint8)
    im = Image.fromarray(px, "RGB")
    if alpha:
        a = np.full((h, w), 255, np.uint8)
        a[: h // 4] = 0
        im.putalpha(Image.fromarray(a, "L"))
    buf = io.BytesIO()
    im.save(buf, fmt)
    return buf.getvalue()


def _open(data: bytes) -> Image.Image:
    return Image.open(io.BytesIO(data))


def test_a_big_png_photo_becomes_a_jpeg_no_wider_than_the_limit():
    src = _photo(3000, 1500)
    assert len(src) > SMALL_BYTES
    out = optimize_wallpaper(src)
    assert out is not None
    assert (out.content_type, out.ext) == ("image/jpeg", "jpg")
    im = _open(out.data)
    assert im.format == "JPEG" and max(im.size) == MAX_SIDE and im.size == (2048, 1024)
    assert len(out.data) < len(src) / 4


def test_transparency_is_kept_as_webp():
    out = optimize_wallpaper(_photo(2600, 1200, alpha=True))
    assert out is not None and (out.content_type, out.ext) == ("image/webp", "webp")
    im = _open(out.data)
    assert im.format == "WEBP" and im.mode == "RGBA" and max(im.size) == MAX_SIDE


def test_a_small_jpeg_is_left_as_it_is():
    # Re-encoding it would only lose quality for a few kilobytes.
    src = _photo(800, 600, "JPEG")
    assert len(src) < SMALL_BYTES
    assert optimize_wallpaper(src) is None


def test_a_tiny_png_is_left_as_it_is():
    assert optimize_wallpaper(_photo(4, 4)) is None


def test_what_cannot_be_read_is_left_as_it_is():
    assert optimize_wallpaper(b"\x89PNG\r\n\x1a\nnot really") is None
    assert optimize_wallpaper(b"") is None


def test_a_result_no_smaller_is_not_used():
    # A flat-colour PNG compresses better than any JPEG of it.
    buf = io.BytesIO()
    Image.new("RGB", (2000, 2000), (200, 180, 160)).save(buf, "PNG")
    assert optimize_wallpaper(buf.getvalue()) is None or len(optimize_wallpaper(buf.getvalue()).data) < len(buf.getvalue())


def test_an_animated_gif_is_left_as_it_is():
    frames = [Image.new("RGB", (900, 900), c) for c in ((255, 0, 0), (0, 255, 0))]
    buf = io.BytesIO()
    frames[0].save(buf, "GIF", save_all=True, append_images=frames[1:])
    assert optimize_wallpaper(buf.getvalue()) is None


def test_the_photo_is_turned_upright_from_its_exif():
    im = Image.fromarray(np.random.default_rng(2).integers(0, 255, (1000, 3000, 3), np.uint8), "RGB")
    exif = im.getexif()
    exif[0x0112] = 6  # rotated 90° clockwise
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=98, exif=exif)
    out = optimize_wallpaper(buf.getvalue())
    assert out is not None
    w, h = _open(out.data).size
    assert h > w
