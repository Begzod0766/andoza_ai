"""A shop's own building materials (seller catalogue step 7, 2026-12-14): plaster, putty, primer, tile
adhesive, grout, waterproofing mastic and tape, glass backsplash (skinali), screed mix and silicone.

What these pin: each is its own category named as the estimate key it prices, photo optional; a mix is
sold by the pack (bag, bucket, can, roll) with its size, an optional consumption per m² replacing the
engine's norm; a litre primer must say its consumption (no density is assumed); skinali is priced per m²
and silicone per tube. In the estimate a pick prices its line in place of the cheapest product, and the
line buys whole packs of it.
"""
from __future__ import annotations

import math
from types import SimpleNamespace

import pytest

from app.models.material import SELLER_MATERIAL_CATEGORIES
from app.services import norm_overrides as no
from app.services.seller_kinds import SELLER_KINDS
from app.services.smeta import PICKABLE_SMETA_KEYS, compute_estimate
from app.services.smeta_keys import smeta_key_problem
from tests.test_seller import _R, _store, _user
from tests.test_seller_ceiling import _created, _refused
from tests.test_seller_materials import _as, _patch, _row, client  # noqa: F401

KINDS = {
    # kind: (unit, pack unit)
    "suvoq": ("qop", "kg"), "shpatlyovka": ("qop", "kg"), "grunt": ("dona", "kg"),
    "plitka_yelimi": ("qop", "kg"), "zatirka": ("dona", "kg"), "gidro_mastika": ("dona", "kg"),
    "gidro_lenta": ("rulon", "m"), "skinali": ("m2", None), "styajka": ("dona", "kg"), "silikon": ("dona", None),
}

PLASTER = {"category": "suvoq", "name": "Knauf Rotband 30 kg", "price_uzs": "95000", "pack_qty": "30",
           "pack_unit": "kg", "consumption_m2": "8.5", "brand": "Knauf"}
PRIMER_L = {"category": "grunt", "name": "Ceresit CT17 10 l", "price_uzs": "210000", "pack_qty": "10",
            "pack_unit": "litr", "consumption_m2": "0.1"}
GROUT = {"category": "zatirka", "name": "Ceresit CE40 2 kg", "price_uzs": "65000", "pack_qty": "2",
         "pack_unit": "kg", "color_hex": "#d9d6cf"}
TAPE = {"category": "gidro_lenta", "name": "Ceresit CL152 10 m", "price_uzs": "180000", "pack_qty": "10",
        "pack_unit": "m"}
SKINALI = {"category": "skinali", "name": "Skinali 6 mm", "price_uzs": "450000", "color_hex": "#1f1f1f"}
SILICONE = {"category": "silikon", "name": "Tytan sanitar 280 ml", "price_uzs": "38000", "color_hex": "#ffffff"}
SCREED = {"category": "styajka", "name": "Pesko-beton M300 40 kg", "price_uzs": "52000", "pack_qty": "40",
          "pack_unit": "kg"}


class TestKinds:
    def test_each_is_its_own_category_and_key_photo_optional(self):
        for name, (unit, _) in KINDS.items():
            kind = SELLER_KINDS[name]
            assert name in SELLER_MATERIAL_CATEGORIES
            assert (kind.category, kind.unit, kind.smeta_key, kind.photo_required) == (name, unit, name, False)

    def test_every_key_is_priced_by_the_engine_and_pickable(self):
        for name, (unit, pack_unit) in KINDS.items():
            assert smeta_key_problem(name, unit, 10 if pack_unit else None, pack_unit) is None, name
        assert set(KINDS) <= PICKABLE_SMETA_KEYS

    def test_primer_may_come_in_litres_no_other_mix_may(self):
        assert smeta_key_problem("grunt", "dona", 10, "litr") is None
        assert smeta_key_problem("suvoq", "qop", 10, "litr") is not None


