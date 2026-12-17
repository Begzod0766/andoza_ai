"""«Fotoni tekislash» from the wallpaper card: the admin's PATCH and the shop's own PATCH/POST.

What these pin: the switch reaches ``set_flattened`` with the asked value and the row, a picture
that cannot be evened out is a 422 that changes nothing, and the URL every list hands out carries
the picture's revision. The image work itself is pinned in test_wallpaper_photo_switch.
"""
from __future__ import annotations

import io
import uuid
from unittest.mock import AsyncMock, patch

from app.models.wallpaper import Wallpaper
from app.services.wallpaper_photo import FlattenUnavailable
from tests.test_seller import _store, _user as _seller_user
from tests.test_seller_wallpapers import FORM, R, UPLOAD, _as as _seller_as, _wp, client  # noqa: F401
from tests.test_wallpapers import _Result, _as as _admin_as, _db, _user as _admin_user

SWITCH_ADMIN = "app.routers.wallpapers.set_flattened"
SWITCH_SELLER = "app.routers.seller.set_flattened"


def _admin_row(**kw) -> Wallpaper:
    w = Wallpaper(
        id=uuid.uuid4(), status="approved", name="Asl oboy", storage_key="wallpapers/a.jpg",
        content_type="image/jpeg", size_bytes=10, sha256="h", flattened=False, image_rev=0,
    )
    w.store = None
    for k, v in kw.items():
        setattr(w, k, v)
    return w


class TestAdmin:
    def test_switch_on(self, client):
        w = _admin_row()
        _admin_as(_admin_user(is_admin=True), _db(_Result(one=w)))

        async def flip(row, on):
            row.flattened, row.image_rev = on, row.image_rev + 1

        with patch(SWITCH_ADMIN, AsyncMock(side_effect=flip)) as sw:
            res = client.patch(f"/api/v1/wallpapers/{w.id}", json={"flattened": True})
        assert res.status_code == 200, res.text
        sw.assert_awaited_once_with(w, True)
        body = res.json()
        assert body["flattened"] is True
        assert body["url"].endswith("/media/wallpapers/a.jpg?v=1")

    def test_other_fields_leave_the_picture_alone(self, client):
        w = _admin_row()
        _admin_as(_admin_user(is_admin=True), _db(_Result(one=w)))
        with patch(SWITCH_ADMIN, AsyncMock()) as sw:
            res = client.patch(f"/api/v1/wallpapers/{w.id}", json={"price_uzs": 1000})
        assert res.status_code == 200
        sw.assert_not_awaited()
        assert res.json()["url"].endswith("/media/wallpapers/a.jpg")

    def test_unavailable_is_422(self, client):
        w = _admin_row()
        _admin_as(_admin_user(is_admin=True), _db(_Result(one=w)))
        with patch(SWITCH_ADMIN, AsyncMock(side_effect=FlattenUnavailable("x"))):
            res = client.patch(f"/api/v1/wallpapers/{w.id}", json={"flattened": True, "name": "Yangi"})
        assert res.status_code == 422
        assert w.name == "Asl oboy"


class TestSeller:
    URL = "/api/v1/seller/wallpapers"

    def test_patch_switch(self, client):
        u = _seller_user()
        own = _store(u)
        w = _wp(own, flattened=False, image_rev=0)
        _seller_as(u, [R(own), R(w)])
        with patch(SWITCH_SELLER, AsyncMock()) as sw:
            res = client.patch(f"{self.URL}/{w.id}", data={"flattened": "true"})
        assert res.status_code == 200, res.text
        sw.assert_awaited_once_with(w, True)

    def test_patch_without_the_field_does_not_switch(self, client):
        u = _seller_user()
        own = _store(u)
        w = _wp(own, flattened=True, image_rev=1)
        _seller_as(u, [R(own), R(w)])
        with patch(SWITCH_SELLER, AsyncMock()) as sw:
            res = client.patch(f"{self.URL}/{w.id}", data={"name": "Yangi"})
        assert res.status_code == 200
        sw.assert_not_awaited()
        assert res.json()["flattened"] is True

    def test_patch_unavailable_is_422(self, client):
        u = _seller_user()
        own = _store(u)
        w = _wp(own, flattened=False, image_rev=0)
        _seller_as(u, [R(own), R(w)])
        with patch(SWITCH_SELLER, AsyncMock(side_effect=FlattenUnavailable("x"))):
            res = client.patch(f"{self.URL}/{w.id}", data={"flattened": "true"})
        assert res.status_code == 422

    def test_create_with_the_switch_on(self, client):
        u = _seller_user()
        own = _store(u)
        db = _seller_as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"), patch(SWITCH_SELLER, AsyncMock()) as sw:
            res = client.post(
                self.URL, data={**FORM, "flattened": "true"},
                files={"file": ("w.jpg", io.BytesIO(b"\xff\xd8\xff" + b"0" * 64), "image/jpeg")},
            )
        assert res.status_code == 201, res.text
        sw.assert_awaited_once()
        assert sw.await_args.args[0] is db.add.call_args.args[0] and sw.await_args.args[1] is True
