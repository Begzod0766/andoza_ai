"""A shop's own ceiling materials (seller catalogue step 3, 2026-12-14): stretch film
(natyajnoy), gypsum board (gipsokarton), frame profile (profil), LED strip (led_lenta) and
cornice (galtel).

What these pin: each kind is its own category and carries the estimate key of the line it prices;
the film is sold per m² with its finish and colour; a board by the sheet, its size giving the
sheet's area; profile, strip and cornice by the piece with its length; photos are optional;
fields of another kind are refused; an approved row whose priced fields change goes back to review.
"""
from __future__ import annotations

import io
from unittest.mock import AsyncMock, patch

from app.models.material import SELLER_MATERIAL_CATEGORIES
from app.services.seller_kinds import SELLER_KINDS
from app.services.smeta_keys import smeta_key_problem
from tests.test_seller import JPEG, _R, _store, _user
from tests.test_seller_materials import URL, UPLOAD, _as, _patch, _row, client  # noqa: F401

FILM = {"category": "natyajnoy", "name": "MSD Premium oq mat", "price_uzs": "38000", "finish": "matte",
        "color_hex": "#ffffff", "brand": "MSD"}
BOARD = {"category": "gipsokarton", "name": "Knauf GKL 12.5", "price_uzs": "96000", "width_mm": "1200",
         "height_mm": "2500", "thickness_mm": "12.5"}
PROFILE = {"category": "profil", "name": "CD 60×27", "price_uzs": "31000", "pack_qty": "3"}
STRIP = {"category": "led_lenta", "name": "LED 12V 4000K", "price_uzs": "230000", "pack_qty": "5"}
CORNICE = {"category": "galtel", "name": "Galtel P-50", "price_uzs": "11000", "pack_qty": "2",
           "color_hex": "#F5F5F0"}

KINDS = ("natyajnoy", "gipsokarton", "profil", "led_lenta", "galtel")


def _post(client, form, photo=False):
    files = {"file": ("p.jpg", io.BytesIO(JPEG), "image/jpeg")} if photo else None
    with patch(UPLOAD, new=AsyncMock(return_value="materials/x.webp")):
        return client.post(URL, data=form, files=files)


def _created(client, form, photo=False):
    u = _user()
    db = _as(u, [_R(_store(u)), _R(0)])
    res = _post(client, form, photo)
    assert res.status_code == 201, res.text
    return db.add.call_args.args[0], res.json()


def _refused(client, base, changes):
    for change in changes:
        u = _user()
        _as(u, [_R(_store(u)), _R(0)])
        form = {k: v for k, v in {**base, **change}.items() if v is not None}
        assert _post(client, form).status_code == 422, change


class TestKinds:
    def test_each_kind_is_its_own_category_with_its_estimate_key(self):
        for name in KINDS:
            kind = SELLER_KINDS[name]
            assert name in SELLER_MATERIAL_CATEGORIES
            assert (kind.category, kind.smeta_key, kind.photo_required) == (name, name, False)
        assert len({SELLER_KINDS[k].family for k in KINDS}) == len(KINDS)

    def test_units(self):
        assert SELLER_KINDS["natyajnoy"].unit == "m2"
        for name in ("gipsokarton", "profil", "led_lenta", "galtel"):
            assert SELLER_KINDS[name].unit == "dona"

    def test_film_is_a_known_estimate_key_sold_per_m2(self):
        assert smeta_key_problem("natyajnoy", "m2", None, None) is None
        assert smeta_key_problem("natyajnoy", "dona", None, None) is not None


