"""Store an uploaded wallpaper (or floor/wall photo) small enough for the studio.

The studio drew an uploaded 2.9 MB PNG as-is: a furnished room's first open took
18 s on a phone (mobile measure 2026-12-10). Uploads are now capped at
``MAX_SIDE`` px on the long side (the GLB optimizer's texture limit too, see
app.services.glb_optimizer) and stored as a good JPEG, or as WebP when the image
has see-through pixels a JPEG would lose. A small JPEG or WebP is left as it is;
re-encoding it would only cost quality. Anything Pillow cannot read (HEIC
without a plugin, a broken file) or an animated GIF is left as it is too, and so
is a result that came out no smaller. A thin plain frame round the picture (a white
margin off a shop page) is cut off first (app.services.wallpaper_frame), and that copy
is stored whatever its size.

Blocking (Pillow): call it from a worker thread, never on the event loop.
"""
from __future__ import annotations

import io
from dataclasses import dataclass

from PIL import Image, ImageOps

from app.services.wallpaper_frame import without_frame

MAX_SIDE = 2048
# Below this, a JPEG or WebP within MAX_SIDE is already light enough.
SMALL_BYTES = 400 * 1024
JPEG_QUALITY = 85
WEBP_QUALITY = 85


@dataclass(frozen=True)
class OptimizedImage:
    data: bytes
    content_type: str
    ext: str


def optimize_wallpaper(data: bytes, *, flatten: bool = False) -> OptimizedImage | None:
    """The smaller copy to store instead of *data*, or None to keep *data* as it is.

    *flatten*: the wallpaper's «Fotoni tekislash» switch is on, so the stored copy is the photo
    with its own light evened out (app.services.wallpaper_cleanup.flatten_photo), always a JPEG.
    Off by default: it would also soften a pattern as large as the light it removes.
    """
    if not data:
        return None
    if flatten:
        from app.services.wallpaper_cleanup import CleanupError, flatten_photo

        try:
            # Frame first: a plain strip round the picture is not light to even out.
            framed = Image.open(io.BytesIO(data))
            framed.load()
            framed = ImageOps.exif_transpose(framed)
            trimmed = without_frame(framed)
            if trimmed is not None:
                buf = io.BytesIO()
                trimmed.convert("RGB").save(buf, "PNG")
                data = buf.getvalue()
            return OptimizedImage(flatten_photo(data), "image/jpeg", "jpg")
        except (CleanupError, OSError, ValueError, Image.DecompressionBombError):
            return None
    try:
        im = Image.open(io.BytesIO(data))
        fmt = im.format
        if getattr(im, "n_frames", 1) > 1:
            return None
        im.load()
        im = ImageOps.exif_transpose(im)
        # A plain strip round the picture would come back as a line every repeat on the wall.
        trimmed = without_frame(im)
        if trimmed is None and fmt in ("JPEG", "WEBP") and max(im.size) <= MAX_SIDE and len(data) <= SMALL_BYTES:
            return None
        im = trimmed or im
        if max(im.size) > MAX_SIDE:
            im.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
        out = _encode(im)
    except Exception:  # noqa: BLE001 — not an image Pillow can rewrite: keep the upload
        return None
    # A cut frame is kept even when the file came out no smaller.
    return out if trimmed is not None or len(out.data) < len(data) else None


def _has_transparency(im: Image.Image) -> bool:
    if im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info):
        alpha = im.convert("RGBA").getchannel("A")
        lo, _ = alpha.getextrema()
        return lo < 255
    return False


def _encode(im: Image.Image) -> OptimizedImage:
    buf = io.BytesIO()
    if _has_transparency(im):
        im.convert("RGBA").save(buf, "WEBP", quality=WEBP_QUALITY, method=4)
        return OptimizedImage(buf.getvalue(), "image/webp", "webp")
    im.convert("RGB").save(buf, "JPEG", quality=JPEG_QUALITY, optimize=True, progressive=True)
    return OptimizedImage(buf.getvalue(), "image/jpeg", "jpg")


async def stored_form(data: bytes, content_type: str, ext: str) -> tuple[bytes, str, str]:
    """``(bytes, content_type, ext)`` to store for an upload: the optimized copy, else the upload."""
    from starlette.concurrency import run_in_threadpool

    out = await run_in_threadpool(optimize_wallpaper, data)
    return (out.data, out.content_type, out.ext) if out else (data, content_type, ext)
