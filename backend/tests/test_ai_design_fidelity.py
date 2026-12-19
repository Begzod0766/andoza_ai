"""The AI design's 3D follows its picture (prod test 2026-12-19, «AI bilan 3 variant» ≈ 6.25/10).

The picture had a white or green sofa and the room got the orange one: the designer knew no piece's
colour. Now each piece's colours (furniture.ai_colors) are in the menu, the model says what colour each
piece is in the picture, and the server holds it to that; the picture's accent colour reaches the room.
"""
from __future__ import annotations

import pytest

from app.services import ai_designer as ad
from app.services import ai_design_shop as shop_
from app.services.product_description import color_name

WALLS = ["A", "B", "C", "D"]
ORANGE, WHITE, GREY, GREEN, BROWN = "#e13a03", "#efece6", "#8f8f8d", "#6f8f5a", "#4a2f1d"


@pytest.fixture(autouse=True)
def _keep_catalog_order(monkeypatch):
    monkeypatch.setattr("app.services.ai_designer.random.shuffle", lambda items: None)


def _item(id_, name, category, colors, room_type="mehmonxona"):
    return {"id": id_, "name_uz": name, "category": category, "room_type": room_type, "placement": "pol",
            "footprint_w": 200, "footprint_d": 90, "colors": colors}


CATALOG = [
    _item("izzy", "Uch kishilik divan ERGO IZZY", "divan", [ORANGE, "#1c1c1c"]),
    _item("white", "TERASA divan — Qaymoq rang", "divan", [WHITE]),
    _item("grey2", "Divan 2", "divan", [GREY]),
    _item("kreslo-brown", "Kreslo 1", "boshqa", [BROWN]),
    _item("kreslo-green", "Kreslo LINEA", "divan", [GREEN, GREY]),
    _item("rug", "Gilam 1", "boshqa", [GREY]),
    _item("table", "Jurnal stoli Pluton", "stol", [WHITE]),
]


def _menu(items=CATALOG):
    return ad.furniture_menu(items, "mehmonxona")


def _label(by_label, id_):
    return next(label for label, item in by_label.items() if item["id"] == id_)


def _validate(furniture, by_label, **extra):
    data = {"walls": {"main": {"type": "paint", "color": "#f2efe8"}}, "lights": [{"type": "ceiling", "zone": "center"}],
            "furniture": furniture, **extra}
    return ad.validate_plan(data, by_label, WALLS)


# --- the menu ---------------------------------------------------------------------------------------

def test_the_menu_says_each_piece_s_colour():
    lines, by_label = _menu()
    izzy = next(line for line in lines if "IZZY" in line)
    assert "rangi: to'q sariq" in izzy
    assert by_label[_label(by_label, "izzy")]["colors"] == [ORANGE, "#1c1c1c"]


def test_a_generic_shop_name_is_said_as_what_it_is_and_its_colour():
    # «Divan 2», «Kreslo 1», «Gilam 1» are a shop's own placeholders: the user never reads them.
    assert ad.display_name("Divan 2", "divan", [GREY]) == "kulrang divan"
    assert ad.display_name("Kreslo 1", "boshqa", [BROWN]) == f"{color_name(BROWN)} kreslo"
    assert ad.display_name("Gilam 1", "boshqa", []) == "gilam"
    assert ad.display_name("Vanna 2 (shishali)", "boshqa", None) == "vanna (shishali)"
    # A real name stays as it is.
    assert ad.display_name("Divan Loft", "divan", [GREY]) == "Divan Loft"
    assert ad.display_name("Ish stoli RS-3 (Rombik)", "stol", [GREY]) == "Ish stoli RS-3 (Rombik)"


# --- holding the plan to the picture's colours -------------------------------------------------------

def test_the_sofa_the_picture_shows_white_is_not_the_orange_one():
    _, by_label = _menu()
    plan = _validate([{"id": _label(by_label, "izzy"), "role": "sofa", "want_color": "#f4f1ea"}], by_label)
    assert [f["id"] for f in plan.furniture] == ["white"]


def test_with_no_piece_of_that_colour_a_quiet_one_is_taken_not_a_loud_one():
    _, by_label = _menu([c for c in CATALOG if c["id"] != "white"])
    plan = _validate([{"id": _label(by_label, "izzy"), "role": "sofa", "want_color": "#2e5d8a"}], by_label)
    assert plan.furniture[0]["id"] == "grey2"


def test_a_piece_of_the_asked_colour_is_kept():
    _, by_label = _menu()
    plan = _validate([{"id": _label(by_label, "white"), "role": "sofa", "want_color": "#f7f7f5"}], by_label)
    assert plan.furniture[0]["id"] == "white"


def test_without_a_colour_wish_the_model_s_piece_stays():
    _, by_label = _menu()
    plan = _validate([{"id": _label(by_label, "izzy"), "role": "sofa"}], by_label)
    assert plan.furniture[0]["id"] == "izzy"


def test_the_plan_s_pieces_carry_their_colours():
    _, by_label = _menu()
    plan = _validate([{"id": _label(by_label, "white"), "role": "sofa"}], by_label)
    assert plan.furniture[0]["colors"] == [WHITE]


