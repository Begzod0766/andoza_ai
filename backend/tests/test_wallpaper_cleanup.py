"""The free wallpaper photo cleanup: even light, tamed glare, edges that meet.

What these pin, on synthetic pictures whose truth is known: a lighting gradient
across a pattern is flattened, a white glare spot is pulled back toward its
surroundings, the result tiles (its last column flows into its first, its last
row into its first), the pattern itself survives (it is a product for sale, so
nothing may be invented), and the same input always gives the same bytes (the
upload is deduplicated by sha256).
"""
from __future__ import annotations

import io

import numpy as np
import pytest
from PIL import Image

from app.services.wallpaper_cleanup import CleanupError, clean_wallpaper


def _jpeg(arr: np.ndarray, quality: int = 95) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save(buf, "JPEG", quality=quality)
    return buf.getvalue()


def _decode(data: bytes) -> np.ndarray:
    return np.asarray(Image.open(io.BytesIO(data)).convert("RGB"), dtype=np.float64)


def _pattern(h: int = 600, w: int = 400) -> np.ndarray:
    """A coloured stripe-and-dot pattern, the stand-in for a printed wallpaper."""
    y, x = np.mgrid[0:h, 0:w]
    base = 150 + 50 * np.sin(x / 9.0) * np.cos(y / 13.0)
    img = np.stack([base, base * 0.9 + 10, base * 0.7 + 30], axis=-1)
    return img


def _lit(img: np.ndarray, left: float = 0.45, right: float = 1.15) -> np.ndarray:
    """The same picture under light that falls off from right to left."""
    w = img.shape[1]
    gain = np.linspace(left, right, w)[None, :, None]
    return img * gain


def _column_means(img: np.ndarray) -> np.ndarray:
    return img.mean(axis=(0, 2))


def test_uneven_light_is_flattened():
    out = _decode(clean_wallpaper(_jpeg(_lit(_pattern()))))
    cols = _column_means(out)
    n = len(cols) // 5
    left, right = cols[:n].mean(), cols[-n:].mean()
    # Before: the right fifth is ~2.3x the left fifth. After: within 15 %.
    assert right / left < 1.15


def test_pattern_survives():
    truth = _pattern()
    out = _decode(clean_wallpaper(_jpeg(_lit(truth))))
    # Compare the luminance detail (the pattern) of the middle of the result
    # with the matching middle of the true pattern. The crossfade only trims
    # the far edges, so a pixel keeps its coordinates.
    h, w = out.shape[:2]
    oy, ox = 0, 0
    a = out[h // 4: 3 * h // 4, w // 4: 3 * w // 4].mean(axis=2)
    b = truth[oy + h // 4: oy + 3 * h // 4, ox + w // 4: ox + 3 * w // 4].mean(axis=2)
    a, b = a - a.mean(), b - b.mean()
    corr = (a * b).sum() / np.sqrt((a * a).sum() * (b * b).sum())
    assert corr > 0.9


def test_glare_is_reduced_not_painted_over():
    img = _pattern()
    yy, xx = np.mgrid[0:img.shape[0], 0:img.shape[1]]
    spot = ((yy - 300) ** 2 + (xx - 200) ** 2) < 30 ** 2
    glared = img.copy()
    glared[spot] = 252
    out = _decode(clean_wallpaper(_jpeg(glared)))
    cy, cx = 300, 200
    core = out[cy - 10: cy + 10, cx - 10: cx + 10].mean()
    surround = out.mean()
    # The spot was ~100 levels brighter than the picture; it is pulled well back.
    assert core - surround < 60
    # And only darkened toward its surroundings: nothing in it is darker than
    # the darkest of the original pattern.
    assert out[cy - 10: cy + 10, cx - 10: cx + 10].min() > img.min() - 25


def test_result_tiles():
    out = _decode(clean_wallpaper(_jpeg(_lit(_pattern()))))
    # Across the wrap the step must be no bigger than an ordinary step inside.
    inner_x = np.abs(np.diff(out, axis=1)).mean()
    wrap_x = np.abs(out[:, -1] - out[:, 0]).mean()
    inner_y = np.abs(np.diff(out, axis=0)).mean()
    wrap_y = np.abs(out[-1] - out[0]).mean()
    assert wrap_x < inner_x * 2.5 + 2
    assert wrap_y < inner_y * 2.5 + 2


def test_same_input_same_bytes():
    data = _jpeg(_lit(_pattern()))
    assert clean_wallpaper(data) == clean_wallpaper(data)


def test_output_is_jpeg_and_capped():
    big = np.tile(_pattern(300, 300), (12, 12, 1))  # 3600 x 3600
    out = clean_wallpaper(_jpeg(big, quality=70))
    im = Image.open(io.BytesIO(out))
    assert im.format == "JPEG"
    assert max(im.size) <= 2048


def test_png_with_alpha_is_accepted():
    rgba = np.dstack([_pattern(), np.full(_pattern().shape[:2], 255)])
    buf = io.BytesIO()
    Image.fromarray(rgba.astype(np.uint8), "RGBA").save(buf, "PNG")
    assert Image.open(io.BytesIO(clean_wallpaper(buf.getvalue()))).format == "JPEG"


def test_tiny_image_is_not_cropped():
    out = clean_wallpaper(_jpeg(_pattern(100, 80)))
    assert Image.open(io.BytesIO(out)).size == (80, 100)


def test_white_motifs_are_pattern_not_glare():
    """A dark paper with many white flowers: the flowers stay white."""
    h, w = 400, 400
    img = np.full((h, w, 3), 60.0)
    yy, xx = np.mgrid[0:h, 0:w]
    flowers = ((yy % 50 - 25) ** 2 + (xx % 50 - 25) ** 2) < 9 ** 2  # ~10 % of the area
    img[flowers] = 250
    out = _decode(clean_wallpaper(_jpeg(img)))
    f = flowers[: out.shape[0], : out.shape[1]]
    assert out[f].mean() > 225


def test_large_photo_is_fast_enough():
    import time

    big = np.tile(_pattern(300, 300), (7, 7, 1))  # 2100 x 2100
    data = _jpeg(_lit(big))
    t = time.perf_counter()
    clean_wallpaper(data)
    assert time.perf_counter() - t < 5.0


def test_garbage_raises():
    with pytest.raises(CleanupError):
        clean_wallpaper(b"not an image at all")
