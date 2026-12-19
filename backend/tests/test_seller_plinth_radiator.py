"""A shop's own skirting boards (plintus) and radiators (seller catalogue step 6, 2026-12-14).

What these pin: each is its own category sold by the piece, photo optional; a plinth has its body
material, its height × thickness (the Studio's skirting ranges) and a piece's length, and prices the
skirting line («plintus»); a radiator has its body material and either its sections (aluminium,
bimetal) or its size (a steel panel), and prices the room's radiators («radiator», a new estimate key)
only when the user picks it; an approved row whose size or material changes goes back to review.
"""
from __future__ import annotations

from types import SimpleNamespace

from app.models.material import SELLER_MATERIAL_CATEGORIES
from app.services import norm_overrides as no
from app.services.seller_kinds import SELLER_KINDS
from app.services.smeta import PICKABLE_SMETA_KEYS, compute_estimate
from app.services.smeta_keys import smeta_key_problem
from tests.test_seller import _R, _store, _user
from tests.test_seller_ceiling import _created, _refused
from tests.test_seller_materials import _as, _patch, _row, client  # noqa: F401

PLINTH = {"category": "plintus", "name": "Ideal Deconika 85", "price_uzs": "38000", "body_material": "pvc",
          "height_mm": "85", "width_mm": "22", "pack_qty": "2.5", "pack_unit": "m", "color_hex": "#f5f0e6"}
BIMETAL = {"category": "radiator", "name": "Rifar Base 500", "price_uzs": "1150000", "body_material": "bimetal",
           "sections": "10", "heat_w": "2040", "brand": "Rifar"}
PANEL = {"category": "radiator", "name": "Kermi FKO 22", "price_uzs": "1900000", "body_material": "steel",
         "width_mm": "800", "height_mm": "500", "color_hex": "#ffffff"}


class TestKinds:
    def test_each_is_its_own_category_by_the_piece_photo_optional(self):
        for name, key in (("plintus", "plintus"), ("radiator", "radiator")):
            kind = SELLER_KINDS[name]
            assert name in SELLER_MATERIAL_CATEGORIES
            assert (kind.category, kind.unit, kind.photo_required, kind.smeta_key) == (name, "dona", False, key)

    def test_both_keys_are_priced_by_the_engine_and_pickable(self):
        assert smeta_key_problem("plintus", "dona", 2.5, "m") is None
        assert smeta_key_problem("radiator", "dona", None, None) is None
        assert {"plintus", "radiator"} <= PICKABLE_SMETA_KEYS


class TestPlinth:
    def test_plinth_carries_material_size_length_and_colour(self, client):
        m, body = _created(client, PLINTH)
        assert (m.category, m.unit, m.price_uzs, m.status, m.is_active) == ("plintus", "dona", 38000, "pending", False)
        assert (m.smeta_key, m.body_material, m.height_mm, m.width_mm) == ("plintus", "pvc", 85, 22)
        assert (float(m.pack_qty), m.pack_unit, m.color_hex) == (2.5, "m", "#F5F0E6")
        assert (body["body_material"], body["height_mm"], body["width_mm"]) == ("pvc", 85, 22)

    def test_every_plinth_material(self, client):
        for mat in ("mdf", "pvc", "wood", "aluminum", "polyurethane"):
            m, _ = _created(client, {**PLINTH, "body_material": mat})
            assert m.body_material == mat

    def test_plinth_by_the_metre(self, client):
        m, _ = _created(client, {**PLINTH, "pack_qty": "1"})
        assert float(m.pack_qty) == 1.0

    def test_plinth_refuses(self, client):
        _refused(client, PLINTH, [
            {"body_material": None}, {"body_material": "steel"}, {"height_mm": None}, {"width_mm": None},
            {"height_mm": "20"}, {"height_mm": "250"}, {"width_mm": "5"}, {"width_mm": "45"},
            {"pack_qty": None}, {"pack_qty": "0.2"}, {"pack_qty": "5"}, {"pack_unit": "m2"},
            {"sections": "10"}, {"heat_w": "500"}, {"smeta_key": "galtel"}, {"color_hex": "oq"},
        ])