class TestFilm:
    def test_film_is_a_pending_row_per_m2(self, client):
        m, body = _created(client, FILM)
        assert (m.category, m.unit, m.price_uzs, m.status, m.is_active) == ("natyajnoy", "m2", 38000, "pending", False)
        assert (m.finish, m.color_hex, m.brand, m.smeta_key) == ("matte", "#FFFFFF", "MSD", "natyajnoy")
        assert m.texture_key is None
        assert (body["finish"], body["color_hex"]) == ("matte", "#FFFFFF")

    def test_glossy_film_shines(self, client):
        m, _ = _created(client, {**FILM, "finish": "glossy"})
        assert float(m.pbr_roughness) < 0.3

    def test_film_refuses_bad_fields(self, client):
        _refused(client, FILM, [
            {"finish": None}, {"finish": "satin"}, {"color_hex": None}, {"color_hex": "oq"},
            {"brand": "x" * 81}, {"pack_qty": "3"}, {"width_mm": "1200", "height_mm": "2500"},
            {"tile_w_mm": "600"},
        ])


class TestBoard:
    def test_board_is_sold_by_the_sheet_with_its_area(self, client):
        m, body = _created(client, BOARD)
        assert (m.category, m.unit, m.smeta_key) == ("gipsokarton", "dona", "gipsokarton")
        assert (m.width_mm, m.height_mm, float(m.thickness_mm)) == (1200, 2500, 12.5)
        assert (float(m.pack_qty), m.pack_unit) == (3.0, "m2")
        assert (body["width_mm"], body["height_mm"]) == (1200, 2500)

    def test_thickness_is_optional(self, client):
        m, _ = _created(client, {k: v for k, v in BOARD.items() if k != "thickness_mm"})
        assert m.thickness_mm is None

    def test_board_refuses_bad_fields(self, client):
        _refused(client, BOARD, [
            {"width_mm": None}, {"height_mm": None}, {"width_mm": "400"}, {"width_mm": "1600"},
            {"height_mm": "1400"}, {"height_mm": "4100"}, {"thickness_mm": "5"}, {"thickness_mm": "26"},
            {"finish": "matte"}, {"color_hex": "#FFFFFF"}, {"pack_unit": "kg"},
        ])


class TestLengths:
    def test_profile_strip_and_cornice_are_pieces_of_a_length(self, client):
        for form, length in ((PROFILE, 3.0), (STRIP, 5.0), (CORNICE, 2.0)):
            m, body = _created(client, form)
            assert (m.category, m.unit, m.smeta_key) == (form["category"], "dona", form["category"])
            assert (float(m.pack_qty), m.pack_unit) == (length, "m")
            assert body["pack_qty"] == length

    def test_cornice_colour_is_optional_and_only_the_cornice_has_one(self, client):
        m, _ = _created(client, {k: v for k, v in CORNICE.items() if k != "color_hex"})
        assert m.color_hex is None
        m, _ = _created(client, CORNICE)
        assert m.color_hex == "#F5F5F0"
        _refused(client, PROFILE, [{"color_hex": "#FFFFFF"}])
        _refused(client, STRIP, [{"color_hex": "#FFFFFF"}])

    def test_length_bounds(self, client):
        _refused(client, PROFILE, [{"pack_qty": None}, {"pack_qty": "0.4"}, {"pack_qty": "6.5"},
                                   {"pack_unit": "kg"}, {"finish": "matte"}, {"width_mm": "100", "height_mm": "100"}])
        _refused(client, STRIP, [{"pack_qty": None}, {"pack_qty": "0.4"}, {"pack_qty": "101"}])
        _refused(client, CORNICE, [{"pack_qty": None}, {"pack_qty": "0.4"}, {"pack_qty": "4.5"}])

    def test_a_photo_may_be_sent(self, client):
        m, _ = _created(client, PROFILE, photo=True)
        assert m.texture_key.startswith("materials/")


def _film_row(store, **kw):
    return _row(store, category="natyajnoy", unit="m2", finish="matte", tile_w_mm=None, tile_h_mm=None,
                surface=None, color_hex="#FFFFFF", brand=None, smeta_key="natyajnoy", **kw)


def _profile_row(store, **kw):
    return _row(store, category="profil", unit="dona", finish=None, tile_w_mm=None, tile_h_mm=None,
                surface=None, pack_qty=3, pack_unit="m", smeta_key="profil", brand=None, **kw)


