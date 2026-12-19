"""AI design with the shop's own wallpapers, floors and paints (spec 2026-12-18)."""
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from app.services import ai_design_shop as shop
from app.services import ai_designer as ad

WALLS = ["A", "B", "C", "D"]


def _wp(i, name, colors, pattern, tone="mid", price=85_000):
    return {"id": f"wp-{i}", "name": name, "store_name": "Oboy Market", "price_uzs": price, "unit": "rulon",
            "url": f"https://x/media/wallpapers/{i}.jpg", "width_cm": 106.0, "rapport_cm": None,
            "colors": colors, "ai_pattern": pattern, "tone": tone}


def _fl(i, name, category, colors, pattern=None, tone="light", price=120_000):
    return {"id": f"fl-{i}", "name": name, "store_name": "Pol Uyi", "price_uzs": price, "unit": "m2",
            "category": category, "image_url": f"https://x/{i}.jpg", "tile_w_mm": 300 if category == "plitka" else None,
            "tile_h_mm": 600 if category == "plitka" else None, "colors": colors,
            "ai_pattern": pattern or ("wood" if category != "plitka" else "tile_plain"), "tone": tone,
            "material": {"id": f"fl-{i}", "category": category, "name_uz": name, "texture_url": f"https://x/{i}.jpg"}}


CATALOG = shop.ShopCatalog(
    wallpapers=[
        _wp(1, "Jakon", ["#a9c99a", "#f7f7f5"], "geometric", "light"),
        _wp(2, "Roza", ["#e7b3bd", "#f7f7f5"], "floral", "light"),
        _wp(3, "Grafit", ["#4d4d4c"], "plain", "dark"),
    ],
    floors=[
        _fl(1, "Dub Natural", "laminat", ["#c8a477"]),
        _fl(2, "Venge", "parket", ["#4a2f1d"], tone="dark"),
        _fl(3, "Oq Kafel", "plitka", ["#f2f2f0"]),
        _fl(4, "Kulrang Kafel", "plitka", ["#8f8f8d"], tone="mid"),
    ],
    paints=[
        {"id": "pt-base", "name": "Baza", "store_name": "Rang", "price_uzs": 90_000, "unit": "dona", "color_hex": None, "image_url": None},
        {"id": "pt-base2", "name": "Baza Premium", "store_name": "Rang", "price_uzs": 150_000, "unit": "dona", "color_hex": None, "image_url": None},
        {"id": "pt-green", "name": "Yashil", "store_name": "Rang", "price_uzs": 120_000, "unit": "dona", "color_hex": "#2e7d32", "image_url": None},
    ],
)


def _validate(data, prompt="", room_type=None):
    menus = shop.shop_menus(CATALOG, prompt, room_type)
    return ad.validate_plan(data, {}, WALLS, shop=menus, paints=CATALOG.paints, prompt=prompt)


def _label(menus_by_label, product_id):
    return next(label for label, item in menus_by_label.items() if item["id"] == product_id)


def test_menus_label_every_product_with_words():
    menus = shop.shop_menus(CATALOG, "", "mehmonxona")
    assert len(menus.o_lines) == 3 and len(menus.p_lines) == 4
    line = next(l for l in menus.o_lines if "Jakon" in l)
    assert line.startswith("O") and "och yashil" in line and "geometrik" in line and "106sm" in line and "85k" in line
    # A dry room: boards before tiles.
    assert menus.p_by_label["P1"]["category"] != "plitka"


def test_a_wet_room_is_offered_tiles_only():
    menus = shop.shop_menus(CATALOG, "hammom, oq kafel", "hammom")
    assert {i["category"] for i in menus.p_by_label.values()} == {"plitka"}
    assert menus.p_by_label["P1"]["name"] == "Oq Kafel"


def test_a_label_maps_to_the_real_product():
    menus = shop.shop_menus(CATALOG, "", None)
    label = _label(menus.o_by_label, "wp-3")
    p = ad.validate_plan({"walls": {"main": {"type": "shop_oboy", "id": label}}}, {}, WALLS, shop=menus)
    main = p.walls["main"]
    assert main["type"] == "shop_oboy" and main["id"] == "wp-3" and main["url"].endswith("3.jpg") and main["width_cm"] == 106.0
    assert p.shop_notes == [] and p.warnings == []


def test_an_invented_label_becomes_the_closest_product():
    p = _validate({"walls": {"main": {"type": "shop_oboy", "id": "O99", "want_color": "#e7b3bd", "want_pattern": "floral"}}})
    assert p.walls["main"]["id"] == "wp-2"
    assert any("eng yaqini" in w for w in p.warnings)


