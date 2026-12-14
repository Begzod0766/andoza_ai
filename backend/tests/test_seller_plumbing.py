"""A shop's own plumbing parts (seller catalogue step 5, 2026-12-14): mixers (smesitel), traps and
drains (sifon), towel rails (sochiq_quritgich), water heaters (boyler), WC frames (installyatsiya)
and taps, hoses and the water-inlet parts (santex_qism).

What these pin: each is its own category sold by the piece; the seller picks the variant, which is
the row's estimate key (a kitchen mixer prices «Oshxona smesiteli»); a rail has one of the Studio's
five sizes, a heater its volume; photos are optional; an approved row whose variant changes goes
back to review; a picked product prices its part line in place of the cheapest one.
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

MIXER = {"category": "smesitel", "name": "Grohe Eurosmart", "price_uzs": "850000", "smeta_key": "smesitel_rakovina",
         "color_hex": "#c9cdd2", "brand": "Grohe"}
TRAP = {"category": "sifon", "name": "McAlpine", "price_uzs": "95000", "smeta_key": "sifon_vanna"}
RAIL = {"category": "sochiq_quritgich", "name": "Terminus Foxtrot", "price_uzs": "1200000",
        "smeta_key": "sochiq_quritgich", "width_mm": "500", "height_mm": "800", "color_hex": "#1f1f1f"}
HEATER = {"category": "boyler", "name": "Ariston Pro1 80", "price_uzs": "2400000", "volume_l": "80"}
FRAME = {"category": "installyatsiya", "name": "Geberit Duofix", "price_uzs": "3100000"}
PART = {"category": "santex_qism", "name": "Valtec reduktor", "price_uzs": "180000", "smeta_key": "reduktor"}

KINDS = ("smesitel", "sifon", "sochiq_quritgich", "boyler", "installyatsiya", "santex_qism")
MIXER_KEYS = ("smesitel_rakovina", "smesitel_oshxona", "smesitel_vanna", "smesitel_dush", "smesitel_bide")
TRAP_KEYS = ("sifon_rakovina", "sifon_oshxona", "sifon_vanna", "sifon_dush", "trap_pol", "gofra_unitaz",
             "sifon_kir", "sifon_idish")
PART_KEYS = ("kran_kir", "kran_idish", "podvodka", "kollektor", "hisoblagich_suv", "filtr_suv", "reduktor",
             "klapan_teskari")


class TestKinds:
    def test_each_kind_is_its_own_category_by_the_piece_photo_optional(self):
        for name in KINDS:
            kind = SELLER_KINDS[name]
            assert name in SELLER_MATERIAL_CATEGORIES
            assert (kind.category, kind.unit, kind.photo_required) == (name, "dona", False)
        assert len({SELLER_KINDS[k].family for k in KINDS}) == len(KINDS)

    def test_every_variant_is_a_key_the_engine_prices(self):
        for name in KINDS:
            kind = SELLER_KINDS[name]
            for key in kind.variants or (kind.smeta_key,):
                assert smeta_key_problem(key, kind.unit, None, None) is None, key

    def test_the_variants(self):
        assert SELLER_KINDS["smesitel"].variants == MIXER_KEYS
        assert SELLER_KINDS["sifon"].variants == TRAP_KEYS
        assert SELLER_KINDS["sochiq_quritgich"].variants == ("sochiq_quritgich", "sochiq_quritgich_el")
        assert SELLER_KINDS["santex_qism"].variants == PART_KEYS
        assert (SELLER_KINDS["boyler"].smeta_key, SELLER_KINDS["installyatsiya"].smeta_key) == ("boyler", "installyatsiya")


class TestMixer:
    def test_mixer_carries_the_variant_and_colour(self, client):
        m, body = _created(client, MIXER)
        assert (m.category, m.unit, m.price_uzs, m.status, m.is_active) == ("smesitel", "dona", 850000, "pending", False)
        assert (m.smeta_key, m.color_hex, m.brand) == ("smesitel_rakovina", "#C9CDD2", "Grohe")
        assert body["smeta_key"] == "smesitel_rakovina"

    def test_every_mixer_variant(self, client):
        for key in MIXER_KEYS:
            m, _ = _created(client, {**MIXER, "smeta_key": key})
            assert m.smeta_key == key

    def test_mixer_refuses(self, client):
        _refused(client, MIXER, [{"smeta_key": None}, {"smeta_key": "sifon_vanna"}, {"smeta_key": "rozetka"},
                                 {"color_hex": "xrom"}, {"volume_l": "80"}, {"width_mm": "500", "height_mm": "800"}])


class TestTrap:
    def test_every_trap_variant_no_colour(self, client):
        for key in TRAP_KEYS:
            m, _ = _created(client, {**TRAP, "smeta_key": key})
            assert (m.category, m.smeta_key, m.color_hex) == ("sifon", key, None)

    def test_trap_refuses(self, client):
        _refused(client, TRAP, [{"smeta_key": None}, {"smeta_key": "smesitel_dush"}, {"color_hex": "#FFFFFF"}])


class TestRail:
    def test_rail_has_its_kind_size_and_colour(self, client):
        m, body = _created(client, RAIL)
        assert (m.category, m.smeta_key, m.width_mm, m.height_mm, m.color_hex) == (
            "sochiq_quritgich", "sochiq_quritgich", 500, 800, "#1F1F1F")
        assert (body["width_mm"], body["height_mm"]) == (500, 800)

    def test_electric_rail(self, client):
        m, _ = _created(client, {**RAIL, "smeta_key": "sochiq_quritgich_el", "width_mm": "600", "height_mm": "1000"})
        assert (m.smeta_key, m.width_mm, m.height_mm) == ("sochiq_quritgich_el", 600, 1000)

    def test_rail_refuses_a_size_the_studio_has_not(self, client):
        _refused(client, RAIL, [{"width_mm": None}, {"height_mm": None}, {"width_mm": "450"},
                                {"width_mm": "600", "height_mm": "500"}, {"smeta_key": None},
                                {"smeta_key": "boyler"}, {"volume_l": "50"}])


class TestHeaterFrameAndParts:
    def test_heater_has_its_volume(self, client):
        m, body = _created(client, HEATER)
        assert (m.category, m.smeta_key, m.volume_l) == ("boyler", "boyler", 80)
        assert body["volume_l"] == 80

    def test_heater_refuses(self, client):
        _refused(client, HEATER, [{"volume_l": None}, {"volume_l": "5"}, {"volume_l": "301"},
                                  {"smeta_key": "installyatsiya"}, {"color_hex": "#FFFFFF"}])

    def test_frame_takes_only_the_brand(self, client):
        m, _ = _created(client, {**FRAME, "brand": "Geberit"})
        assert (m.category, m.smeta_key, m.brand) == ("installyatsiya", "installyatsiya", "Geberit")
        _refused(client, FRAME, [{"volume_l": "80"}, {"smeta_key": "boyler"}, {"color_hex": "#FFFFFF"}])

    def test_every_part_variant(self, client):
        for key in PART_KEYS:
            m, _ = _created(client, {**PART, "smeta_key": key})
            assert (m.category, m.smeta_key) == ("santex_qism", key)
        _refused(client, PART, [{"smeta_key": None}, {"smeta_key": "sifon_kir"}, {"volume_l": "10"}])

    def test_a_photo_may_be_sent(self, client):
        m, _ = _created(client, MIXER, photo=True)
        assert m.texture_key.startswith("materials/")


def _mixer_row(store, **kw):
    return _row(store, category="smesitel", unit="dona", finish=None, tile_w_mm=None, tile_h_mm=None,
                surface=None, smeta_key="smesitel_rakovina", color_hex=None, brand=None, **kw)


def _heater_row(store, **kw):
    return _row(store, category="boyler", unit="dona", finish=None, tile_w_mm=None, tile_h_mm=None,
                surface=None, smeta_key="boyler", volume_l=80, brand=None, **kw)


class TestEdit:
    def test_mixer_variant_change_goes_back_to_review(self, client):
        u = _user()
        store = _store(u)
        m = _mixer_row(store)
        _as(u, [_R(store), _R(m), _R(0)])
        res = _patch(client, m.id, {"smeta_key": "smesitel_oshxona"})
        assert res.status_code == 200, res.text
        assert (m.smeta_key, m.status, m.is_active) == ("smesitel_oshxona", "pending", False)

    def test_colour_only_edit_stays_approved(self, client):
        u = _user()
        store = _store(u)
        m = _mixer_row(store)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"color_hex": "#C8A24A"}).status_code == 200
        assert (m.color_hex, m.status) == ("#C8A24A", "approved")

    def test_heater_volume_change_goes_back_to_review(self, client):
        u = _user()
        store = _store(u)
        m = _heater_row(store)
        _as(u, [_R(store), _R(m), _R(0)])
        assert _patch(client, m.id, {"volume_l": "100"}).status_code == 200
        assert (m.volume_l, m.status) == (100, "pending")

    def test_a_mixer_cannot_become_a_trap(self, client):
        u = _user()
        store = _store(u)
        m = _mixer_row(store)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"category": "sifon", "smeta_key": "sifon_vanna"}).status_code == 422


# --- the estimate --------------------------------------------------------------------------------

GEOMETRY = {"walls": [
    {"id": "A", "length": 2.5, "elements": []}, {"id": "B", "length": 2.0, "elements": []},
    {"id": "C", "length": 2.5, "elements": []},
    {"id": "D", "length": 2.0, "elements": [{"type": "eshik", "width": 0.7, "position": 0.5}]},
]}


def _room(surfaces: dict, *fixtures: str, design: dict | None = None) -> SimpleNamespace:
    furniture = [{"id": f"f{i}", "furniture_id": f"slug-{n}", "name": n, "x": 0, "y": 0, "rotation": 0}
                 for i, n in enumerate(fixtures)]
    return SimpleNamespace(
        id="r1", name="Hammom", room_type="hammom",
        ceiling_h=2.7, floor_area=5.0, net_wall_area=22.0, perimeter=9.0, openings_count=1,
        geometry=GEOMETRY, surfaces=surfaces,
        state={"furniture": furniture, "plumbing": [], "designState": design or {}},
    )


def _product(mid, key, price, name=None):
    return SimpleNamespace(id=mid, name_uz=name or f"Mahsulot {mid}", category="smesitel", unit="dona", price_uzs=price,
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


class TestPlumbingEstimate:
    def test_plumbing_keys_are_pickable(self):
        for key in (*MIXER_KEYS, *TRAP_KEYS, *PART_KEYS, "boyler", "installyatsiya", "sochiq_quritgich",
                    "sochiq_quritgich_el"):
            assert key in PICKABLE_SMETA_KEYS, key

    def test_a_picked_mixer_prices_its_line_over_the_cheapest(self):
        cheap = _product("c", "smesitel_rakovina", 300000)
        picked = _product("p", "smesitel_rakovina", 850000, name="Grohe Eurosmart")
        room = _room({"smeta:smesitel_rakovina": "p"}, "Rakovina 3", "Rakovina 2")
        line = _line(_estimate(room, {"p": picked}, catalog={"smesitel_rakovina": cheap}), "Rakovina smesiteli")
        assert (line.label, line.qty, line.unit_price_uzs, line.is_approximate) == (
            "Rakovina smesiteli: Grohe Eurosmart", 2, 850000, False)

    def test_no_pick_uses_the_cheapest(self):
        cheap = _product("c", "sifon_rakovina", 60000, name="Arzon sifon")
        line = _line(_estimate(_room({}, "Rakovina 3"), {}, catalog={"sifon_rakovina": cheap}), "Rakovina sifoni")
        assert line.unit_price_uzs == 60000

    def test_a_picked_heater_prices_the_heater(self):
        heater = _product("b", "boyler", 2400000, name="Ariston 80")
        room = _room({"smeta:boyler": "b"}, "Rakovina 3", design={"waterHeater": True})
        line = _line(_estimate(room, {"b": heater}), "Suv isitgich (boyler)")
        assert (line.label, line.unit_price_uzs) == ("Suv isitgich (boyler): Ariston 80", 2400000)

    def test_a_picked_frame_prices_the_wall_hung_toilet(self):
        frame = _product("i", "installyatsiya", 3100000, name="Geberit Duofix")
        line = _line(_estimate(_room({"smeta:installyatsiya": "i"}, "Osma unitaz"), {"i": frame}), "Installyatsiya")
        assert line.unit_price_uzs == 3100000

    def test_a_picked_inlet_part_prices_its_line(self):
        part = _product("r", "reduktor", 180000, name="Valtec")
        room = _room({"smeta:reduktor": "r"}, "Rakovina 3", design={"waterInlet": True})
        line = _line(_estimate(room, {"r": part}), "Bosim reduktori")
        assert line.unit_price_uzs == 180000

    def test_a_pick_of_a_product_for_another_key_is_ignored(self):
        other = _product("p", "smesitel_oshxona", 999000)
        room = _room({"smeta:smesitel_rakovina": "p"}, "Rakovina 3")
        line = _line(_estimate(room, {"p": other}), "Rakovina smesiteli")
        assert line.label == "Rakovina smesiteli"