# --- the accent colour ---------------------------------------------------------------------------------

def test_the_picture_s_green_armchair_reaches_the_room():
    _, by_label = _menu()
    plan = _validate(
        [{"id": _label(by_label, "white"), "role": "sofa"}, {"id": _label(by_label, "kreslo-brown"), "role": "armchair"}],
        by_label, image_accent=GREEN,
    )
    assert "kreslo-green" in [f["id"] for f in plan.furniture]
    assert plan.accent == {"color": GREEN, "held": "furniture"}


def test_an_accent_no_piece_has_goes_to_a_wall_and_says_so():
    _, by_label = _menu([c for c in CATALOG if c["id"] != "kreslo-green"])
    plan = _validate([{"id": _label(by_label, "white"), "role": "sofa"}], by_label, image_accent=GREEN,
                     image_notes="Rasmdan och devorlar va yashil aksentlar olindi. Pol yog'och.")
    assert plan.walls["accent"]["color"] == GREEN
    assert plan.accent["held"] == "wall"
    assert "yashil aksentlar olindi" not in plan.image_notes
    assert "devor" in plan.image_notes and "yashil" in plan.image_notes


def test_an_accent_the_walls_already_have_is_not_painted_again():
    _, by_label = _menu([c for c in CATALOG if c["id"] != "kreslo-green"])
    data = {"walls": {"main": {"type": "paint", "color": GREEN}}, "lights": [], "furniture": [
        {"id": _label(by_label, "white"), "role": "sofa"}], "image_accent": GREEN}
    plan = ad.validate_plan(data, by_label, WALLS)
    assert "accent" not in plan.walls
    assert plan.accent["held"] == "wall"


# --- the floor lamp ---------------------------------------------------------------------------------

def test_a_floor_lamp_stands_in_a_corner_not_in_the_middle():
    _, by_label = _menu()
    data = {"walls": {"main": {"type": "paint", "color": "#ffffff"}},
            "lights": [{"type": "ceiling", "zone": "center"}, {"type": "floor_lamp", "zone": "center"},
                       {"type": "floor_lamp", "zone": "wall_B"}], "furniture": []}
    plan = ad.validate_plan(data, by_label, WALLS)
    zones = [l["zone"] for l in plan.lights if l["type"] == "floor_lamp"]
    assert all(z.startswith("corner_") for z in zones)
    assert zones[1] in ("corner_A_B", "corner_B_C")


# --- the request's accent is not the floor's or the walls' colour -------------------------------------

def test_a_green_accent_in_the_request_is_not_a_green_floor_or_green_walls():
    wall, floor = shop_.wants_for("yorug', tabiiy yog'och, yashil aksent")
    assert not floor.colors and not wall.colors


# --- a shop product's Russian name is said in Uzbek -----------------------------------------------------

def test_a_russian_product_name_is_said_by_its_brand_kind_and_colour():
    from app.services.product_description import uz_product_name

    said = uz_product_name("Паркетная доска Avazzo 10110747A5242111", "parket", ["#c8a477"])
    assert said == "Avazzo parketi (och yog'och)"
    assert uz_product_name("Обои флизелиновые", "oboy", ["#8f8f8d"]) == "kulrang oboy"
    # An Uzbek or Latin name is the seller's own: kept.
    assert uz_product_name("Jakon geometrik", "oboy", ["#8f8f8d"]) == "Jakon geometrik"


def test_a_concept_s_own_colours_write_no_not_in_the_shop_note():
    floors = {"P1": {"id": "p1", "name": "Eman laminat", "category": "laminat", "colors": ["#c8a477"], "ai_pattern": "wood"}}
    menus = shop_.ShopMenus([], ["P1: Eman laminat"], {}, floors)
    data = {"walls": {"main": {"type": "paint", "color": "#ffffff"}}, "floor": {"type": "shop_floor", "id": "P1"},
            "lights": [], "furniture": []}
    wants = (shop_.Wanted(["#b5573a"], [], None), shop_.Wanted(["#4f8a4b"], [], None))
    plan = ad.validate_plan(data, {}, WALLS, shop=menus, wants=wants)
    assert plan.floor["id"] == "p1"
    assert plan.shop_notes == []


def test_one_coffee_table_per_room():
    _, by_label = _menu(CATALOG + [_item("table2", "Jurnal stoli Space", "stol", [GREY])])
    plan = _validate([{"id": _label(by_label, "table"), "role": "coffee_table"},
                      {"id": _label(by_label, "table2"), "role": "coffee_table"}], by_label)
    assert [f["id"] for f in plan.furniture] == ["table"]


def test_the_summary_may_say_the_green_armchair_the_plan_holds_but_not_a_red_one():
    from app.services.ai_design_text import summary_problems

    _, by_label = _menu()
    plan = _validate([{"id": _label(by_label, "kreslo-green"), "role": "armchair"}], by_label, image_accent=GREEN)
    assert not summary_problems("Yashil kreslo xonaga aksent beradi.", plan)
    assert summary_problems("Qizil kreslo xonaga aksent beradi.", plan)