class TestRadiator:
    def test_sectional_radiator_has_its_sections(self, client):
        m, body = _created(client, BIMETAL)
        assert (m.category, m.unit, m.smeta_key, m.body_material) == ("radiator", "dona", "radiator", "bimetal")
        assert (m.sections, m.heat_w, m.width_mm, m.height_mm, m.brand) == (10, 2040, None, None, "Rifar")
        assert (body["sections"], body["heat_w"]) == (10, 2040)

    def test_aluminium_sold_per_section(self, client):
        m, _ = _created(client, {**BIMETAL, "body_material": "aluminum", "sections": "1", "heat_w": None})
        assert (m.body_material, m.sections, m.heat_w) == ("aluminum", 1, None)

    def test_steel_panel_has_its_size(self, client):
        m, _ = _created(client, PANEL)
        assert (m.body_material, m.width_mm, m.height_mm, m.sections, m.color_hex) == (
            "steel", 800, 500, None, "#FFFFFF")

    def test_radiator_refuses(self, client):
        _refused(client, BIMETAL, [
            {"body_material": None}, {"body_material": "pvc"}, {"sections": None}, {"sections": "0"},
            {"sections": "41"}, {"width_mm": "800", "height_mm": "500"}, {"heat_w": "20"}, {"heat_w": "20000"},
            {"pack_qty": "2", "pack_unit": "m"}, {"smeta_key": "plintus"},
        ])
        _refused(client, PANEL, [
            {"width_mm": None}, {"height_mm": None}, {"width_mm": "200"}, {"height_mm": "1200"},
            {"sections": "10"},
        ])


def _plinth_row(store, **kw):
    return _row(store, category="plintus", unit="dona", finish=None, tile_w_mm=None, tile_h_mm=None,
                surface=None, smeta_key="plintus", body_material="pvc", height_mm=85, width_mm=22,
                pack_qty=2.5, pack_unit="m", color_hex=None, brand=None, **kw)


def _radiator_row(store, **kw):
    fields = dict(category="radiator", unit="dona", finish=None, tile_w_mm=None, tile_h_mm=None, surface=None,
                  smeta_key="radiator", body_material="bimetal", sections=10, heat_w=None, color_hex=None, brand=None)
    return _row(store, **{**fields, **kw})


class TestEdit:
    def test_plinth_size_change_goes_back_to_review(self, client):
        u = _user()
        store = _store(u)
        m = _plinth_row(store)
        _as(u, [_R(store), _R(m), _R(0)])
        res = _patch(client, m.id, {"height_mm": "100"})
        assert res.status_code == 200, res.text
        assert (m.height_mm, m.status, m.is_active) == (100, "pending", False)

    def test_plinth_colour_only_edit_stays_approved(self, client):
        u = _user()
        store = _store(u)
        m = _plinth_row(store)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"color_hex": "#FFFFFF"}).status_code == 200
        assert (m.color_hex, m.status) == ("#FFFFFF", "approved")

    def test_radiator_sections_change_goes_back_to_review(self, client):
        u = _user()
        store = _store(u)
        m = _radiator_row(store)
        _as(u, [_R(store), _R(m), _R(0)])
        assert _patch(client, m.id, {"sections": "12"}).status_code == 200
        assert (m.sections, m.status) == (12, "pending")

    def test_radiator_heat_only_edit_stays_approved(self, client):
        u = _user()
        store = _store(u)
        m = _radiator_row(store)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"heat_w": "1900"}).status_code == 200
        assert (m.heat_w, m.status) == (1900, "approved")

    def test_a_bimetal_radiator_can_become_a_steel_panel(self, client):
        # The app sends the sections empty to clear them, with the panel's size.
        u = _user()
        store = _store(u)
        m = _radiator_row(store, width_mm=None, height_mm=None)
        _as(u, [_R(store), _R(m), _R(0)])
        res = _patch(client, m.id, {"body_material": "steel", "sections": "", "width_mm": "800", "height_mm": "500"})
        assert res.status_code == 200, res.text
        assert (m.body_material, m.sections, m.width_mm, m.height_mm, m.status) == ("steel", None, 800, 500, "pending")

    def test_a_steel_panel_can_become_sectional(self, client):
        u = _user()
        store = _store(u)
        m = _radiator_row(store, body_material="steel", sections=None, width_mm=800, height_mm=500)
        _as(u, [_R(store), _R(m), _R(0)])
        res = _patch(client, m.id, {"body_material": "aluminum", "sections": "8", "width_mm": "", "height_mm": ""})
        assert res.status_code == 200, res.text
        assert (m.body_material, m.sections, m.width_mm, m.height_mm) == ("aluminum", 8, None, None)

    def test_a_plinth_cannot_become_a_radiator(self, client):
        u = _user()
        store = _store(u)
        m = _plinth_row(store)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"category": "radiator", "sections": "10"}).status_code == 422


# --- the estimate --------------------------------------------------------------------------------

GEOMETRY = {"walls": [
    {"id": "A", "length": 4.0, "elements": []}, {"id": "B", "length": 3.0, "elements": []},
    {"id": "C", "length": 4.0, "elements": []},
    {"id": "D", "length": 3.0, "elements": [{"type": "eshik", "width": 0.8, "position": 0.5}]},
]}


