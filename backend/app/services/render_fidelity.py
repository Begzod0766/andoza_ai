"""Transfer broad illumination, never generated contours, onto the Studio frame."""
from __future__ import annotations

from io import BytesIO

import numpy as np
from PIL import Image, ImageFilter


def _open(data: bytes) -> Image.Image:
    with Image.open(BytesIO(data)) as image:
        if image.width * image.height > 16_777_216:
            raise ValueError("Render exceeds the Studio pixel budget")
        return image.convert("RGB")


def preserve_scene(source: bytes, rendered: bytes) -> bytes:
    """Use the model as a low-frequency lighting guide in the source camera.

    The same gain is applied to R, G and B. AI pixels never replace material
    detail, even when the provider changes the layout or invents a fixture.
    """
    original = _open(source)
    guide = _open(rendered)
    w, h = original.size
    # Keep full texture resolution for the first render and accept a larger
    # output grid for 4K copies without changing the camera aspect ratio.
    scale = max(1.0, min(guide.width / w, guide.height / h))
    size = (round(w * scale), round(h * scale))
    grid = (min(128, w), max(1, round(min(128, w) * h / w)))
    if h > w:
        grid = (max(1, round(128 * w / h)), 128)

    def luminance(image: Image.Image) -> np.ndarray:
        return np.asarray(image.resize(grid, Image.Resampling.BOX).convert("L"), dtype=np.float32)

    # A floor in the denominator prevents extreme boosts on dark furniture.
    delta = np.clip((luminance(guide) + 32) / (luminance(original) + 32) - 1, -0.32, 0.22)
    pano = 1.9 <= w / h <= 2.1
    margin = 10 if pano else 0
    if pano:
        delta = np.pad(delta, ((0, 0), (margin, margin)), mode="wrap")
    field = Image.fromarray(np.rint(128 + 320 * delta).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.5))
    if pano:
        field = field.crop((margin, 0, margin + grid[0], grid[1]))
    field = field.resize(size, Image.Resampling.BILINEAR)
    if original.size != size:
        original = original.resize(size, Image.Resampling.LANCZOS)
    # Limit peak worker memory for 4K rooms.
    for y in range(0, size[1], 128):
        box = (0, y, size[0], min(size[1], y + 128))
        rgb = np.asarray(original.crop(box), dtype=np.float32)
        gain = (np.asarray(field.crop(box), dtype=np.float32) - 128) / 320
        # Preserve highlight colours instead of clipping individual channels.
        gain = np.minimum(gain, 255 / np.maximum(1, rgb.max(axis=2)) - 1)
        rgb *= 1 + gain[:, :, None]
        original.paste(Image.fromarray(np.rint(rgb).astype(np.uint8)), box)
    output = BytesIO()
    original.save(output, "JPEG", quality=96, subsampling=0)
    return output.getvalue()