class TestEdit:
    def test_film_colour_change_goes_back_to_review(self, client):
        u = _user()
        store = _store(u)
        m = _film_row(store)
        _as(u, [_R(store), _R(m), _R(0)])
        res = _patch(client, m.id, {"color_hex": "#EDE9E0"})
        assert res.status_code == 200, res.text
        assert (m.color_hex, m.status, m.is_active) == ("#EDE9E0", "pending", False)

    def test_profile_length_change_goes_back_to_review(self, client):
        u = _user()
        store = _store(u)
        m = _profile_row(store)
        _as(u, [_R(store), _R(m), _R(0)])
        assert _patch(client, m.id, {"pack_qty": "4"}).status_code == 200
        assert (float(m.pack_qty), m.status) == (4.0, "pending")

    def test_brand_only_edit_stays_approved(self, client):
        u = _user()
        store = _store(u)
        m = _profile_row(store)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"brand": "Knauf"}).status_code == 200
        assert (m.brand, m.status) == ("Knauf", "approved")

    def test_a_profile_cannot_become_a_strip(self, client):
        u = _user()
        store = _store(u)
        m = _profile_row(store)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"category": "led_lenta"}).status_code == 422


# --- the estimate --------------------------------------------------------------------------------

from types import SimpleNamespace  # noqa: E402

from app.services import norm_overrides as no  # noqa: E402
from app.services.smeta import PICKABLE_SMETA_KEYS, compute_estimate  # noqa: E402


def _room(surfaces: dict, finish: str = "matte") -> SimpleNamespace:
    return SimpleNamespace(
        id="r1", name="Yotoqxona", room_type="bedroom",
        ceiling_h=2.7, floor_area=12.0, net_wall_area=37.8, perimeter=14.0, openings_count=0,
        geometry={"walls": []}, surfaces=surfaces,
        state={"designState": {"ceiling": {"design": "stretch", "settings": {"finish": finish}}}, "lights": []},
    )


def _film(**kw):
    m = SimpleNamespace(id="f1", name_uz="MSD Premium oq mat", category="natyajnoy", unit="m2", price_uzs=38000,
                        smeta_key="natyajnoy", pack_qty=None, pack_unit=None, store_id="s1", image_url=None,
                        is_active=True, status="approved")
    for k, v in kw.items():
        setattr(m, k, v)
    return m


def _estimate(room, materials_map, catalog=None):
    no.set_overrides({})
    est = compute_estimate(room, materials_map, {}, current_state="tayyor", ceiling_state="xom", catalog=catalog)
    return {ln.label: ln for ln in est.lines}


class TestFilmEstimate:
    def test_film_is_pickable(self):
        assert "natyajnoy" in PICKABLE_SMETA_KEYS

    def test_a_picked_film_prices_the_ceiling_at_its_own_price(self):
        film = _film()
        lines = _estimate(_room({"smeta:natyajnoy": "f1"}), {"f1": film})
        line = lines["Natyajnoy shift: MSD Premium oq mat"]
        assert (line.qty, line.unit, line.unit_price_uzs, line.category) == (12.0, "m²", 38000, "shift")
        assert line.material_id == "f1"
        assert "Natyajnoy shift (mat)" not in lines
        assert "Ish: natyajnoy shift o'rnatish" in lines

    def test_no_pick_keeps_the_norm_even_when_shops_sell_film(self):
        film = _film(price_uzs=5000)
        lines = _estimate(_room({}), {}, catalog={"natyajnoy": film})
        assert lines["Natyajnoy shift (mat)"].unit_price_uzs == no.base("finish_work")["stretch_ceiling"]["matte_m2_uzs"]

    def test_a_pick_of_another_product_is_ignored(self):
        other = _film(smeta_key="galtel")
        lines = _estimate(_room({"smeta:natyajnoy": "f1"}), {"f1": other})
        assert "Natyajnoy shift (mat)" in lines
