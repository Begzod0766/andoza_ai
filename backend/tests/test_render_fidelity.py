from io import BytesIO

import numpy as np
from PIL import Image, ImageDraw

from app.services.render_fidelity import preserve_scene


def encoded(image):
    out = BytesIO()
    image.save(out, "PNG")
    return out.getvalue()


def test_keeps_pattern_furniture_and_plain_ceiling():
    original = Image.new("RGB", (512, 256), (180, 180, 180))
    draw = ImageDraw.Draw(original)
    for x in range(0, 512, 16):
        draw.rectangle((x, 90, x + 7, 190), (40, 90, 175))
    draw.rectangle((70, 175, 250, 235), (55, 55, 55))
    guide = Image.new("RGB", original.size, (140, 100, 90))
    ImageDraw.Draw(guide).rectangle((50, 40, 400, 42), "white")
    result = np.asarray(Image.open(BytesIO(preserve_scene(encoded(original), encoded(guide)))), dtype=float)
    assert result[40, 200, 0] < 180
    assert abs(result[41, 200, 0] - result[38, 200, 0]) < 5
    assert result[210, 100].max() < 75
    assert result[210, 270].min() > 115
    for x in range(3, 512, 16):
        assert result[115, x, 2] > result[115, x, 0] * 3
        assert result[115, x + 8, 0] > 115


def test_wrap_and_upscale_keep_camera():
    src = Image.new("RGB", (256, 128), "gray")
    guide = Image.new("RGB", (512, 256), "black")
    ImageDraw.Draw(guide).rectangle((0, 0, 255, 255), "white")
    out = Image.open(BytesIO(preserve_scene(encoded(src), encoded(guide))))
    assert out.size == guide.size
    assert abs(out.getpixel((0, 50))[0] - out.getpixel((511, 50))[0]) < 15
    assert out.getpixel((100, 50))[0] > out.getpixel((400, 50))[0]


def test_matched_edges_retain_local_shading_without_copying_unmatched_lines():
    # A recessed door beside an empty wall. The provider exaggerates the
    # recess and invents a white strip on the opposite wall.
    source = Image.new("RGB", (512, 256), (175, 175, 175))
    ImageDraw.Draw(source).rectangle((50, 40, 165, 230), (110, 110, 110))
    guide = source.copy()
    draw = ImageDraw.Draw(guide)
    draw.rectangle((50, 40, 165, 230), (72, 72, 72))
    draw.rectangle((300, 20, 460, 24), "white")
    out = np.asarray(Image.open(BytesIO(preserve_scene(encoded(source), encoded(guide)))), dtype=float)
    # The lighter side should not receive the full shadow of the door.
    assert out[120, 168, 0] > 160
    assert out[120, 162, 0] < 90
    assert abs(out[22, 400, 0] - out[28, 400, 0]) < 4


def test_recovers_subtle_furniture_detail_without_copying_guide_texture():
    src = Image.new("RGB", (1024, 512), (80, 80, 80))
    ImageDraw.Draw(src).rectangle((390, 100, 394, 410), (69, 69, 69))
    guide = Image.new("RGB", src.size, (80, 80, 80))
    ImageDraw.Draw(guide).rectangle((640, 100, 644, 410), (30, 30, 30))
    out = np.asarray(Image.open(BytesIO(preserve_scene(encoded(src), encoded(guide)))), dtype=float)
    assert out[200, 375, 0] - out[200, 392, 0] >= 14
    assert abs(out[200, 642, 0] - out[200, 634, 0]) < 4
