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


AUTO_SELLER = "app.routers.seller.auto_flatten_after_commit"
AUTO_ADMIN = "app.routers.wallpapers.auto_flatten_after_commit"
_JPEG = b"\xff\xd8\xff" + b"0" * 64


class TestAutoFlatten:
    """A new shop photo is queued for the background measurement (app.tasks.wallpaper_flatten),
    unless the form switched «Fotoni tekislash» on (done at once) or explicitly off."""

    URL = "/api/v1/seller/wallpapers"

    def _create(self, client, **fields):
        u = _seller_user()
        own = _store(u)
        db = _seller_as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"), patch(SWITCH_SELLER, AsyncMock()) as sw, \
                patch(AUTO_SELLER) as auto:
            res = client.post(self.URL, data={**FORM, **fields}, files={"file": ("w.jpg", io.BytesIO(_JPEG), "image/jpeg")})
        assert res.status_code == 201, res.text
        return db, sw, auto

    def test_create_without_the_field_is_queued(self, client):
        db, sw, auto = self._create(client)
        sw.assert_not_awaited()
        auto.assert_called_once()
        assert auto.call_args.args[1] is db.add.call_args.args[0]

    def test_create_with_the_switch_on_is_done_at_once_not_queued(self, client):
        _, sw, auto = self._create(client, flattened="true")
        sw.assert_awaited_once()
        auto.assert_not_called()

    def test_create_with_the_switch_explicitly_off_is_left_alone(self, client):
        _, sw, auto = self._create(client, flattened="false")
        sw.assert_not_awaited()
        auto.assert_not_called()

    def test_new_photo_on_edit_is_queued(self, client):
        u = _seller_user()
        own = _store(u)
        w = _wp(own, "pending", flattened=True, image_rev=3)
        _seller_as(u, [R(own), R(w), R(None)])
        with patch(UPLOAD, return_value="/media/x.png"), patch(AUTO_SELLER) as auto:
            res = client.patch(f"{self.URL}/{w.id}", files={"file": ("w.png", io.BytesIO(b"\x89PNG" + b"y" * 32), "image/png")})
        assert res.status_code == 200, res.text
        auto.assert_called_once()
        row = auto.call_args.args[1]
        assert row is w and row.flattened is False and row.storage_key.endswith(".png")
        assert row.image_rev == 3  # only a rewrite in place bumps it; the new photo has a new key

    def test_edit_without_a_new_photo_is_not_queued(self, client):
        u = _seller_user()
        own = _store(u)
        w = _wp(own, "pending")
        _seller_as(u, [R(own), R(w)])
        with patch(AUTO_SELLER) as auto:
            res = client.patch(f"{self.URL}/{w.id}", data={"name": "Yangi"})
        assert res.status_code == 200
        auto.assert_not_called()

    def test_new_photo_with_the_switch_off_is_left_alone(self, client):
        u = _seller_user()
        own = _store(u)
        w = _wp(own, "pending", flattened=True, image_rev=1)
        _seller_as(u, [R(own), R(w), R(None)])
        with patch(UPLOAD, return_value="/media/x.png"), patch(SWITCH_SELLER, AsyncMock()), patch(AUTO_SELLER) as auto:
            res = client.patch(
                f"{self.URL}/{w.id}", data={"flattened": "false"},
                files={"file": ("w.png", io.BytesIO(b"\x89PNG" + b"y" * 32), "image/png")},
            )
        assert res.status_code == 200, res.text
        auto.assert_not_called()

    def test_admin_upload_into_a_shop_is_queued(self, client):
        own = _store(_seller_user())
        db = _db()
        db.execute = AsyncMock(side_effect=[_Result(one=own), _Result()])
        _admin_as(_admin_user(is_admin=True), db)
        with patch("app.routers.wallpapers.upload_file", return_value="/media/wallpapers/abc.png"), \
                patch("app.routers.wallpapers.enqueue_describe_after_commit"), patch(AUTO_ADMIN) as auto:
            res = client.post(
                "/api/v1/wallpapers", data={"kind": "oboy", "store_id": str(own.id), "name": "Gul"},
                files={"file": ("oboy.png", io.BytesIO(b"\x89PNG\r\n\x1a\n" + b"0" * 64), "image/png")},
            )
        assert res.status_code == 201, res.text
        auto.assert_called_once()
        assert auto.call_args.args[1].store_id == own.id