class TestCreate:
    def test_plaster_bag_with_its_consumption(self, client):
        m, body = _created(client, PLASTER)
        assert (m.category, m.unit, m.smeta_key, m.status, m.is_active) == ("suvoq", "qop", "suvoq", "pending", False)
        assert (float(m.pack_qty), m.pack_unit, float(m.consumption_m2), m.brand) == (30.0, "kg", 8.5, "Knauf")
        assert (body["pack_qty"], body["pack_unit"], body["consumption_m2"]) == (30.0, "kg", 8.5)

    def test_consumption_is_optional_for_a_kg_mix(self, client):
        for kind in ("suvoq", "shpatlyovka", "grunt", "plitka_yelimi", "zatirka", "gidro_mastika"):
            m, _ = _created(client, {**PLASTER, "category": kind, "pack_qty": "20", "consumption_m2": None})
            assert (m.category, m.consumption_m2, m.smeta_key) == (kind, None, kind)

    def test_litre_primer_with_its_consumption(self, client):
        m, _ = _created(client, PRIMER_L)
        assert (m.unit, float(m.pack_qty), m.pack_unit, float(m.consumption_m2)) == ("dona", 10.0, "litr", 0.1)

    def test_grout_skinali_and_silicone_keep_a_colour(self, client):
        for form in (GROUT, SKINALI, SILICONE):
            m, _ = _created(client, form)
            assert m.color_hex == form["color_hex"].upper()

    def test_skinali_is_priced_per_square_metre_and_silicone_per_tube(self, client):
        m, _ = _created(client, SKINALI)
        assert (m.unit, m.pack_qty, m.pack_unit) == ("m2", None, None)
        m, _ = _created(client, SILICONE)
        assert (m.unit, m.pack_qty, m.pack_unit) == ("dona", None, None)

    def test_tape_roll_and_screed_bag(self, client):
        m, _ = _created(client, TAPE)
        assert (m.unit, float(m.pack_qty), m.pack_unit) == ("rulon", 10.0, "m")
        m, _ = _created(client, SCREED)
        assert (m.unit, float(m.pack_qty), m.pack_unit) == ("dona", 40.0, "kg")


class TestRefuse:
    def test_a_mix_refuses(self, client):
        _refused(client, PLASTER, [
            {"pack_qty": None}, {"pack_unit": None}, {"pack_qty": "0.2"}, {"pack_qty": "80"}, {"pack_unit": "litr"},
            {"pack_unit": "m"}, {"consumption_m2": "1"}, {"consumption_m2": "40"}, {"color_hex": "#ffffff"},
            {"width_mm": "600", "height_mm": "600"}, {"smeta_key": "grunt"}, {"finish": "matte"},
        ])

    def test_a_litre_primer_must_say_its_consumption(self, client):
        _refused(client, PRIMER_L, [{"consumption_m2": None}, {"consumption_m2": "2"}, {"pack_qty": "50"}])

    def test_grout_refuses(self, client):
        _refused(client, GROUT, [{"color_hex": "kulrang"}, {"consumption_m2": "3"}, {"pack_qty": None}])

    def test_tape_skinali_silicone_screed_refuse(self, client):
        _refused(client, TAPE, [{"pack_unit": "kg"}, {"pack_qty": "0.5"}, {"pack_qty": "200"}, {"consumption_m2": "1"}])
        _refused(client, SKINALI, [{"pack_qty": "2", "pack_unit": "m2"}, {"consumption_m2": "1"}, {"color_hex": "qora"}])
        _refused(client, SILICONE, [{"pack_qty": "1", "pack_unit": "kg"}])
        _refused(client, SCREED, [{"pack_qty": None}, {"pack_qty": "2"}, {"consumption_m2": "20"}])


def _mix_row(store, **kw):
    fields = dict(category="suvoq", unit="qop", finish=None, tile_w_mm=None, tile_h_mm=None, surface=None,
                  smeta_key="suvoq", pack_qty=30, pack_unit="kg", consumption_m2=8.5, color_hex=None, brand=None)
    return _row(store, **{**fields, **kw})


class TestEdit:
    def test_a_pack_change_goes_back_to_review(self, client):
        u = _user()
        store = _store(u)
        m = _mix_row(store)
        _as(u, [_R(store), _R(m), _R(0)])
        res = _patch(client, m.id, {"pack_qty": "25"})
        assert res.status_code == 200, res.text
        assert (float(m.pack_qty), m.status, m.is_active) == (25.0, "pending", False)

    def test_a_brand_only_edit_stays_approved(self, client):
        u = _user()
        store = _store(u)
        m = _mix_row(store)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"brand": "Knauf"}).status_code == 200
        assert (m.brand, m.status) == ("Knauf", "approved")

    def test_consumption_may_be_cleared(self, client):
        u = _user()
        store = _store(u)
        m = _mix_row(store)
        _as(u, [_R(store), _R(m), _R(0)])
        assert _patch(client, m.id, {"consumption_m2": ""}).status_code == 200
        assert (m.consumption_m2, m.status) == (None, "pending")

    def test_plaster_cannot_become_tape(self, client):
        u = _user()
        store = _store(u)
        m = _mix_row(store)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"category": "gidro_lenta", "pack_unit": "m", "pack_qty": "10"}).status_code == 422


