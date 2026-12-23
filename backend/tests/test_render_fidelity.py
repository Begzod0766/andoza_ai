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
