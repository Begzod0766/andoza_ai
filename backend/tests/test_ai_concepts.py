"""Three concepts per request and keeping the three plans apart (spec 2026-12-18 «AI o'zi chizgan ilhom»)."""
from __future__ import annotations

import json
from unittest.mock import AsyncMock

import pytest

from app.services import ai_concepts as ac
from app.services.ai_design_shop import ShopCatalog
from app.services.ai_designer import DesignError
from app.services.llm import LLMMessage, TextBlock

ROOM = {
    "area": 12.0, "width": 4.0, "depth": 3.0, "ceiling_h": 2.7, "room_type": "yotoqxona",
    "walls": [{"id": w, "length": l, "openings": []} for w, l in (("A", 4.0), ("B", 3.0), ("C", 4.0), ("D", 3.0))],
}


def _concept(kind, wall="#f3efe7", floor_cat="laminat", wall_kind="paint"):
    return {
        "kind": kind, "name": f"{kind} nomi", "idea": "Bir jumla.", "palette": [wall, "#222222", "#888888"],
        "wall": {"kind": wall_kind, "color": wall, "pattern": None},
        "floor": {"category": floor_cat, "color": "#c8a77e"}, "image_prompt": "a room",
    }


def _llm(monkeypatch, concepts):
    fake = AsyncMock(return_value=LLMMessage(content=[TextBlock(text=json.dumps({"concepts": concepts}))]))
    monkeypatch.setattr(ac, "call_llm", fake)
    return fake


def _shop(floors=None, wallpapers=None, paints=None):
    return ShopCatalog(wallpapers=wallpapers or [], floors=floors or [], paints=paints or [])


def _floor(fid, category="laminat", color="#c8a77e", price=100_000):
    return {"id": fid, "name": f"Pol {fid}", "category": category, "colors": [color], "price_uzs": price,
            "unit": "m2", "image_url": None, "material": None}


def _wallpaper(wid, color="#d8cfc0", pattern="geometric"):
    return {"id": wid, "name": f"Oboy {wid}", "url": "u", "colors": [color], "ai_pattern": pattern, "price_uzs": 95_000}


async def test_three_concepts_in_kind_order(monkeypatch):
    _llm(monkeypatch, [_concept("unexpected", "#b8644a"), _concept("safe"), _concept("bold", "#1f5e4f")])
    out = await ac.generate_concepts("yorug' yotoqxona", ROOM, None)
    assert [c.kind for c in out] == ["safe", "bold", "unexpected"]


async def test_missing_concept_is_filled_from_the_spares(monkeypatch):
    _llm(monkeypatch, [_concept("safe"), _concept("bold", "#1f5e4f")])
    out = await ac.generate_concepts("p", ROOM, None)
    assert [c.kind for c in out] == ["safe", "bold", "unexpected"]
    assert out[2].name and all(
        ac.hex_distance(out[2].wall["color"], o.wall["color"]) >= ac.SAME_COLOUR for o in out[:2]
    )


async def test_a_concept_like_another_is_replaced(monkeypatch):
    _llm(monkeypatch, [_concept("safe"), _concept("bold", "#f4f0e8"), _concept("unexpected", "#b8644a")])
    out = await ac.generate_concepts("p", ROOM, None)
    assert ac.hex_distance(out[1].wall["color"], out[0].wall["color"]) >= ac.SAME_COLOUR


async def test_no_usable_concept_raises(monkeypatch):
    _llm(monkeypatch, [{"kind": "safe"}])
    with pytest.raises(DesignError):
        await ac.generate_concepts("p", ROOM, None)


async def test_avoid_list_reaches_the_prompt_and_no_pool_is_counted(monkeypatch):
    fake = _llm(monkeypatch, [_concept("safe"), _concept("bold", "#1f5e4f"), _concept("unexpected", "#b8644a")])
    await ac.generate_concepts("p", ROOM, None, avoid=[{"name": "Zumrad va guruch", "palette": ["#1f5e4f"]}])
    kwargs = fake.await_args.kwargs
    assert "Zumrad va guruch" in kwargs["messages"][0]["content"]
    assert kwargs["user_id"] is None


async def test_floor_category_the_shop_lacks_is_replaced(monkeypatch):
    _llm(monkeypatch, [_concept("safe", floor_cat="parket"), _concept("bold", "#1f5e4f"), _concept("unexpected", "#b8644a")])
    out = await ac.generate_concepts("p", ROOM, _shop(floors=[_floor("f1", "laminat")]))
    assert out[0].floor["category"] == "laminat"


def test_shop_brief_has_no_labels_or_names():
    brief = ac.shop_brief(_shop(floors=[_floor("f1")], wallpapers=[_wallpaper("w1")], paints=[{"id": "p", "name": "Inoria"}]))
    assert "O1" not in brief and "P1" not in brief
    assert "Pol f1" not in brief and "Oboy w1" not in brief and "Inoria" not in brief
    assert len(brief) <= 1200


