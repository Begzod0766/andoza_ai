"""A shop's own doors and windows («eshik», «deraza», seller catalogue step 2, 2026-12-14).

What these pin: both are sold by the piece (unit dona) with a required photo and their size in
mm; a door names its kind (the Studio's hinged/double_hinged/sliding/double_sliding) and whether
it is an interior or an entrance door; a window names its opening scheme, frame material and
number of panes; colour and brand are optional; fields of another kind are refused; a door
cannot become a window; an approved row whose size or kind changes goes back to review.
"""
from __future__ import annotations

import io
from unittest.mock import AsyncMock, patch

from app.schemas.room import WallElement
from app.schemas.material import MaterialOut
from app.services.seller_kinds import SELLER_KINDS
from tests.test_seller import JPEG, _R, _store, _user
from tests.test_seller_materials import URL, UPLOAD, _as, _patch, _row, client  # noqa: F401

DOOR = {"category": "eshik", "name": "MDF eshik Oq", "price_uzs": "1450000", "width_mm": "800",
        "height_mm": "2000", "door_kind": "hinged", "door_use": "ichki", "color_hex": "#f2efe8",
        "brand": "Porta"}
WINDOW = {"category": "deraza", "name": "PVX deraza", "price_uzs": "2100000", "width_mm": "1200",
          "height_mm": "1400", "window_opening": "tilt_turn", "frame_material": "pvc", "glazing": "2"}


def _post(client, form, photo=True):
    files = {"file": ("p.jpg", io.BytesIO(JPEG), "image/jpeg")} if photo else None
    with patch(UPLOAD, new=AsyncMock(return_value="materials/x.webp")):
        return client.post(URL, data=form, files=files)


class TestKinds:
    def test_registry_has_doors_and_windows_by_the_piece(self):
        for name in ("eshik", "deraza"):
            kind = SELLER_KINDS[name]
            assert (kind.category, kind.unit, kind.photo_required, kind.smeta_key) == (name, "dona", True, None)
            assert {"width_mm", "height_mm"} <= set(kind.reviewed)
        assert SELLER_KINDS["eshik"].family != SELLER_KINDS["deraza"].family


class TestCreateDoor:
    def test_door_is_a_pending_piece(self, client):
        u = _user()
        db = _as(u, [_R(_store(u)), _R(0)])
        res = _post(client, DOOR)
        assert res.status_code == 201, res.text
        m = db.add.call_args.args[0]
        assert (m.category, m.unit, m.price_uzs, m.status, m.is_active) == ("eshik", "dona", 1450000, "pending", False)
        assert (m.width_mm, m.height_mm, m.door_kind, m.door_use) == (800, 2000, "hinged", "ichki")
        assert (m.color_hex, m.brand, m.smeta_key) == ("#F2EFE8", "Porta", None)
        assert m.window_opening is None and m.frame_material is None and m.glazing is None
        body = res.json()
        assert (body["width_mm"], body["height_mm"], body["door_kind"], body["door_use"]) == (800, 2000, "hinged", "ichki")

    def test_door_needs_a_photo(self, client):
        u = _user()
        _as(u, [_R(_store(u)), _R(0)])
        assert _post(client, DOOR, photo=False).status_code == 422

    def test_colour_and_brand_are_optional(self, client):
        u = _user()
        db = _as(u, [_R(_store(u)), _R(0)])
        form = {k: v for k, v in DOOR.items() if k not in ("color_hex", "brand")}
        assert _post(client, form).status_code == 201
        m = db.add.call_args.args[0]
        assert m.color_hex is None and m.brand is None

    def test_door_refuses_bad_fields(self, client):
        bad = [
            {"width_mm": None}, {"height_mm": None}, {"width_mm": "200"}, {"width_mm": "3100"},
            {"height_mm": "1400"}, {"height_mm": "3100"}, {"door_kind": "opening"}, {"door_kind": None},
            {"door_use": "garaj"}, {"door_use": None}, {"color_hex": "oq"}, {"brand": "x" * 81},
            {"window_opening": "casement"}, {"frame_material": "pvc"}, {"glazing": "2"},
            {"finish": "glossy"}, {"tile_w_mm": "600"}, {"pack_qty": "1"},
        ]
        for change in bad:
            u = _user()
            _as(u, [_R(_store(u)), _R(0)])
            form = {k: v for k, v in {**DOOR, **change}.items() if v is not None}
            assert _post(client, form).status_code == 422, change


