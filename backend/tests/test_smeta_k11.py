"""Phone QA 2026-12 K11: three estimate errors in the living room and bedroom.

1. A parquet floor chosen only by its pattern was priced at the median *parquet board*:
   the shops' parquet is mostly premium (HARO, Avazzo), so «o'rtacha narx» came out at
   1 068 000 so'm/m², 50–95% of the whole estimate. The studio's «Parket» lays the same
   boards as «Laminat» (lib/parquetBoards BOARD_FLOORS), so the stand-in is now the median
   of every board floor the shops sell, laminate and parquet together, and names no product.
2. The plaster could not be chosen and had no line of its own until a wall finish was picked.
   The Suvoq stage now sets a layer (designState.plaster.thicknessMm) and may pick the shop
   product (surfaces["smeta:suvoq"]); either puts the plaster line in the estimate.
3. A room with no electrical point placed was billed 8 guessed points of cable. Cable is now
   only for points that are placed (or a measured run).
"""
from __future__ import annotations

import json
import math
import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.services import estimate_catalog as ec
from app.services.smeta import compute_estimate

# Material arithmetic: counts lines by category, without the finisher's work lines (tests/conftest.py).
pytestmark = pytest.mark.usefixtures("no_finish_work")

STORE = SimpleNamespace(name="Qurilish Bozori", id=uuid.uuid4())


def product(category, price, unit="m2", name=None, smeta_key=None, pack_qty=None, pack_unit=None):
    return SimpleNamespace(
        id=uuid.uuid4(), name_uz=name or f"{category} {price}", category=category, unit=unit,
        price_uzs=price, pack_qty=pack_qty, pack_unit=pack_unit, smeta_key=smeta_key, is_active=True,
        store=STORE, roll_width_cm=None, roll_length_m=None,
    )


def room(design=None, surfaces=None, state=None):
    walls = [{"id": w, "length": length, "elements": []} for w, length in zip("ABCD", (5, 4, 5, 4))]
    return SimpleNamespace(
        net_wall_area=40.0, floor_area=20.0, perimeter=18.0, openings_count=0, ceiling_h=2.7,
        geometry={"walls": walls}, surfaces=surfaces or {},
        state={"designState": design or {}, **(state or {})}, furniture_layout=[],
    )


def lines(r, materials=None, catalog=None, **kw):
    return compute_estimate(r, materials or {}, {}, catalog=catalog or {}, **kw).lines


# ── 1. the parquet stand-in ──────────────────────────────────────────────────

def test_the_board_floor_median_pools_laminate_and_parquet():
    cheap_lam = [product("laminat", p) for p in (90_000, 150_000, 250_000, 300_000)]
    dear_par = [product("parket", p) for p in (600_000, 1_068_000, 1_400_000)]
    picked = ec.pick_median_finishes([*cheap_lam, *dear_par])
    assert picked["finish:parket"].price_uzs == 1_068_000  # parquet alone: premium
    assert picked[ec.BOARD_FLOOR_KEY].price_uzs == 300_000  # every board floor: the real middle


def test_a_parquet_pattern_without_a_product_is_priced_from_the_board_floor_median():
    board = product("laminat", 312_000, name="Ламинат Kaisher Peaks Cheget")
    catalog = {ec.BOARD_FLOOR_KEY: board, "finish:parket": product("parket", 1_068_000, name="HARO 00826")}
    r = room({"floorType": "parquet", "floorConfigured": True, "floorPattern": {"id": "chevron"}})
    [floor] = [ln for ln in lines(r, catalog=catalog) if ln.category == "laminat"]
    assert floor.unit_price_uzs == 312_000
    assert floor.label == "Parket (o'rtacha narx)"  # no one product is what the user chose
    assert floor.material_id is None and floor.store_name is None
    assert floor.is_approximate and "tanlanmagan" in floor.warning


def test_a_laminate_floor_keeps_the_laminate_median():
    catalog = {ec.BOARD_FLOOR_KEY: product("parket", 500_000), "finish:laminat": product("laminat", 120_000, name="Kronospan")}
    [floor] = [ln for ln in lines(room({"floorType": "laminate", "floorConfigured": True}), catalog=catalog)
               if ln.category == "laminat"]
    assert floor.unit_price_uzs == 120_000 and "Kronospan" in floor.label


