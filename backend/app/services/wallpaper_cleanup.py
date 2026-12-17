"""Turn a seller's wallpaper photo into a texture the Studio can tile.

A photo of a wallpaper sheet taken in a shop is lit unevenly (one side darker,
a hot spot from a ceiling lamp) and its edges do not meet when the Studio
repeats it across a wall. By the time it reaches here the phone has already
straightened and cropped it (document scanner or the manual four-corner crop),
so this only fixes the light and the edges:

1. Light. The lighting is a smooth surface (a 2nd-order polynomial) fitted to
   the luminance: it follows a lamp's fall-off but is far too stiff to follow
   the pattern. Every pixel is multiplied by (mean lighting / its lighting), so
   a gradient across the sheet goes and the pattern's own contrast stays.
2. Glare. A lamp reflection is a near-white, colourless blob far brighter than
   the picture around it. Inside it the excess over the local level (measured
   with the blob itself left out) is mostly taken away. Pixels are only pulled
   toward their surroundings: no texture is copied or painted in, because the
   picture is a product for sale and its pattern must not be invented. If such
   pixels cover a large share of the picture they are a light pattern, not
   glare, and nothing is done.
3. Edges. The opposite edges are cross-faded over a narrow band, so the last
   column flows into the first and the last row into the first. The result is
   that band smaller; every kept pixel keeps its coordinates.

Pure and deterministic: the same bytes in give the same bytes out, which the
upload's sha256 dedup relies on. Uses numpy and Pillow only.
"""
from __future__ import annotations

import io

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_SIDE = 2048
JPEG_QUALITY = 88

# Lighting: estimated on a copy this big.
_LIGHT_WORK_SIDE = 256
_GAIN_MIN, _GAIN_MAX = 0.6, 1.8

# Glare: a pixel is a candidate when it is near clipping, nearly colourless and
# far above the picture's typical brightness.
_GLARE_MIN_LUMA = 235.0
_GLARE_MAX_SAT = 0.15
_GLARE_SIGMAS = 2.5
_GLARE_MAX_SHARE = 0.08  # more than this is a light pattern, leave it
_GLARE_LOCAL_SHARE = 1 / 12  # local level radius, share of the long side
_GLARE_KEEP = 0.25  # share of the excess left in place (keeps a little sheen)

# Edges: cross-fade band as a share of each side; small pictures are left whole.
_SEAM_SHARE = 0.04
_SEAM_MIN_SIDE = 256


class CleanupError(ValueError):
    """The bytes are not an image we can read."""


def clean_wallpaper(data: bytes) -> bytes:
    rgb = _decode(data)
    rgb = _flatten_light(rgb)
    rgb = _tame_glare(rgb)
    rgb = _make_tileable(rgb)
    return _encode(rgb)


# «Fotoni tekislash»: the photo's own light, smoothed over this share of its short side.
_LOCAL_LIGHT_SHARE = 1 / 64
_LOCAL_LIGHT_WORK_SIDE = 512


def flatten_photo(data: bytes) -> bytes:
    """A photo of a wallpaper with its large-scale light (and colour cast) divided out, edges cross-faded.

    For a photo lit in narrow bands — a bright strip under one edge, darker sides — that
    ``clean_wallpaper``'s whole-sheet polynomial is too stiff to follow (prod 2026-12-17,
    «Asl oboy»: repeated every metre, the bands made the wall look quilted). The light is the
    luminance blurred over ~1/64 of the short side (mirrored at the edges): wider than the
    print's own strokes, so the print keeps its contrast, but narrow enough to follow a band
    ~3 % of the sheet wide, as that photo's were.

    It also takes away any pattern as large as that — a broad stripe or a big damask motif —
    which is why it is never applied on its own: an admin or the seller switches it on for one
    wallpaper (``Wallpaper.flattened``). Deterministic, like ``clean_wallpaper``.
    """
    rgb = _decode(data)
    rgb = _flatten_local_light(rgb)
    rgb = _make_tileable(rgb)
    return _encode(rgb)


def _flatten_local_light(rgb: np.ndarray) -> np.ndarray:
    """Each channel divided by its own blurred self: the light's bands and its colour casts both
    go (a photo that is bluish in one corner tints every repeat's corner the same way)."""
    h, w = rgb.shape[:2]
    scale = min(1.0, _LOCAL_LIGHT_WORK_SIDE / max(h, w))
    sw, sh = max(2, round(w * scale)), max(2, round(h * scale))
    # Three box passes of radius r are close to a Gaussian of sigma r; edges mirrored, so a band
    # along an edge is measured from the band itself, not from the far side of the sheet.
    radius = max(1, round(min(sw, sh) * _LOCAL_LIGHT_SHARE))
    out = np.empty_like(rgb)
    for c in range(3):
        channel = np.ascontiguousarray(rgb[..., c])
        small = np.asarray(Image.fromarray(channel, "F").resize((sw, sh), Image.Resampling.BOX), dtype=np.float32)
        light = np.asarray(
            Image.fromarray(_blur(small, radius), "F").resize((w, h), Image.Resampling.BILINEAR), dtype=np.float32
        )
        gain = np.clip(float(channel.mean()) / np.maximum(light, 1.0), _GAIN_MIN, _GAIN_MAX)
        out[..., c] = np.clip(channel * gain, 0, 255)
    return out


# ── steps ────────────────────────────────────────────────────────────────────


def _decode(data: bytes) -> np.ndarray:
    try:
        im = Image.open(io.BytesIO(data))
        im.draft("RGB", (MAX_SIDE, MAX_SIDE))  # JPEG: decode at a smaller scale when huge
        im = ImageOps.exif_transpose(im)
        if im.mode in ("RGBA", "LA", "P"):
            im = im.convert("RGBA")
            bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
            im = Image.alpha_composite(bg, im)
        im = im.convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, ValueError) as exc:
        raise CleanupError("cannot read image") from exc
    if max(im.size) > MAX_SIDE:
        im.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
    return np.asarray(im, dtype=np.float32)


