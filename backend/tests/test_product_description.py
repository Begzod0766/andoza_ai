"""The stored description of a shop wallpaper / floor product (spec 2026-12-18)."""
import io

import pytest
from PIL import Image

from app.services import product_description as pd


def _png(*fills: tuple[str, float]) -> bytes:
    """A 100x100 PNG of vertical bands: (hex, share) each."""
    im = Image.new("RGB", (100, 100))
    x = 0
    for hex_, share in fills:
        w = round(100 * share)
        im.paste(Image.new("RGB", (w, 100), hex_), (x, 0))
        x += w
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def test_solid_colour_is_its_one_colour_and_dark():
    colors = pd.dominant_colors(_png(("#2e7d32", 1.0)))
    assert len(colors) == 1
    assert pd.hex_distance(colors[0], "#2e7d32") < 5
    assert pd.tone_of(colors) == "mid" or pd.tone_of(colors) == "dark"


def test_two_bands_give_two_colours_dominant_first():
    colors = pd.dominant_colors(_png(("#ffffff", 0.7), ("#000000", 0.3)))
    assert len(colors) == 2
    assert pd.hex_distance(colors[0], "#ffffff") < 5
    assert pd.tone_of(colors) == "light"


def test_a_speck_is_not_a_colour():
    colors = pd.dominant_colors(_png(("#ffffff", 0.97), ("#ff0000", 0.03)))
    assert len(colors) == 1


def test_colour_words():
    assert "oq" in pd.color_words_uz(["#ffffff"])
    assert pd.color_words_uz(["#24452c", "#25462d"]) == "to'q yashil"


def test_request_colours_prefer_the_exact_name():
    assert pd.colors_in_request("to'q yashil gulli oboy") == ["#24452c"]
    assert pd.colors_in_request("hammom, oq kafel") == ["#f7f7f5"]
    assert pd.colors_in_request("yorug' skandinav") == []


def test_request_patterns():
    assert pd.patterns_in_request("to'q yashil gulli oboy") == ["floral"]
    assert "wood" in pd.patterns_in_request("yog'och pol")


@pytest.mark.parametrize("text,expected", [
    ('{"pattern": "floral"}', "floral"),
    ('```json\n{"pattern":"Stripes"}\n```', "stripes"),
    ('{"pattern": "paisley"}', None),
    ("nothing", None),
])
def test_parse_pattern_answer(text, expected):
    assert pd.parse_pattern_answer(text) == expected


async def test_describe_image_without_vision_calls_no_model(monkeypatch):
    called = []
    monkeypatch.setattr(pd, "describe_pattern", lambda *a, **k: called.append(a))
    out = await pd.describe_image(_png(("#c8a477", 1.0)), "oboy", vision=False)
    assert out["ai_colors"] and out["ai_tone"] and "ai_pattern" not in out
    assert called == []


async def test_a_board_is_wood_without_vision():
    out = await pd.describe_image(_png(("#c8a477", 1.0)), "laminat", vision=False)
    assert out["ai_pattern"] == "wood"


async def test_describe_image_with_vision_asks_once(monkeypatch):
    async def fake(image, kind):
        return "floral"
    monkeypatch.setattr(pd, "describe_pattern", fake)
    out = await pd.describe_image(_png(("#2e7d32", 1.0)), "oboy", vision=True)
    assert out["ai_pattern"] == "floral"


async def test_load_picture_reads_a_floor_face_by_its_key(monkeypatch):
    from types import SimpleNamespace
    import app.core.storage as storage
    asked = []

    async def fake_download(key):
        asked.append(key)
        return b"x"
    monkeypatch.setattr(storage, "download_file", fake_download)
    row = SimpleNamespace(texture_key="materials/qa/fl0.jpg", texture_url="/media/materials/qa/fl0.jpg")
    assert await pd.load_picture("laminat", row) == b"x"
    wall = SimpleNamespace(storage_key="/media/wallpapers/a.jpg")
    await pd.load_picture("oboy", wall)
    assert asked == ["materials/qa/fl0.jpg", "wallpapers/a.jpg"]


async def test_a_floor_without_a_face_has_no_picture():
    from types import SimpleNamespace
    assert await pd.load_picture("plitka", SimpleNamespace(texture_key="materials/x.jpg", texture_url=None)) is None
