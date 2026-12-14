"""A shop's own electrical products (seller catalogue step 4, 2026-12-14): sockets (rozetka),
switches (vyklyuchatel), cable (kabel), distribution panels (shchit) and the Studio's light
fixtures (chiroq).

What these pin: each is its own category; the seller picks the variant, which is the row's
estimate key (a double socket prices «Rozetka (ikkitalik)», a pendant prices the pendant lights);
a cable's key follows its cross-section (3×6 mm² is the cooker line's); a panel has its module
count; photos are optional; an approved row whose variant changes goes back to review; a picked
product prices its line in the estimate in place of the cheapest one.
"""
from __future__ import annotations

from types import SimpleNamespace

from app.models.material import SELLER_MATERIAL_CATEGORIES
from app.services import norm_overrides as no
from app.services.seller_kinds import SELLER_KINDS
from app.services.smeta import LIGHT_CATALOG_PRICES_UZS, PICKABLE_SMETA_KEYS, compute_estimate
from app.services.smeta_keys import smeta_key_problem
from tests.test_seller import _R, _store, _user
from tests.test_seller_ceiling import _created, _post, _refused
from tests.test_seller_materials import _as, _patch, _row, client  # noqa: F401

SOCKET = {"category": "rozetka", "name": "Schneider Atlas", "price_uzs": "38000", "smeta_key": "rozetka_2",
          "color_hex": "#ffffff", "brand": "Schneider"}
SWITCH = {"category": "vyklyuchatel", "name": "Legrand Valena", "price_uzs": "42000", "smeta_key": "vyklyuchatel"}
CABLE = {"category": "kabel", "name": "VVG-ng 3×2.5", "price_uzs": "9500", "cable_mm2": "2.5"}
PANEL = {"category": "shchit", "name": "ABB Mistral 12", "price_uzs": "410000", "panel_modules": "12"}
LIGHT = {"category": "chiroq", "name": "Osma chiroq Loft", "price_uzs": "320000", "smeta_key": "light:pendant",
         "color_hex": "#222222"}

KINDS = ("rozetka", "vyklyuchatel", "kabel", "shchit", "chiroq")


class TestKinds:
    def test_each_kind_is_its_own_category_photo_optional(self):
        for name in KINDS:
            kind = SELLER_KINDS[name]
            assert name in SELLER_MATERIAL_CATEGORIES
            assert (kind.category, kind.photo_required) == (name, False)
        assert len({SELLER_KINDS[k].family for k in KINDS}) == len(KINDS)

    def test_units(self):
        assert SELLER_KINDS["kabel"].unit == "m"
        for name in ("rozetka", "vyklyuchatel", "shchit", "chiroq"):
            assert SELLER_KINDS[name].unit == "dona"

    def test_every_variant_is_a_key_the_engine_prices(self):
        for name in KINDS:
            kind = SELLER_KINDS[name]
            for key in kind.variants or (kind.smeta_key,):
                assert smeta_key_problem(key, kind.unit, None, None) is None, key

    def test_light_variants_are_the_13_studio_types(self):
        assert set(SELLER_KINDS["chiroq"].variants) == {f"light:{t}" for t in LIGHT_CATALOG_PRICES_UZS}


class TestSocketAndSwitch:
    def test_socket_carries_the_variant_the_seller_chose(self, client):
        m, body = _created(client, SOCKET)
        assert (m.category, m.unit, m.price_uzs, m.status, m.is_active) == ("rozetka", "dona", 38000, "pending", False)
        assert (m.smeta_key, m.color_hex, m.brand) == ("rozetka_2", "#FFFFFF", "Schneider")
        assert m.texture_key is None
        assert body["smeta_key"] == "rozetka_2"

    def test_every_socket_variant(self, client):
        for key in ("rozetka", "rozetka_2", "rozetka_media", "rozetka_kuch", "rozetka_ip44"):
            m, _ = _created(client, {**SOCKET, "smeta_key": key})
            assert m.smeta_key == key

    def test_switch(self, client):
        m, _ = _created(client, SWITCH)
        assert (m.category, m.smeta_key, m.color_hex) == ("vyklyuchatel", "vyklyuchatel", None)
        m, _ = _created(client, {**SWITCH, "smeta_key": "vyklyuchatel_2"})
        assert m.smeta_key == "vyklyuchatel_2"

    def test_refuses_a_variant_of_another_kind_or_none(self, client):
        _refused(client, SOCKET, [{"smeta_key": None}, {"smeta_key": "vyklyuchatel"}, {"smeta_key": "shchit"},
                                  {"smeta_key": "nope"}, {"color_hex": "oq"}, {"brand": "x" * 81},
                                  {"pack_qty": "3"}, {"cable_mm2": "2.5"}, {"panel_modules": "12"}])
        _refused(client, SWITCH, [{"smeta_key": "rozetka"}, {"width_mm": "80", "height_mm": "80"}])