def _room(surfaces: dict, design: dict | None = None) -> SimpleNamespace:
    return SimpleNamespace(
        id="r1", name="Yotoqxona", room_type="yotoqxona",
        ceiling_h=2.7, floor_area=12.0, net_wall_area=35.0, perimeter=14.0, openings_count=1,
        geometry=GEOMETRY, surfaces=surfaces,
        state={"furniture": [], "plumbing": [], "designState": design or {}},
    )


def _product(mid, key, price, name=None, **kw):
    base = dict(id=mid, name_uz=name or f"Mahsulot {mid}", category=key, unit="dona", price_uzs=price,
                smeta_key=key, pack_qty=None, pack_unit=None, store_id="s1", image_url=None, is_active=True,
                status="approved", sections=None, width_mm=None, height_mm=None)
    return SimpleNamespace(**{**base, **kw})


def _estimate(room, materials_map, catalog=None):
    no.set_overrides({})
    est = compute_estimate(room, materials_map, {}, current_state="xom", ceiling_state="tayyor", catalog=catalog)
    return est.lines


def _lines(lines, prefix):
    return [ln for ln in lines if ln.label.startswith(prefix)]


LAMINATE_FLOOR = {"floorConfigured": True, "floorType": "laminate"}
RADIATORS = {"radiators": [{"id": "r1", "wallId": "A", "positionMm": 2000, "sections": 8},
                           {"id": "r2", "wallId": "C", "positionMm": 2000, "sections": 6}]}


class TestPlinthEstimate:
    def test_a_picked_plinth_prices_the_skirting_over_the_cheapest(self):
        cheap = _product("c", "plintus", 25000, pack_qty=2.5, pack_unit="m")
        picked = _product("p", "plintus", 38000, name="Deconika 85", pack_qty=2.5, pack_unit="m")
        room = _room({"smeta:plintus": "p"}, LAMINATE_FLOOR)
        [line] = _lines(_estimate(room, {"p": picked}, catalog={"plintus": cheap}), "Plintus")
        # 14 m − 0.8 m door = 13.2 m → 6 pieces of 2.5 m
        assert (line.label, line.qty, line.unit_price_uzs, line.is_approximate) == (
            "Plintus: Deconika 85 (2.5 m)", 6, 38000, False)

    def test_no_pick_keeps_the_cheapest(self):
        cheap = _product("c", "plintus", 25000, name="Arzon", pack_qty=2.5, pack_unit="m")
        [line] = _lines(_estimate(_room({}, LAMINATE_FLOOR), {}, catalog={"plintus": cheap}), "Plintus")
        assert line.unit_price_uzs == 25000


class TestRadiatorEstimate:
    def test_no_pick_prices_the_norm_sections(self):
        lines = _estimate(_room({}, RADIATORS), {})
        [sec] = _lines(lines, "Radiator seksiyasi")
        assert (sec.qty, sec.is_approximate) == (14, True)
        assert not _lines(lines, "Radiator: ")

    def test_a_cheapest_radiator_is_no_stand_in(self):
        shop = _product("x", "radiator", 900000, sections=10, body_material="bimetal")
        lines = _estimate(_room({}, RADIATORS), {}, catalog={"radiator": shop})
        assert _lines(lines, "Radiator seksiyasi") and not _lines(lines, "Radiator: ")

    def test_a_picked_sectional_radiator_prices_each_section(self):
        bimetal = _product("b", "radiator", 1150000, name="Rifar Base 500", sections=10, body_material="bimetal")
        lines = _estimate(_room({"smeta:radiator": "b"}, RADIATORS), {"b": bimetal})
        assert not _lines(lines, "Radiator seksiyasi")
        [line] = _lines(lines, "Radiator: ")
        assert (line.label, line.qty, line.unit_price_uzs, line.is_approximate, line.material_id) == (
            "Radiator: Rifar Base 500", 14, 115000, False, "b")
        assert _lines(lines, "Radiator ulash") and _lines(lines, "Ish: radiator")

    def test_a_picked_panel_prices_each_radiator(self):
        panel = _product("k", "radiator", 1900000, name="Kermi FKO 22", width_mm=800, height_mm=500,
                         body_material="steel")
        lines = _estimate(_room({"smeta:radiator": "k"}, RADIATORS), {"k": panel})
        [line] = _lines(lines, "Radiator: ")
        assert (line.qty, line.unit, line.unit_price_uzs, line.is_approximate) == (2, "dona", 1900000, False)
        assert not _lines(lines, "Radiator seksiyasi")

    def test_a_pick_without_radiators_adds_nothing(self):
        bimetal = _product("b", "radiator", 1150000, sections=10)
        assert not _lines(_estimate(_room({"smeta:radiator": "b"}), {"b": bimetal}), "Radiator")
