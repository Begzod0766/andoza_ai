"""The prompt that draws each ready-made style's card picture (spec 2026-12-19 «tayyor uslub rasmi»)."""
import importlib.util
import json
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("preset_images", BACKEND / "scripts" / "preset_images.py")
preset_images = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(preset_images)

PRESETS = json.loads((BACKEND / "app" / "data" / "design_presets.json").read_text())["presets"]


@pytest.mark.parametrize("preset", PRESETS, ids=[p["id"] for p in PRESETS])
def test_prompt_names_the_presets_own_finish(preset):
    prompt = preset_images.preset_prompt(preset)
    main = preset["walls"]["main"]
    colours = [main["color"]] if main["type"] == "paint" else [main["base_color"], main["accent_color"]]
    if preset["walls"].get("accent"):
        colours.append(preset["walls"]["accent"]["color"])
    for c in colours:
        assert c.lower() in prompt.lower()
    floor = preset["floor"]
    assert {"parquet": "parquet", "laminate": "laminate", "tile": "tile", "concrete": "concrete"}[floor["type"]] in prompt
    if floor["pattern"] == "herringbone":
        assert "herringbone" in prompt
    if floor.get("tint"):
        assert floor["tint"].lower() in prompt.lower()
    ceiling = preset["trim"]["ceiling"]["settings"]["color"]
    assert ceiling.lower() in prompt.lower()


@pytest.mark.parametrize("preset", PRESETS, ids=[p["id"] for p in PRESETS])
def test_prompt_lists_its_lights_and_furniture_and_nothing_else(preset):
    prompt = preset_images.preset_prompt(preset)
    for light in preset["lights"]:
        assert preset_images.LIGHT_EN[light["type"]] in prompt
    for item in preset["furniture"]:
        assert preset_images.KIND_EN[item["kind"]] in prompt
    assert "No fireplace" in prompt
    assert "No text" in prompt


def test_oboy_walls_say_their_pattern():
    by_id = {p["id"]: p for p in PRESETS}
    assert "damask" in preset_images.preset_prompt(by_id["klassik"])
    assert "floral" in preset_images.preset_prompt(by_id["milliy"])


def test_ceiling_design_is_described():
    by_id = {p["id"]: p for p in PRESETS}
    assert "two-level" in preset_images.preset_prompt(by_id["neoklassika"])
    assert "LED strip" not in preset_images.preset_prompt(by_id["skandinav"])


def test_article_and_no_repeated_lights():
    by_id = {p["id"]: p for p in PRESETS}
    assert preset_images.preset_prompt(by_id["loft"]).startswith("An industrial loft")
    assert preset_images.preset_prompt(by_id["neoklassika"]).count("wall sconces") == 1


@pytest.mark.parametrize("preset", PRESETS, ids=[p["id"] for p in PRESETS])
def test_a_preset_without_a_rug_asks_for_none(preset):
    prompt = preset_images.preset_prompt(preset)
    has_rug = any(i["kind"] == "gilam" for i in preset["furniture"])
    assert ("No rug" in prompt) is (not has_rug)