def test_the_demo_catalog_no_longer_prices_average_parquet_at_haro():
    """The shops' own rows (seed_data/demo_stores, what prod carries): before 1 068 000, now 312 000."""
    data = json.loads((Path(ec.__file__).parents[1] / "seed_data/demo_stores/catalog.json").read_text())
    rows = [product(i["category"], i["price_uzs"], i.get("unit", "m2"), i.get("name_uz"))
            for s in data["stores"] for i in s["items"]
            if i.get("kind") == "material" and i.get("category") in ("laminat", "parket")]
    picked = ec.pick_median_finishes(rows)
    assert picked["finish:parket"].price_uzs == 1_068_000
    assert picked[ec.BOARD_FLOOR_KEY].price_uzs == 312_000


# ── 2. the plaster ───────────────────────────────────────────────────────────

def _plaster(ls):
    return [ln for ln in ls if ln.category == "suvoq"]


def test_no_plaster_line_for_a_bare_room_nobody_plastered():
    assert _plaster(lines(room())) == []


@pytest.mark.parametrize(("mm", "bags"), [(10, math.ceil(40 * 8.5 / 30)), (20, math.ceil(40 * 17.0 / 30))])
def test_a_plaster_layer_chosen_in_the_suvoq_stage_is_a_line_of_its_own(mm, bags):
    ls = lines(room({"plaster": {"thicknessMm": mm}}))
    [line] = _plaster(ls)
    assert line.qty == bags and line.label == "Suvoq (gips) 30 kg qop"
    # The plaster alone: primer and putty come with a finish, not with the plaster.
    assert not [ln for ln in ls if ln.category in ("grunt", "shpatlyovka")]


def test_the_layer_also_sets_the_plaster_under_a_finish():
    r = room({"plaster": {"thicknessMm": 15}, "wallCoverings": {"ALL": {"kind": "paint", "color": "#ffffff"}}})
    [line] = _plaster(lines(r))
    assert line.qty == math.ceil(40 * 8.5 * 1.5 / 30)


def test_a_plaster_product_picked_from_the_shop_prices_the_line_exactly():
    mine = product("gips", 72_000, "qop", "Knauf Rotband", smeta_key="suvoq", pack_qty=30, pack_unit="kg")
    cheapest = product("gips", 50_000, "qop", "Arzon gips", smeta_key="suvoq", pack_qty=30, pack_unit="kg")
    r = room(surfaces={"smeta:suvoq": str(mine.id)})
    [line] = _plaster(lines(r, materials={str(mine.id): mine}, catalog={"suvoq": cheapest}))
    assert line.unit_price_uzs == 72_000 and "Knauf Rotband" in line.label
    assert line.material_id == str(mine.id)


def test_walls_already_plastered_buy_no_plaster():
    r = room({"plaster": {"thicknessMm": 15}})
    assert _plaster(lines(r, current_state="suvoq")) == []


@pytest.mark.parametrize("bad", [None, {}, {"thicknessMm": "x"}, {"thicknessMm": 0}, {"thicknessMm": -5}, "15"])
def test_an_unreadable_layer_is_no_choice(bad):
    assert _plaster(lines(room({"plaster": bad}))) == []


# ── 3. the cable ─────────────────────────────────────────────────────────────

def _cable(ls):
    return [ln for ln in ls if ln.category == "elektr" and ln.label.startswith("Elektr kabel")]


def test_no_cable_for_points_nobody_placed():
    est = compute_estimate(room(), {}, {}, catalog={})
    assert _cable(est.lines) == []
    assert est.has_electrical is False and est.electrical_confirmed is False


def test_cable_for_the_points_placed():
    r = room(state={"electricals": [{"id": "e1"}, {"id": "e2"}], "lights": [{"id": "l1"}]})
    [line] = _cable(lines(r))
    assert line.qty == math.ceil(3 * 8.0 * 1.15) and not line.is_approximate


def test_a_measured_run_still_wins():
    [line] = _cable(lines(room(), wiring_meters=42.3))
    assert line.qty == 43
