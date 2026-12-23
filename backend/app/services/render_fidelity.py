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
    # Broad light sets the room exposure. Transfer smaller shadows only at
    # boundaries already present in the capture and visible in both images.
    pano = 1.9 <= w / h <= 2.1
    ratio = min(1.0, 512 / max(w, h))
    grid = (max(1, round(w * ratio)), max(1, round(h * ratio)))
    margin = 40 if pano else 0

    def luminance(image: Image.Image) -> np.ndarray:
        gray = np.asarray(image.resize(grid, Image.Resampling.BOX).convert("L"), dtype=np.float32)
        return np.pad(gray, ((0, 0), (margin, margin)), mode="wrap") if pano else gray

    def blur(values: np.ndarray, radius: float) -> np.ndarray:
        image = Image.fromarray(np.rint(values).astype(np.uint8))
        return np.asarray(image.filter(ImageFilter.GaussianBlur(radius)), dtype=np.float32)

    a, b = luminance(original), luminance(guide)
    # Compare local contrast after removing high frequency material texture.
    near_a, near_b = blur(a, 1.5), blur(b, 1.5)
    edges_a = near_a - blur(a, 6)
    edges_b = near_b - blur(b, 6)
    agreement = np.clip(edges_a * edges_b / 180, 0, 1)
    delta = np.clip((near_b + 32) / (near_a + 32) - 1, -0.32, 0.22)
    encoded = 128 + 320 * delta
    broad = blur(encoded, 10)
    local = blur(encoded, 2)
    # Keep unmatched AI edges (a new lamp or a changed motif) out of the detail layer.
    field = broad + agreement * np.clip(local - broad, -38, 30)
    field = Image.fromarray(np.rint(field).astype(np.uint8))
    if pano:
        field = field.crop((margin, 0, margin + grid[0], grid[1]))
    field = field.resize(size, Image.Resampling.BILINEAR)
    if original.size != size:
        original = original.resize(size, Image.Resampling.LANCZOS)
    # Bring out folds, seams and surface relief from the actual capture.
    # Wrap the longitude before filtering so both ends see the same neighbours.
    luma = original.convert("L")
    radius = max(2, round(size[0] / 240))
    pad = min(size[0], radius * 3) if pano else 0
    if pad:
        luma = Image.fromarray(np.pad(np.asarray(luma), ((0, 0), (pad, pad)), mode="wrap"))
    fine = luma.filter(ImageFilter.GaussianBlur(1.4))
    soft = luma.filter(ImageFilter.GaussianBlur(radius))
    # Limit peak worker memory for 4K rooms.
    for y in range(0, size[1], 128):
        box = (0, y, size[0], min(size[1], y + 128))
        rgb = np.asarray(original.crop(box), dtype=np.float32)
        gain = (np.asarray(field.crop(box), dtype=np.float32) - 128) / 320
        region = (pad, box[1], pad + size[0], box[3])
        def band(layer: Image.Image) -> np.ndarray:
            return np.asarray(layer.crop(region), dtype=np.float32)
        level = band(luma)
        # Attenuate correction at hard silhouettes to avoid bright outlines.
        def detail(diff: np.ndarray, limit: float) -> np.ndarray:
            return diff / (1 + (diff / limit) ** 2)
        fine_level = band(fine)
        relief = 0.6 * detail(level - fine_level, 14) + 0.75 * detail(fine_level - band(soft), 24)
        gain += np.clip(relief / np.maximum(level, 48), -0.16, 0.16)
        # Preserve highlight colours instead of clipping individual channels.
        gain = np.minimum(gain, 255 / np.maximum(1, rgb.max(axis=2)) - 1)
        rgb *= 1 + gain[:, :, None]
        original.paste(Image.fromarray(np.rint(rgb).astype(np.uint8)), box)
    output = BytesIO()
    original.save(output, "JPEG", quality=96, subsampling=0)
    return output.getvalue()
