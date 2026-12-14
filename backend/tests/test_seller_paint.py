"""A shop's own wall paint («bo'yoq», seller catalogue step 1, 2026-12-14).

What these pin: a paint is sold by the can (unit dona, the price is the can's price, the can
holds pack_qty litres or kilograms); it needs a colour, a finish (matte|satin|glossy) and the can
size; coverage is optional for a litre can and required for a kilogram one (the estimate's norm
is per litre); the photo is optional; brand is kept; fields of tile and board are refused; a
paint cannot become a tile; a colour or can change on an approved paint sends it back to review.
"""
from __future__ import annotations

import io
from unittest.mock import AsyncMock, patch

from app.services.seller_kinds import SELLER_KINDS, seller_kind
from tests.test_seller import JPEG, _R, _store, _user
from tests.test_seller_materials import URL, UPLOAD, _as, _patch, _row, client  # noqa: F401

PAINT = {"category": "boyoq", "name": "Interyer oq", "price_uzs": "99000", "color_hex": "#f5f0e8",
         "finish": "matte", "pack_qty": "2.5", "pack_unit": "litr", "brand": "Polisan"}


def _post_paint(client, form, photo=False):
    files = {"file": ("p.jpg", io.BytesIO(JPEG), "image/jpeg")} if photo else None
    return client.post(URL, data=form, files=files)


class TestCreatePaint:
    def test_paint_without_photo_is_a_pending_can(self, client):
        u = _user()
        store = _store(u)
        db = _as(u, [_R(store), _R(0)])
        res = _post_paint(client, PAINT)
        assert res.status_code == 201, res.text
        m = db.add.call_args.args[0]
        assert (m.category, m.unit, m.price_uzs, m.status, m.is_active) == ("boyoq", "dona", 99000, "pending", False)
        assert (m.color_hex, m.finish, float(m.pack_qty), m.pack_unit, m.brand) == ("#F5F0E8", "matte", 2.5, "litr", "Polisan")
        assert m.coverage_m2 is None and m.image_url is None and m.texture_key is None
        assert m.smeta_key is None and m.surface is None and m.tile_w_mm is None
        body = res.json()
        assert body["color_hex"] == "#F5F0E8" and body["pack_qty"] == 2.5 and body["pack_unit"] == "litr"
        assert body["brand"] == "Polisan" and body["image_url"] is None

    def test_paint_with_photo(self, client):
        u = _user()
        db = _as(u, [_R(_store(u)), _R(0)])
        with patch(UPLOAD, new=AsyncMock(return_value="materials/x.webp")):
            assert _post_paint(client, PAINT, photo=True).status_code == 201
        assert db.add.call_args.args[0].texture_key.startswith("materials/")

    def test_finish_sets_roughness(self, client):
        for finish, rough in (("matte", 0.85), ("satin", 0.5), ("glossy", 0.2)):
            u = _user()
            db = _as(u, [_R(_store(u)), _R(0)])
            assert _post_paint(client, {**PAINT, "finish": finish}).status_code == 201, finish
            assert float(db.add.call_args.args[0].pbr_roughness) == rough

    def test_kg_can_needs_coverage(self, client):
        u = _user()
        _as(u, [_R(_store(u)), _R(0)])
        assert _post_paint(client, {**PAINT, "pack_qty": "14", "pack_unit": "kg"}).status_code == 422
        u = _user()
        db = _as(u, [_R(_store(u)), _R(0)])
        res = _post_paint(client, {**PAINT, "pack_qty": "14", "pack_unit": "kg", "coverage_m2": "6"})
        assert res.status_code == 201, res.text
        m = db.add.call_args.args[0]
        assert (m.pack_unit, float(m.coverage_m2)) == ("kg", 6.0)

    def test_paint_refuses_bad_fields(self, client):
        bad = [
            {"color_hex": "white"}, {"color_hex": None}, {"finish": "shiny"}, {"finish": None},
            {"pack_qty": "0"}, {"pack_qty": "500"}, {"pack_qty": None}, {"pack_unit": "m"},
            {"coverage_m2": "0"}, {"coverage_m2": "100"}, {"surface": "pol"}, {"tile_w_mm": "600"},
            {"thickness_mm": "8"}, {"brand": "x" * 81},
        ]
        for change in bad:
            u = _user()
            _as(u, [_R(_store(u)), _R(0)])
            form = {k: v for k, v in {**PAINT, **change}.items() if v is not None}
            assert _post_paint(client, form).status_code == 422, change

    def test_tile_still_needs_a_photo(self, client):
        u = _user()
        _as(u, [_R(_store(u)), _R(0)])
        tile = {"category": "plitka", "name": "K", "price_uzs": "150000", "finish": "glossy",
                "tile_w_mm": "600", "tile_h_mm": "600", "surface": "pol"}
        assert client.post(URL, data=tile).status_code == 422

    def test_tile_refuses_paint_fields(self, client):
        u = _user()
        _as(u, [_R(_store(u)), _R(0)])
        tile = {"category": "plitka", "name": "K", "price_uzs": "150000", "finish": "glossy",
                "tile_w_mm": "600", "tile_h_mm": "600", "surface": "pol", "color_hex": "#FFFFFF"}
        res = client.post(URL, data=tile, files={"file": ("p.jpg", io.BytesIO(JPEG), "image/jpeg")})
        assert res.status_code == 422


