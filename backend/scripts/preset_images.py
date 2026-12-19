"""Draw the picture on each ready-made style's card (spec 2026-12-19 «tayyor uslub kartalariga rasm»).

One photo per preset, drawn once and kept in the repo (frontend/public/presets/<id>.webp). The prompt
is built from the preset itself (walls, accent wall, floor, ceiling, lights, furniture), so the picture
shows what applying the style gives and nothing it does not (no fireplace, no other colours).

    python - --presets design_presets.json --out DIR [--only id,id] [--quality high] [--dry-run] < preset_images.py

Paid: one image call per preset drawn. Self-contained but for ``app.services.image_gen``, so it can be
piped into the API image that holds the key; the key is never read or printed here.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

LIGHT_EN = {
    "chandelier": "a classic chandelier",
    "bra": "wall sconces",
    "pendant": "a simple pendant lamp",
    "floor_lamp": "a floor lamp",
    "spotlight": "small ceiling spotlights",
    "downlight": "recessed downlights",
    "led_linear": "a linear LED ceiling light",
    "led_panel": "a flat LED ceiling panel",
    "led_track": "a black LED track light",
    "track": "black industrial track spotlights",
}
KIND_EN = {
    "divan": "a sofa", "kreslo": "an armchair", "stol": "a coffee table", "gilam": "a rug",
    "tumba": "a low TV unit", "shkaf": "a bookcase", "karavot": "a bed", "tumbochka": "a nightstand",
    "garderob": "a wardrobe", "yozuv_stoli": "a desk", "ovqat_stoli": "a dining table", "stul": "dining chairs",
}
STYLE_EN = {
    "neoklassika": "neoclassical", "zamonaviy": "contemporary", "hitech": "high-tech", "milliy": "Uzbek national (oriental)",
    "dark": "dark moody", "skandinav": "Scandinavian", "klassik": "classic", "loft": "industrial loft",
    "minimalist": "minimalist",
}
FLOOR_EN = {
    "parquet": "wooden parquet", "laminate": "wood-look laminate", "tile": "light grey large-format glossy porcelain tile",
    "concrete": "polished grey concrete",
}
PATTERN_EN = {"herringbone": "in a herringbone pattern", "wood_strip": "in long planks"}
OBOY_EN = {"gul": "floral", "damask": "damask"}
CEILING_EN = {
    "flat": "a flat smooth ceiling",
    "double_layer": "a two-level plasterboard ceiling with a recessed centre",
    "floating": "a floating ceiling with a hidden glowing gap along its edge",
    "border": "a ceiling with a dropped border around the room",
    "non_drop": "a plain painted ceiling",
    "recessed": "a ceiling with a recessed centre panel",
    "stretch": "a smooth stretch ceiling",
}
NEGATIVE = (
    "No fireplace, no columns, no stairs, no plants taller than the sofa, no colours other than those named "
    "(a neutral sofa is fine). "
    "Photorealistic interior photograph, eye-level wide shot from the doorway, natural daylight from a window "
    "on the left. No text, no letters, no words, no logos, no watermark, no people, no faces."
)


def colour_word(hex_colour: str) -> str:
    """A plain name for a hex colour, said next to it: image models follow words better than codes."""
    import colorsys

    r, g, b = (int(hex_colour[i:i + 2], 16) / 255 for i in (1, 3, 5))
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    hue = h * 360
    tone = "very dark" if l < 0.2 else "dark" if l < 0.38 else "mid" if l < 0.62 else "light" if l < 0.88 else "near-white"
    if l > 0.99:
        return "pure white"
    if s < 0.12 or (l > 0.9 and s < 0.3):
        base = {"very dark": "charcoal black", "dark": "charcoal grey", "mid": "grey", "light": "light grey",
                "near-white": "off-white"}[tone] if not (0.88 <= l < 0.92) else "light grey"
        if s >= 0.08 and 20 <= hue <= 60 and tone in ("light", "near-white"):
            base = "warm " + base
        return base
    if hue < 15 or hue >= 345:
        name = "red"
    elif hue < 45:
        name = ("rust terracotta" if s > 0.5 else "brown") if l < 0.5 else "beige" if l > 0.75 else "honey oak"
    elif hue < 65:
        name = "gold" if s > 0.5 and l < 0.7 else "cream"
    else:
        name = "coloured"
    if name in ("beige", "cream", "honey oak", "rust terracotta") or tone in ("mid",):
        return name
    return f"{tone} {name}"


def _c(hex_colour: str) -> str:
    return f"{colour_word(hex_colour)} ({hex_colour})"


def _walls(preset: dict) -> str:
    main = preset["walls"]["main"]
    if main["type"] == "paint":
        text = f"Walls painted matte {_c(main['color'])}"
    else:
        text = (
            f"Walls covered in {OBOY_EN.get(main.get('pattern'), 'patterned')} wallpaper, "
            f"{_c(main['base_color'])} background with a {_c(main['accent_color'])} pattern"
        )
    accent = preset["walls"].get("accent")
    if accent:
        text += f"; the wall behind the sofa is an accent wall painted {_c(accent['color'])}"
    return text + "."


def _floor(preset: dict) -> str:
    floor = preset["floor"]
    text = f"Floor: {FLOOR_EN[floor['type']]}"
    if floor.get("pattern") in PATTERN_EN:
        text += f" {PATTERN_EN[floor['pattern']]}"
    if floor.get("tint"):
        text += f", colour {_c(floor['tint'])}"
    return text + "."


def _ceiling(preset: dict) -> str:
    trim = preset["trim"]
    ceiling = trim["ceiling"]
    settings = ceiling.get("settings") or {}
    text = f"Ceiling: {CEILING_EN.get(ceiling['design'], 'a flat ceiling')}, colour {_c(settings.get('color', '#ffffff'))}"
    if settings.get("strip"):
        warm = "warm" if (settings.get("stripK") or 3000) <= 3000 else "neutral white"
        text += f", with a hidden {warm} LED strip"
    if trim.get("cornice"):
        text += ", a moulded cornice where the walls meet it"
    return text + "."


def preset_prompt(preset: dict) -> str:
    style = STYLE_EN.get(preset["id"], preset["id"])
    lights = ", ".join(dict.fromkeys(LIGHT_EN[light["type"]] for light in preset["lights"]))
    furniture = ", ".join(dict.fromkeys(KIND_EN[item["kind"]] for item in preset["furniture"]))
    return " ".join([
        f"{'An' if style[0].lower() in 'aeiou' else 'A'} {style} style living room, about 5 by 4 metres, ceiling 2.8 m, in a modern apartment.",
        _walls(preset), _floor(preset), _ceiling(preset),
        f"Lighting: {lights}, all switched on softly.",
        f"Furniture in {style} style: {furniture} — only these pieces, uncluttered."
        + ("" if any(i["kind"] == "gilam" for i in preset["furniture"]) else " No rug on the floor."),
        NEGATIVE,
    ])


def _patched_generate():
    """``generate_image`` with a longer timeout (a high-quality picture can take longer than the
    studio's 90 s) and no silent retry, so each call counted is one paid call. Patched once."""
    from app.services import image_gen  # only inside the API image

    image_gen._TIMEOUT = 300.0
    client = image_gen._openai_client
    image_gen._openai_client = lambda: client().with_options(max_retries=0, timeout=300.0)
    return image_gen.generate_image


async def _main(args: argparse.Namespace) -> int:
    presets = json.loads(Path(args.presets).read_text())["presets"]
    only = set(args.only.split(",")) if args.only else None
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    calls = 0
    generate_image = None if args.dry_run else _patched_generate()
    for preset in presets:
        if only and preset["id"] not in only:
            continue
        prompt = preset_prompt(preset)
        (out / f"{preset['id']}.prompt.txt").write_text(prompt)
        if args.dry_run:
            print(f"## {preset['id']}\n{prompt}\n")
            continue

        meta: dict = {}
        calls += 1
        try:
            jpeg = await generate_image(prompt, model=args.model, quality=args.quality, meta=meta)
        except Exception as exc:  # keep going: one refusal should not cost the others
            print(f"{preset['id']}: FAILED {type(exc).__name__}", flush=True)
            continue
        (out / f"{preset['id']}.jpg").write_bytes(jpeg)
        print(f"{preset['id']}: ok {len(jpeg)} bytes {meta.get('seconds')} s", flush=True)
    print(f"paid image calls: {calls}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--presets", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--only", default="")
    parser.add_argument("--model", default="gpt-image-2")
    parser.add_argument("--quality", default="high")
    parser.add_argument("--dry-run", action="store_true")
    return asyncio.run(_main(parser.parse_args()))


if __name__ == "__main__":
    sys.exit(main())