def test_floral_request_gets_the_floral_product_even_if_the_model_picked_stripes():
    menus = shop.shop_menus(CATALOG, "pushti gulli oboy", None)
    label = _label(menus.o_by_label, "wp-1")
    p = ad.validate_plan({"walls": {"main": {"type": "shop_oboy", "id": label}}}, {}, WALLS, shop=menus, prompt="pushti gulli oboy")
    assert p.walls["main"]["id"] == "wp-2"
    assert p.shop_notes == []


def test_nothing_matches_closest_with_a_plain_uzbek_note():
    prompt = "to'q yashil gulli oboy"
    p = _validate({"walls": {"main": {"type": "shop_oboy", "id": "O1"}}}, prompt)
    assert p.walls["main"]["type"] == "shop_oboy"
    assert len(p.shop_notes) == 1
    note = p.shop_notes[0]
    # The spec's own example: the light green one, not a grey and not the pink floral.
    assert note == "Do'konda to'q yashil gulli oboy yo'q, eng yaqini: Jakon (och yashil, oq, geometrik)."
    assert p.walls["main"]["id"] == "wp-1"


def test_paint_answer_to_a_wallpaper_request_becomes_the_closest_wallpaper():
    # Live gpt-4.1-mini answered «to'q yashil gulli oboy» with dark green paint: wallpaper was asked.
    p = _validate({"walls": {"main": {"type": "paint", "color": "#1a401a"}}}, "to'q yashil gulli oboy")
    assert p.walls["main"]["type"] == "shop_oboy"
    assert p.walls["main"]["id"] == "wp-1"
    assert p.shop_notes == ["Do'konda to'q yashil gulli oboy yo'q, eng yaqini: Jakon (och yashil, oq, geometrik)."]


def test_paint_stays_paint_when_no_wallpaper_was_asked():
    p = _validate({"walls": {"main": {"type": "paint", "color": "#1a401a"}}}, "to'q yashil devor")
    assert p.walls["main"]["type"] == "paint"


def test_no_note_for_a_floor_colour_only_the_model_chose():
    # The request said nothing of the floor: the model's own floor colour is no «eng yaqini» wish.
    p = _validate({"floor": {"type": "shop_floor", "id": "P1", "want_color": "#1a401a"}}, "to'q yashil gulli oboy")
    assert p.floor["type"] == "shop_floor"
    assert not any("pol" in n for n in p.shop_notes)


def test_an_old_style_wallpaper_answer_becomes_a_shop_product():
    p = _validate({"walls": {"main": {"type": "oboy", "pattern": "gul", "base_color": "#e7b3bd", "accent_color": "#ffffff"}}})
    assert p.walls["main"]["type"] == "shop_oboy" and p.walls["main"]["id"] == "wp-2"


def test_floor_label_carries_its_kind_and_material():
    menus = shop.shop_menus(CATALOG, "", None)
    label = _label(menus.p_by_label, "fl-3")
    p = ad.validate_plan({"floor": {"type": "shop_floor", "id": label}}, {}, WALLS, shop=menus)
    assert p.floor["type"] == "shop_floor" and p.floor["floor_type"] == "tile"
    assert p.floor["material"]["id"] == "fl-3" and p.floor["store_name"] == "Pol Uyi"


def test_an_old_style_floor_becomes_the_closest_product_of_its_kind():
    p = _validate({"floor": {"type": "parquet", "pattern": "herringbone", "tint": "#4a2f1d"}})
    assert p.floor["id"] == "fl-2" and p.floor["floor_type"] == "parquet"
    p = _validate({"floor": {"type": "laminate", "pattern": None, "tint": None}})
    assert p.floor["category"] == "laminat"


def test_wood_floor_request_is_not_a_tile():
    menus = shop.shop_menus(CATALOG, "yorug' skandinav, yog'och pol", "mehmonxona")
    label = _label(menus.p_by_label, "fl-3")
    p = ad.validate_plan({"floor": {"type": "shop_floor", "id": label}}, {}, WALLS, shop=menus, prompt="yorug' skandinav, yog'och pol")
    assert p.floor["ai_pattern"] == "wood" and p.floor["id"] == "fl-1"


def test_concrete_stays_a_plain_floor():
    p = _validate({"floor": {"type": "concrete"}})
    assert p.floor == {"type": "concrete", "pattern": None, "tint": None}


def test_paint_is_tied_to_the_exact_colour_product():
    p = _validate({"walls": {"main": {"type": "paint", "color": "#2e7d32"}}})
    assert p.walls["main"]["material_id"] == "pt-green" and p.walls["main"]["color"] == "#2e7d32"


def test_paint_with_no_colour_match_is_a_base():
    # A base at random, not the cheapest every time (prod 2026-12-18: one enamel in all 12 designs).
    p = _validate({"walls": {"main": {"type": "paint", "color": "#d9c7a7"}}})
    assert p.walls["main"]["material_id"] in ("pt-base", "pt-base2")