def _paint_row(store, u, **kw):
    return _row(store, uploaded_by=u.id, category="boyoq", unit="dona", price_uzs=99000, finish="matte",
                tile_w_mm=None, tile_h_mm=None, surface=None, color_hex="#F5F0E8", pack_qty=2.5,
                pack_unit="litr", coverage_m2=None, brand="Polisan", pbr_roughness=0.85,
                image_url=None, texture_key=None, **kw)


class TestEditPaint:
    def test_colour_change_on_approved_goes_pending(self, client):
        u = _user()
        store = _store(u)
        m = _paint_row(store, u)
        _as(u, [_R(store), _R(m), _R(0)])
        res = _patch(client, m.id, {"color_hex": "#112233"})
        assert res.status_code == 200, res.text
        assert (m.color_hex, m.status, m.is_active) == ("#112233", "pending", False)

    def test_same_can_resent_is_no_change(self, client):
        u = _user()
        store = _store(u)
        m = _paint_row(store, u)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"pack_qty": "2.5", "color_hex": "#f5f0e8", "name": "Yangi"}).status_code == 200
        assert (m.status, m.name_uz) == ("approved", "Yangi")

    def test_paint_cannot_become_a_tile(self, client):
        u = _user()
        store = _store(u)
        m = _paint_row(store, u)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"category": "plitka"}).status_code == 422

    def test_brand_cleared_with_empty_string(self, client):
        u = _user()
        store = _store(u)
        m = _paint_row(store, u)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"brand": ""}).status_code == 200
        assert m.brand is None and m.status == "approved"


class TestRegistry:
    def test_every_kind_names_a_material_category_and_unit(self):
        from app.models.material import MaterialCategory, MaterialUnit
        for name, kind in SELLER_KINDS.items():
            assert kind.category in MaterialCategory.enums, name
            assert kind.unit in MaterialUnit.enums, name

    def test_paint_is_picked_by_hand(self):
        k = seller_kind("boyoq")
        assert k.smeta_key is None and k.estimate_key == "finish:boyoq" and not k.photo_required

    def test_fixed_smeta_keys_fit_the_engine(self):
        from app.services.smeta_keys import ALL_SMETA_KEYS
        for name, kind in SELLER_KINDS.items():
            if kind.smeta_key is not None:
                assert kind.smeta_key in ALL_SMETA_KEYS, name

    def test_unknown_kind(self):
        assert seller_kind("oboy") is None


def test_public_material_out_carries_brand_and_coverage():
    from app.models.material import Material
    from app.schemas.material import MaterialOut
    import uuid as _uuid
    m = Material(id=_uuid.uuid4(), store_id=_uuid.uuid4(), category="boyoq", name_uz="Oq", unit="dona",
                 price_uzs=99000, color_hex="#FFFFFF", texture_key=None, pbr_roughness=0.85, pack_qty=14,
                 pack_unit="kg", coverage_m2=6, brand="Polisan")
    out = MaterialOut.model_validate(m)
    assert (out.brand, out.coverage_m2, out.pack_qty, out.pack_unit) == ("Polisan", 6.0, 14.0, "kg")