# --- the estimate --------------------------------------------------------------------------------

@pytest.fixture(autouse=True)
def _no_overrides():
    no.set_overrides({})
    yield
    no.set_overrides({})


PAINT = {"kind": "paint", "color": "#ffffff"}
WALLS_MM = [{"id": w, "length": ln, "elements": []} for w, ln in zip("ABCD", (4000, 3000, 4000, 3000))]


def _room(design: dict, surfaces: dict | None = None, room_type="yotoqxona") -> SimpleNamespace:
    return SimpleNamespace(
        id="r1", name="Xona", room_type=room_type, ceiling_h=2.7, floor_area=12.0, net_wall_area=35.0,
        perimeter=14.0, openings_count=0, surfaces=surfaces or {},
        geometry={"walls": [{**w, "length": w["length"] / 1000} for w in WALLS_MM]},
        state={"furniture": [], "plumbing": [], "designState": design, "geometry": {"walls": WALLS_MM}},
        furniture_layout=[],
    )


def _product(mid, key, price, unit, name=None, **kw):
    base = dict(id=mid, name_uz=name or f"Mahsulot {mid}", category=key, unit=unit, price_uzs=price, smeta_key=key,
                pack_qty=None, pack_unit=None, consumption_m2=None, store_id="s1", image_url=None, is_active=True,
                status="approved", store=SimpleNamespace(name="Qurilish do'koni"))
    return SimpleNamespace(**{**base, **kw})


def _lines(room, materials_map=None, catalog=None, state="xom"):
    return compute_estimate(room, materials_map or {}, {}, current_state=state, ceiling_state="tayyor",
                            catalog=catalog or {}).lines


def _one(lines, prefix):
    [line] = [ln for ln in lines if ln.label.startswith(prefix)]
    return line


PAINTED = {"wallCoverings": {"ALL": PAINT}}


class TestWallPrepEstimate:
    def test_plaster_uses_the_products_consumption_and_bag(self):
        p = _product("p", "suvoq", 95000, "qop", name="Rotband", pack_qty=30, pack_unit="kg", consumption_m2=8.5)
        line = _one(_lines(_room(PAINTED), catalog={"suvoq": p}), "Suvoq")
        # 35 m² × 8.5 kg/m² = 297.5 kg → 10 bags of 30 kg
        assert (line.qty, line.unit_price_uzs, line.is_approximate) == (10, 95000, False)
        assert "8.5 kg/m²" in line.formula

    def test_plaster_consumption_scales_with_the_chosen_layer(self):
        p = _product("p", "suvoq", 95000, "qop", pack_qty=30, pack_unit="kg", consumption_m2=8.5)
        line = _one(_lines(_room({**PAINTED, "plaster": {"thicknessMm": 20}}), catalog={"suvoq": p}), "Suvoq")
        assert line.qty == math.ceil(35 * 17 / 30)

    def test_a_picked_putty_and_primer_price_over_the_cheapest(self):
        cheap_putty = _product("c1", "shpatlyovka", 40000, "qop", pack_qty=25, pack_unit="kg")
        cheap_primer = _product("c2", "grunt", 50000, "dona", pack_qty=10, pack_unit="kg")
        putty = _product("p1", "shpatlyovka", 70000, "qop", name="Vetonit LR+", pack_qty=20, pack_unit="kg",
                         consumption_m2=1.2)
        primer = _product("p2", "grunt", 210000, "dona", name="CT17", pack_qty=10, pack_unit="litr",
                          consumption_m2=0.1)
        room = _room(PAINTED, {"smeta:shpatlyovka": "p1", "smeta:grunt": "p2"})
        lines = _lines(room, {"p1": putty, "p2": primer}, {"shpatlyovka": cheap_putty, "grunt": cheap_primer})
        put = _one(lines, "Shpatlyovka")
        assert (put.qty, put.unit_price_uzs, put.material_id) == (math.ceil(35 * 1.2 / 20), 70000, "p1")
        pr = _one(lines, "Grunt")
        # 35 m² × 0.1 litr/m² = 3.5 litr → one 10 litr can
        assert (pr.qty, pr.unit_price_uzs, pr.material_id, pr.unit) == (1, 210000, "p2", "dona")
        assert "litr/m²" in pr.formula and "10 litr" in pr.label

    def test_a_litre_primer_without_consumption_keeps_the_norm(self):
        primer = _product("p2", "grunt", 210000, "dona", pack_qty=10, pack_unit="litr")
        pr = _one(_lines(_room(PAINTED), catalog={"grunt": primer}), "Grunt")
        assert pr.unit_price_uzs != 210000 and pr.material_id is None