def _concept_obj(kind="bold", wall="#1f5e4f", floor_color="#7a5634"):
    return ac.Concept(kind=kind, name="n", idea="i", palette=[wall, "#d9a53a", "#efe9de"],
                      wall={"kind": "paint", "color": wall, "pattern": None},
                      floor={"category": "laminat", "color": floor_color}, image_prompt="p")


def _plan(floor=None, main=None):
    return {"title": "t", "summary": "Pol — laminat «Pol f1».", "walls": {"main": main or {"type": "paint", "color": "#f3efe7"}},
            "floor": floor, "lights": [], "furniture": [], "trim": None}


def test_diversify_swaps_repeated_floor_for_same_category():
    from app.services.ai_design_shop import floor_entry

    shop = _shop(floors=[_floor("f1"), _floor("f2", color="#7a5634"), _floor("f3", color="#eeeeee"), _floor("t1", "plitka", "#7a5634")])
    taken = [_plan(floor_entry(shop.floors[0]), {"type": "paint", "color": "#ffffff"})]
    plan = _plan(floor_entry(shop.floors[0]), {"type": "paint", "color": "#1f5e4f"})
    ac.diversify(plan, _concept_obj(), taken, shop)
    assert plan["floor"]["id"] == "f2"
    assert "f2" in plan["summary"] and "f1" not in plan["summary"]


def test_diversify_swaps_repeated_wallpaper():
    from app.services.ai_design_shop import wallpaper_entry

    shop = _shop(wallpapers=[_wallpaper("w1"), _wallpaper("w2", "#1f5e4f")])
    taken = [_plan(main=wallpaper_entry(shop.wallpapers[0]))]
    plan = _plan(main=wallpaper_entry(shop.wallpapers[0]))
    ac.diversify(plan, _concept_obj(), taken, shop)
    assert plan["walls"]["main"]["id"] == "w2"


def test_diversify_recolours_same_paint_colour():
    taken = [_plan(main={"type": "paint", "color": "#f3efe7"})]
    plan = _plan(main={"type": "paint", "color": "#f4f0e9"})
    ac.diversify(plan, _concept_obj(), taken, _shop(paints=[{"id": "base", "name": "Baza", "price_uzs": 1}]))
    assert plan["walls"]["main"]["color"] == "#1f5e4f"
    assert plan["walls"]["main"]["material_id"] == "base"


def test_diversify_with_single_floor_keeps_it_and_notes():
    from app.services.ai_design_shop import floor_entry

    shop = _shop(floors=[_floor("f1")])
    taken = [_plan(floor_entry(shop.floors[0]), {"type": "paint", "color": "#ffffff"})]
    plan = _plan(floor_entry(shop.floors[0]), {"type": "paint", "color": "#1f5e4f"})
    notes = ac.diversify(plan, _concept_obj(), taken, shop)
    assert plan["floor"]["id"] == "f1"
    assert any("no other" in n for n in notes)


def test_diversify_first_plan_is_untouched():
    plan = _plan(main={"type": "paint", "color": "#f3efe7"})
    before = json.dumps(plan, sort_keys=True)
    assert ac.diversify(plan, _concept_obj(), [], None) == []
    assert json.dumps(plan, sort_keys=True) == before


def test_approx_price_4x3_room():
    plan = _plan(floor={"type": "shop_floor", "id": "f1", "price_uzs": 100_000, "unit": "m2"},
                 main={"type": "paint", "color": "#ffffff", "price_uzs": 200_000})
    assert ac.approx_price(plan, ROOM, {}) == 12 * 100_000 + 2 * 200_000


def test_approx_price_none_without_prices():
    assert ac.approx_price(_plan(), ROOM, {}) is None


def test_approx_price_counts_furniture():
    plan = _plan()
    plan["furniture"] = [{"id": "x", "name": "Divan"}]
    assert ac.approx_price(plan, ROOM, {"x": 3_000_000}) == 3_000_000


# --- prod test 2026-12-19: the 3D follows the concept and its picture -----------------------------------

def _geo_concept(pattern="geometric", wall="#d8cfc0"):
    return ac.Concept(kind="bold", name="Grafik Kontrast", idea="Geometrik oboy, qora-oq kontrast.",
                      palette=[wall, "#1c1c1c", "#f7f7f5"], wall={"kind": "wallpaper", "color": wall, "pattern": pattern},
                      floor={"category": "laminat", "color": "#4a2f1d"}, image_prompt="p")