class TestCable:
    def test_cable_is_sold_per_metre_with_its_cross_section(self, client):
        m, body = _created(client, CABLE)
        assert (m.category, m.unit, m.smeta_key, float(m.cable_mm2)) == ("kabel", "m", "kabel", 2.5)
        assert body["cable_mm2"] == 2.5

    def test_6mm2_is_the_cooker_line(self, client):
        m, _ = _created(client, {**CABLE, "cable_mm2": "6"})
        assert m.smeta_key == "kabel_kuch"
        m, _ = _created(client, {**CABLE, "cable_mm2": "1.5"})
        assert m.smeta_key == "kabel"

    def test_cable_refuses(self, client):
        _refused(client, CABLE, [{"cable_mm2": None}, {"cable_mm2": "3"}, {"cable_mm2": "10"},
                                 {"color_hex": "#FFFFFF"}, {"panel_modules": "4"}])


class TestPanel:
    def test_panel_has_its_module_count(self, client):
        m, body = _created(client, PANEL)
        assert (m.category, m.unit, m.smeta_key, m.panel_modules) == ("shchit", "dona", "shchit", 12)
        assert body["panel_modules"] == 12

    def test_panel_refuses(self, client):
        _refused(client, PANEL, [{"panel_modules": None}, {"panel_modules": "1"}, {"panel_modules": "73"},
                                 {"smeta_key": "rozetka"}, {"color_hex": "#FFFFFF"}, {"cable_mm2": "2.5"}])


class TestLight:
    def test_light_is_one_of_the_studio_types(self, client):
        m, body = _created(client, LIGHT)
        assert (m.category, m.unit, m.smeta_key, m.color_hex) == ("chiroq", "dona", "light:pendant", "#222222")
        assert body["smeta_key"] == "light:pendant"

    def test_light_refuses(self, client):
        _refused(client, LIGHT, [{"smeta_key": None}, {"smeta_key": "light:disco"}, {"smeta_key": "rozetka"},
                                 {"panel_modules": "4"}])

    def test_other_kinds_refuse_a_key(self, client):
        _refused(client, {"category": "profil", "name": "CD", "price_uzs": "31000", "pack_qty": "3"},
                 [{"smeta_key": "rozetka"}])

    def test_a_photo_may_be_sent(self, client):
        m, _ = _created(client, LIGHT, photo=True)
        assert m.texture_key.startswith("materials/")


def _socket_row(store, **kw):
    return _row(store, category="rozetka", unit="dona", finish=None, tile_w_mm=None, tile_h_mm=None,
                surface=None, smeta_key="rozetka", color_hex=None, brand=None, **kw)


def _cable_row(store, **kw):
    return _row(store, category="kabel", unit="m", finish=None, tile_w_mm=None, tile_h_mm=None,
                surface=None, smeta_key="kabel", cable_mm2=2.5, brand=None, **kw)


class TestEdit:
    def test_socket_variant_change_goes_back_to_review(self, client):
        u = _user()
        store = _store(u)
        m = _socket_row(store)
        _as(u, [_R(store), _R(m), _R(0)])
        res = _patch(client, m.id, {"smeta_key": "rozetka_2"})
        assert res.status_code == 200, res.text
        assert (m.smeta_key, m.status, m.is_active) == ("rozetka_2", "pending", False)

    def test_brand_only_edit_stays_approved(self, client):
        u = _user()
        store = _store(u)
        m = _socket_row(store)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"brand": "Viko"}).status_code == 200
        assert (m.brand, m.smeta_key, m.status) == ("Viko", "rozetka", "approved")

    def test_cable_section_change_moves_its_key_and_goes_back_to_review(self, client):
        u = _user()
        store = _store(u)
        m = _cable_row(store)
        _as(u, [_R(store), _R(m), _R(0)])
        assert _patch(client, m.id, {"cable_mm2": "6"}).status_code == 200
        assert (float(m.cable_mm2), m.smeta_key, m.status) == (6.0, "kabel_kuch", "pending")

    def test_a_socket_cannot_become_a_switch(self, client):
        u = _user()
        store = _store(u)
        m = _socket_row(store)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"category": "vyklyuchatel", "smeta_key": "vyklyuchatel"}).status_code == 422