TILE_FLOOR = {"floorConfigured": True, "floorType": "tile"}


class TestTileEstimate:
    def test_picked_adhesive_and_grout_count_their_packs_by_their_consumption(self):
        glue = _product("g", "plitka_yelimi", 85000, "qop", name="CM11", pack_qty=25, pack_unit="kg", consumption_m2=5)
        grout = _product("z", "zatirka", 65000, "dona", name="CE40", pack_qty=2, pack_unit="kg", consumption_m2=0.4)
        room = _room(TILE_FLOOR, {"smeta:plitka_yelimi": "g", "smeta:zatirka": "z"})
        lines = _lines(room, {"g": glue, "z": grout}, state="tayyor")
        g, z = _one(lines, "Plitka yelimi"), _one(lines, "Zatirka")
        area = float(g.formula.split(" m²")[0])
        assert (g.qty, g.unit_price_uzs, g.material_id) == (max(1, math.ceil(area * 5 / 25 - 1e-9)), 85000, "g")
        assert (z.qty, z.unit_price_uzs, z.material_id) == (max(1, math.ceil(area * 0.4 / 2 - 1e-9)), 65000, "z")
        assert "5 kg/m²" in g.formula and "0.4 kg/m²" in z.formula


class TestWaterproofingEstimate:
    def test_picked_mastic_and_tape(self):
        mastic = _product("m", "gidro_mastika", 320000, "dona", name="CL51", pack_qty=15, pack_unit="kg",
                          consumption_m2=1.5)
        tape = _product("t", "gidro_lenta", 180000, "rulon", name="CL152", pack_qty=10, pack_unit="m")
        room = _room(TILE_FLOOR, {"smeta:gidro_mastika": "m", "smeta:gidro_lenta": "t"}, room_type="hammom")
        lines = _lines(room, {"m": mastic, "t": tape}, state="tayyor")
        m, t = _one(lines, "Gidroizolyatsiya mastikasi"), _one(lines, "Gidroizolyatsiya lentasi")
        assert (m.unit_price_uzs, m.material_id, t.unit_price_uzs, t.unit, t.material_id) == (
            320000, "m", 180000, "rulon", "t")
        assert "1.5 kg/m²" in m.formula
        area = float(m.formula.split("= ")[1].split(" m²")[0])
        assert m.qty == max(1, math.ceil(area * 1.5 / 15 - 1e-9))


class TestOtherEstimate:
    def test_picked_skinali_prices_the_glass(self):
        splash = {"id": "f1", "wallId": "A", "material": "skinali", "startMm": 200, "lengthMm": 1200,
                  "bottomMm": 850, "topMm": 1450, "color": "#F2EFE9"}
        cheap = _product("c", "skinali", 300000, "m2")
        glass = _product("s", "skinali", 450000, "m2", name="Skinali 6 mm")
        room = _room({**PAINTED, "backsplashes": [splash]}, {"smeta:skinali": "s"}, room_type="oshxona")
        line = _one(_lines(room, {"s": glass}, {"skinali": cheap}, state="tayyor"), "Skinali")
        assert (line.unit_price_uzs, line.material_id) == (450000, "s")

    def test_picked_screed_mix_and_silicone(self):
        cheap = _product("c", "styajka", 40000, "dona", pack_qty=40, pack_unit="kg")
        mix = _product("x", "styajka", 52000, "dona", name="M300", pack_qty=25, pack_unit="kg")
        line = _one(_lines(_room({"screed": {"thicknessMm": 50}}, {"smeta:styajka": "x"}), {"x": mix},
                           {"styajka": cheap}), "Styajka aralashmasi")
        assert (line.unit_price_uzs, line.material_id) == (52000, "x")
        assert "(25 kg)" in line.formula


def test_shower_slope_buys_the_shops_bag_size():
    from app.services.smeta import _shower_slope_lines

    norms = {"floor_slope": {"mix_kg_m2": 30, "bag_kg": 40, "bag_uzs": 45000, "work_m2_uzs": 60000}}
    bag = _product("x", "styajka", 30000, "dona", pack_qty=20, pack_unit="kg")
    mix = _shower_slope_lines([(1.0, 1.0)], {"styajka": bag}, norms)[0]
    # 1 m² × 30 kg = 30 kg → two 20 kg bags (the norm's 40 kg bag would be one)
    assert (mix.qty, mix.unit_price_uzs) == (2, 30000)