class TestCreateWindow:
    def test_window_is_a_pending_piece(self, client):
        u = _user()
        db = _as(u, [_R(_store(u)), _R(0)])
        res = _post(client, WINDOW)
        assert res.status_code == 201, res.text
        m = db.add.call_args.args[0]
        assert (m.category, m.unit, m.status) == ("deraza", "dona", "pending")
        assert (m.width_mm, m.height_mm, m.window_opening, m.frame_material, m.glazing) == (1200, 1400, "tilt_turn", "pvc", 2)
        assert m.door_kind is None and m.door_use is None
        body = res.json()
        assert (body["window_opening"], body["frame_material"], body["glazing"]) == ("tilt_turn", "pvc", 2)

    def test_window_refuses_bad_fields(self, client):
        bad = [
            {"window_opening": "pivot"}, {"window_opening": None}, {"frame_material": "steel"},
            {"frame_material": None}, {"glazing": "0"}, {"glazing": "4"}, {"glazing": None},
            {"width_mm": "250"}, {"height_mm": "250"}, {"height_mm": "3100"},
            {"door_kind": "hinged"}, {"door_use": "ichki"}, {"surface": "pol"},
        ]
        for change in bad:
            u = _user()
            _as(u, [_R(_store(u)), _R(0)])
            form = {k: v for k, v in {**WINDOW, **change}.items() if v is not None}
            assert _post(client, form).status_code == 422, change

    def test_every_scheme_and_frame(self, client):
        for opening in ("fixed", "casement", "tilt_turn", "sliding"):
            for frame in ("pvc", "aluminum", "wood"):
                u = _user()
                _as(u, [_R(_store(u)), _R(0)])
                res = _post(client, {**WINDOW, "window_opening": opening, "frame_material": frame})
                assert res.status_code == 201, (opening, frame)


def _door_row(store, **kw):
    return _row(store, category="eshik", unit="dona", finish=None, tile_w_mm=None, tile_h_mm=None, surface=None,
                width_mm=800, height_mm=2000, door_kind="hinged", door_use="ichki", color_hex=None, brand=None,
                window_opening=None, frame_material=None, glazing=None, **kw)


class TestEdit:
    def test_size_change_of_an_approved_door_goes_back_to_review(self, client):
        u = _user()
        store = _store(u)
        m = _door_row(store)
        _as(u, [_R(store), _R(m), _R(0)])
        res = _patch(client, m.id, {"width_mm": "900"})
        assert res.status_code == 200, res.text
        assert (m.width_mm, m.status, m.is_active) == (900, "pending", False)

    def test_kind_change_goes_back_to_review(self, client):
        u = _user()
        store = _store(u)
        m = _door_row(store)
        _as(u, [_R(store), _R(m), _R(0)])
        assert _patch(client, m.id, {"door_kind": "sliding"}).status_code == 200
        assert (m.door_kind, m.status) == ("sliding", "pending")

    def test_name_only_edit_keeps_it_live(self, client):
        u = _user()
        store = _store(u)
        m = _door_row(store)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"name": "Yangi nom"}).status_code == 200
        assert m.status == "approved"

    def test_a_door_cannot_become_a_window(self, client):
        u = _user()
        store = _store(u)
        m = _door_row(store)
        _as(u, [_R(store), _R(m)])
        res = _patch(client, m.id, {"category": "deraza", "window_opening": "fixed", "frame_material": "pvc", "glazing": "2"})
        assert res.status_code == 422


class TestPublicShapes:
    def test_catalogue_row_shows_size_and_kind(self):
        fields = MaterialOut.model_fields
        for f in ("width_mm", "height_mm", "door_kind", "door_use", "window_opening", "frame_material", "glazing"):
            assert f in fields, f

    def test_an_opening_keeps_its_shop_pick(self):
        mid = "0b8f7c52-2d63-4d2b-9a4b-2a4f5e1c9d10"
        el = WallElement(type="eshik", width=0.8, height=2.0, shop_material_id=mid,
                         shop_photo_url="https://andozaai.uz/media/materials/x.webp")
        dumped = el.model_dump()
        assert dumped["shop_material_id"] == mid
        assert dumped["shop_photo_url"].endswith("x.webp")
        assert WallElement(type="deraza", width=1.2, height=1.4).model_dump().get("shop_material_id") is None