def _luma(rgb: np.ndarray) -> np.ndarray:
    return rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114


def _flatten_light(rgb: np.ndarray) -> np.ndarray:
    h, w = rgb.shape[:2]
    y = _luma(rgb)
    scale = min(1.0, _LIGHT_WORK_SIDE / max(h, w))
    sw, sh = max(2, round(w * scale)), max(2, round(h * scale))
    small = np.asarray(Image.fromarray(y, "F").resize((sw, sh), Image.Resampling.BILINEAR), dtype=np.float64)
    # A smooth surface (2nd-order polynomial in x and y) fitted to the luminance:
    # it follows a lamp's fall-off across the sheet but cannot follow the pattern.
    c = np.linalg.lstsq(_poly_terms(sw, sh), small.ravel(), rcond=None)[0]
    # Evaluated by broadcasting a column of y against a row of x, so the full
    # size picture never needs a (pixels x terms) matrix.
    x = ((np.arange(w) + 0.5) / w - 0.5)[None, :]
    y = ((np.arange(h) + 0.5) / h - 0.5)[:, None]
    light = c[0] + c[1] * x + c[2] * y + c[3] * x * x + c[4] * x * y + c[5] * y * y
    light = np.maximum(np.nan_to_num(light, nan=1.0), 1.0)
    gain = np.clip(light.mean() / light, _GAIN_MIN, _GAIN_MAX).astype(np.float32)
    return np.clip(rgb * gain[..., None], 0, 255)


def _poly_terms(w: int, h: int) -> np.ndarray:
    ys, xs = np.mgrid[0:h, 0:w]
    x = (xs.ravel() + 0.5) / w - 0.5
    y = (ys.ravel() + 0.5) / h - 0.5
    return np.stack([np.ones_like(x), x, y, x * x, x * y, y * y], axis=1)


def _tame_glare(rgb: np.ndarray) -> np.ndarray:
    y = _luma(rgb)
    mx, mn = rgb.max(axis=2), rgb.min(axis=2)
    sat = (mx - mn) / np.maximum(mx, 1.0)
    threshold = max(_GLARE_MIN_LUMA, float(y.mean() + _GLARE_SIGMAS * y.std()))
    candidate = (y >= threshold) & (sat <= _GLARE_MAX_SAT)
    share = candidate.mean()
    if share == 0 or share > _GLARE_MAX_SHARE:
        return rgb
    # Grow the blob a little so its soft rim is included, then feather it.
    grown = _blur(candidate.astype(np.float32), 3) > 0.05
    radius = max(2, round(max(y.shape) * _GLARE_LOCAL_SHARE))
    keep = (~grown).astype(np.float32)
    local = _blur(y * keep, radius) / np.maximum(_blur(keep, radius), 1e-3)
    mask = np.clip(_blur(grown.astype(np.float32), 2) * 1.5, 0, 1)
    excess = np.maximum(y - local, 0)
    target = y - mask * excess * (1 - _GLARE_KEEP)
    ratio = target / np.maximum(y, 1.0)
    return np.clip(rgb * ratio[..., None], 0, 255)


def _make_tileable(rgb: np.ndarray) -> np.ndarray:
    h, w = rgb.shape[:2]
    if min(h, w) < _SEAM_MIN_SIDE:
        return rgb
    rgb = _crossfade(rgb, axis=1)
    return _crossfade(rgb, axis=0)


def _crossfade(rgb: np.ndarray, axis: int) -> np.ndarray:
    """Overlap the far edge onto the near edge over a band, then drop the far
    band: the first column becomes (almost) the old column W-b, which already
    follows the new last column W-b-1."""
    n = rgb.shape[axis]
    band = max(2, round(n * _SEAM_SHARE))
    a = ((np.arange(band, dtype=np.float32) + 0.5) / band)
    shape = [1, 1, 1]
    shape[axis] = band
    a = a.reshape(shape)
    near = np.take(rgb, np.arange(band), axis=axis)
    far = np.take(rgb, np.arange(n - band, n), axis=axis)
    out = np.take(rgb, np.arange(n - band), axis=axis).copy()
    blended = near * a + far * (1 - a)
    if axis == 1:
        out[:, :band] = blended
    else:
        out[:band] = blended
    return out


def _encode(rgb: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(np.round(rgb).astype(np.uint8), "RGB").save(
        buf, "JPEG", quality=JPEG_QUALITY, optimize=True, progressive=True
    )
    return buf.getvalue()


# ── helpers ──────────────────────────────────────────────────────────────────


def _blur(a: np.ndarray, radius: int) -> np.ndarray:
    """Approximate Gaussian blur: three box blurs per axis, edges mirrored."""
    out = a.astype(np.float32)
    for _ in range(3):
        out = _box(out, radius, 0)
        out = _box(out, radius, 1)
    return out


def _box(a: np.ndarray, r: int, axis: int) -> np.ndarray:
    n = a.shape[axis]
    r = min(r, n - 1) if n > 1 else 0
    if r == 0:
        return a
    pad = [(0, 0)] * a.ndim
    pad[axis] = (r + 1, r)
    p = np.pad(a, pad, mode="reflect" if n > r + 1 else "edge")
    c = np.cumsum(p, axis=axis, dtype=np.float64)
    hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis)
    lo = np.take(c, np.arange(0, n), axis=axis)
    return ((hi - lo) / (2 * r + 1)).astype(np.float32)