# --- the estimate --------------------------------------------------------------------------------

def _room(surfaces: dict, electricals: list, lights: list | None = None) -> SimpleNamespace:
    return SimpleNamespace(
        id="r1", name="Yotoqxona", room_type="bedroom",
        ceiling_h=2.7, floor_area=12.0, net_wall_area=37.8, perimeter=14.0, openings_count=0,
        geometry={"walls": []}, surfaces=surfaces,
        state={"electricals": electricals, "lights": lights or []},
    )


def _product(mid, key, price, unit="dona", name=None):
    return SimpleNamespace(id=mid, name_uz=name or f"Mahsulot {mid}", category="rozetka", unit=unit, price_uzs=price,
                           smeta_key=key, pack_qty=None, pack_unit=None, store_id="s1", image_url=None,
                           is_active=True, status="approved")


def _estimate(room, materials_map, catalog=None):
    no.set_overrides({})
    est = compute_estimate(room, materials_map, {}, current_state="tayyor", ceiling_state="tayyor", catalog=catalog)
    return est.lines


def _line(lines, prefix):
    found = [ln for ln in lines if ln.label.startswith(prefix)]
    assert found, (prefix, [ln.label for ln in lines])
    return found[0]


class TestElectricalEstimate:
    def test_electrical_keys_are_pickable(self):
        for key in ("rozetka", "rozetka_2", "rozetka_media", "rozetka_kuch", "vyklyuchatel", "vyklyuchatel_2",
                    "shchit", "kabel", "kabel_kuch", "light:pendant", "light:floor_lamp"):
            assert key in PICKABLE_SMETA_KEYS, key

    def test_a_picked_socket_prices_its_line_over_the_cheapest(self):
        cheap = _product("c", "rozetka_2", 20000)
        picked = _product("p", "rozetka_2", 55000, name="Schneider Atlas")
        room = _room({"smeta:rozetka_2": "p"}, [{"type": "socket2"}, {"type": "socket2"}])
        line = _line(_estimate(room, {"p": picked}, catalog={"rozetka_2": cheap}), "Rozetka (ikkitalik)")
        assert (line.label, line.qty, line.unit_price_uzs, line.is_approximate) == (
            "Rozetka (ikkitalik): Schneider Atlas", 2, 55000, False)

    def test_no_pick_uses_the_cheapest(self):
        cheap = _product("c", "vyklyuchatel", 20000, name="Arzon kalit")
        room = _room({}, [{"type": "switch1"}])
        line = _line(_estimate(room, {}, catalog={"vyklyuchatel": cheap}), "Kalit (bitta)")
        assert line.unit_price_uzs == 20000

    def test_a_picked_cable_prices_the_cable(self):
        cable = _product("k", "kabel", 12000, unit="m", name="VVG 3×2.5")
        room = _room({"smeta:kabel": "k"}, [{"type": "socket1"}])
        line = _line(_estimate(room, {"k": cable}), "Elektr kabel")
        assert line.unit_price_uzs == 12000

    def test_a_picked_light_prices_every_light_of_its_type(self):
        lamp = _product("l", "light:pendant", 320000, name="Loft")
        room = _room({"smeta:light:pendant": "l"}, [], [{"type": "pendant"}, {"type": "pendant"}, {"type": "ceiling"}])
        lines = _estimate(room, {"l": lamp})
        pendant = _line(lines, "Chiroq: Loft")
        assert (pendant.qty, pendant.unit_price_uzs) == (2, 320000)
        assert _line(lines, "Chiroq: Shift chirog'i").unit_price_uzs == LIGHT_CATALOG_PRICES_UZS["ceiling"]

    def test_a_pick_of_a_product_for_another_key_is_ignored(self):
        other = _product("p", "rozetka", 99000)
        room = _room({"smeta:rozetka_2": "p"}, [{"type": "socket2"}])
        line = _line(_estimate(room, {"p": other}), "Rozetka (ikkitalik)")
        assert line.label == "Rozetka (ikkitalik)"