def test_a_geometric_wallpaper_concept_gets_the_shop_s_geometric_wallpaper_not_stripes():
    from app.services.ai_design_shop import wallpaper_entry

    shop = _shop(wallpapers=[_wallpaper("s1", "#d0d0d0", "stripes"), _wallpaper("g1", "#202020", "geometric"),
                             _wallpaper("g2", "#d8d0c2", "geometric"), _wallpaper("x", "#d8cfc0", None)])
    plan = _plan(main=wallpaper_entry(shop.wallpapers[0]))
    notes = ac.fit_concept_walls(plan, _geo_concept(), [], shop)
    assert plan["walls"]["main"]["id"] == "g2"
    assert notes
    # A painted wall for a wallpaper concept becomes that wallpaper too.
    plan = _plan(main={"type": "paint", "color": "#ffffff"})
    ac.fit_concept_walls(plan, _geo_concept(), [], shop)
    assert plan["walls"]["main"]["id"] == "g2"


def test_only_a_described_and_labelled_wallpaper_is_taken_and_one_shown_is_not_repeated():
    from app.services.ai_design_shop import wallpaper_entry

    undescribed = {**_wallpaper("g0", "#d8cfc0", "geometric"), "colors": []}
    shop = _shop(wallpapers=[undescribed, _wallpaper("g1", "#d8cfc0", "geometric"), _wallpaper("g2", "#c0c0c0", "geometric")])
    taken = [_plan(main=wallpaper_entry(shop.wallpapers[1]))]
    plan = _plan(main={"type": "paint", "color": "#ffffff"})
    ac.fit_concept_walls(plan, _geo_concept(), taken, shop)
    assert plan["walls"]["main"]["id"] == "g2"


def test_a_wallpaper_already_of_the_pattern_is_kept_and_no_pattern_in_the_shop_changes_nothing():
    from app.services.ai_design_shop import wallpaper_entry

    shop = _shop(wallpapers=[_wallpaper("g1", "#202020", "geometric"), _wallpaper("g2", "#d8d0c2", "geometric")])
    plan = _plan(main=wallpaper_entry(shop.wallpapers[0]))
    assert ac.fit_concept_walls(plan, _geo_concept(), [], shop) == []
    assert plan["walls"]["main"]["id"] == "g1"
    plan = _plan(main={"type": "paint", "color": "#ffffff"})
    ac.fit_concept_walls(plan, _geo_concept("floral"), [], shop)
    assert plan["walls"]["main"]["type"] == "paint"


def _piece(fid, name, category, colors, room_type=None):
    return {"id": fid, "name_uz": name, "category": category, "colors": colors, "room_type": room_type}


def test_diversify_does_not_repeat_a_piece_another_variant_shows():
    furniture = [_piece("chicago", "Stellaj Chicago", "shkaf", ["#8f8f8d"]), _piece("aurora", "Stellaj Aurora", "shkaf", ["#7a5233"]),
                 _piece("moon", "Jurnal stoli JS-moon", "stol", ["#f7f7f5"]), _piece("grid", "Jurnal stoli JS-grid", "stol", ["#efece6"]),
                 _piece("sofa", "Divan Loft", "divan", ["#8f8f8d"])]
    taken = [{**_plan(main={"type": "paint", "color": "#ffffff"}),
              "furniture": [{"id": "chicago", "name": "Stellaj Chicago", "role": "shelf"}, {"id": "moon", "name": "Jurnal stoli JS-moon", "role": "coffee_table"}]}]
    plan = {**_plan(main={"type": "paint", "color": "#1f5e4f"}),
            "furniture": [{"id": "chicago", "name": "Stellaj Chicago", "role": "shelf"},
                          {"id": "moon", "name": "Jurnal stoli JS-moon", "role": "coffee_table"},
                          {"id": "sofa", "name": "Divan Loft", "role": "sofa"}]}
    ac.diversify(plan, _concept_obj(), taken, _shop(), furniture)
    assert [f["id"] for f in plan["furniture"]] == ["aurora", "grid", "sofa"]
    assert "Chicago" not in plan["summary"]


def test_concept_wants_hold_the_plan_to_the_concept_not_to_its_name():
    wall, floor = ac.concept_wants(_geo_concept())
    assert wall.colors == ["#d8cfc0"] and wall.patterns == ["geometric"]
    assert floor.colors == ["#4a2f1d"]


def test_a_style_card_s_palette_and_description_reach_the_concept_call():
    brief = ac.style_brief({"id": "skandinav", "note": "Och yog'och, oq devorlar va yumshoq tekstil."})
    assert "Skandinav" in brief and "Och yog'och, oq devorlar" in brief
    assert "#" in brief  # the style's own wall and floor colours
    assert ac.style_brief({"id": "nope"}) == "" and ac.style_brief(None) == ""


async def test_the_style_goes_into_the_prompt(monkeypatch):
    fake = _llm(monkeypatch, [_concept(k, w) for k, w in zip(ac.KINDS, ("#f3efe7", "#1f5e4f", "#b8644a"))])
    await ac.generate_concepts("Skandinav", ROOM, None, [], style={"id": "skandinav", "note": "Yumshoq tekstil."})
    message = fake.await_args.kwargs["messages"][0]["content"]
    assert "Uslub kartasi" in message and "Yumshoq tekstil." in message