def test_no_shop_keeps_the_old_kinds():
    p = ad.validate_plan({"walls": {"main": {"type": "oboy", "pattern": "gul", "base_color": "#ffffff", "accent_color": "#000000"}},
                          "floor": {"type": "tile"}}, {}, WALLS)
    assert p.walls["main"]["type"] == "oboy" and p.floor["type"] == "tile"
    p = ad.validate_plan({"walls": {"main": {"type": "paint", "color": "#ffffff"}}}, {}, WALLS)
    assert p.walls["main"] == {"type": "paint", "color": "#ffffff"}


def test_a_shop_kind_with_no_shop_is_dropped_not_invented():
    p = ad.validate_plan({"walls": {"main": {"type": "shop_oboy", "id": "O1"}}, "floor": {"type": "shop_floor", "id": "P1"},
                          "lights": [{"type": "chandelier", "zone": "center"}]}, {}, WALLS)
    assert "main" not in p.walls and p.floor is None


def test_wants_split_by_surface():
    wall, floor = shop.wants_for("to'q yashil gulli oboy, oq kafel pol")
    assert wall.colors == ["#24452c"] and wall.patterns == ["floral"]
    assert floor.colors == ["#f7f7f5"]
    wall, floor = shop.wants_for("yorug' skandinav, yog'och pol")
    assert wall.tone == "light" and floor.tone == "light" and floor.patterns == ["wood"] and wall.patterns == []


ROOM = {"name": "Xona", "room_type": "mehmonxona", "width": 4.0, "depth": 3.0, "ceiling_h": 2.7,
        "walls": [{"id": w, "length": 4.0, "openings": []} for w in WALLS]}


async def test_design_room_sends_the_menus_and_adds_the_note():
    reply = {"title": "Yashil", "walls": {"main": {"type": "shop_oboy", "id": "O1"}},
             "floor": {"type": "shop_floor", "id": "P1"}, "lights": [{"type": "chandelier", "zone": "center"}],
             "furniture": [], "summary": "Devorlar yashil tusda, pol yog'ochdan."}
    call = AsyncMock(return_value=SimpleNamespace(content=[SimpleNamespace(type="text", text=json.dumps(reply))]))
    with patch("app.services.ai_designer.call_llm", new=call):
        p = await ad.design_room("to'q yashil gulli oboy", ROOM, [], user_id="u", shop=CATALOG)
    message = call.await_args.kwargs["messages"][0]["content"]
    assert "Do'kon oboylari" in message and "Do'kon pollari" in message and "O1: " in message and "P1: " in message
    assert "Oboy naqshlari" not in message
    assert "eng yaqini" in p.summary
    assert p.walls["main"]["type"] == "shop_oboy"


async def test_design_room_without_a_shop_sends_the_old_menu():
    reply = {"title": "t", "walls": {"main": {"type": "paint", "color": "#ffffff"}}, "lights": [], "furniture": [], "summary": "Oq devorlar."}
    call = AsyncMock(return_value=SimpleNamespace(content=[SimpleNamespace(type="text", text=json.dumps(reply))]))
    with patch("app.services.ai_designer.call_llm", new=call):
        await ad.design_room("oq xona", ROOM, [], user_id="u")
    message = call.await_args.kwargs["messages"][0]["content"]
    assert "Oboy naqshlari" in message and "Do'kon oboylari" not in message


def test_summary_naming_the_replaced_product_loses_that_sentence():
    # Live: the model wrote «Roza oboyi» while the server put Jakon in its place.
    from app.services.ai_design_text import reconcile_summary

    menus = shop.shop_menus(CATALOG, "to'q yashil gulli oboy", None)
    roza = _label(menus.o_by_label, "wp-2")
    p = ad.validate_plan({
        "summary": "Devorda to'q yashil gulli Roza oboyi. Pol yorug'.",
        "walls": {"main": {"type": "shop_oboy", "id": roza}},
    }, {}, WALLS, shop=menus, paints=CATALOG.paints, prompt="to'q yashil gulli oboy")
    assert p.walls["main"]["name"] == "Jakon"
    wrong = reconcile_summary(p, [], {}, {})
    assert any("Roza" in w for w in wrong)
    assert "Roza" not in p.summary


def test_a_bathroom_is_offered_no_wallpaper_and_gets_paint():
    # Live: «hammom, oq kafel» put «Oq Tekstura» wallpaper on bathroom walls the studio paints.
    menus = shop.shop_menus(CATALOG, "hammom, oq kafel", "hammom")
    assert menus.o_by_label == {} and menus.o_lines == []
    p = ad.validate_plan({"walls": {"main": {"type": "shop_oboy", "id": "O1", "want_color": "#f2f2f0"}}},
                         {}, WALLS, shop=menus, paints=CATALOG.paints, prompt="hammom, oq kafel")
    assert p.walls["main"]["type"] == "paint"
    assert p.walls["main"]["color"] == "#f2f2f0"
