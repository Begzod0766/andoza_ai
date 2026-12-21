"""A shop owner's own wallpapers: added pending, edited, removed.

What these pin: everything acts on the caller's own approved shop and nothing else
(a foreign id is a plain 404, an unapproved shop is a 403), a new oboy starts
pending, a duplicate image is a 409 that never touches the other row, the pending
queue is capped, and removing an approved oboy hides it instead of deleting it.
Storage and the DB session are stubbed.
"""
from __future__ import annotations

import io
import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

from sqlalchemy.exc import IntegrityError

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models.wallpaper import Wallpaper
from tests.test_seller import JPEG, _R, _store, _user
from tests.test_seller import _as as _seller_as


class R(_R):
    def first(self):
        return self._one


URL = "/api/v1/seller/wallpapers"
PNG = b"\x89PNG" + b"y" * 32
UPLOAD = "app.routers.seller.upload_file"
FORM = {"name": "Gul", "price_uzs": "50000", "width_cm": "53", "total_length_m": "10"}


def _wp(store, status="approved", **kw):
    w = Wallpaper(
        id=uuid.uuid4(), name="Eski", kind="oboy", store_id=store.id if store else None,
        price_uzs=40000, width_cm=53, total_length_m=10, storage_key="wallpapers/old.jpg",
        content_type="image/jpeg", size_bytes=10, sha256="a" * 64, status=status,
        moderation_note="Rasm xira" if status == "rejected" else None,
        created_at=datetime.now(timezone.utc),
    )
    for k, v in kw.items():
        setattr(w, k, v)
    return w


def _as(user, results):
    db = _seller_as(user, results)

    async def _refresh(obj, attribute_names=None):
        # What the database fills in on insert.
        if getattr(obj, "id", None) is None:
            obj.id = uuid.uuid4()
        if getattr(obj, "created_at", None) is None:
            obj.created_at = datetime.now(timezone.utc)

    db.refresh = AsyncMock(side_effect=_refresh)
    return db


@pytest.fixture
def client():
    yield TestClient(app)
    app.dependency_overrides.clear()


def _post(client, data=JPEG, ctype="image/jpeg", **fields):
    return client.post(URL, data={**FORM, **fields}, files={"file": ("w.jpg", io.BytesIO(data), ctype)})


def _patch(client, wid, data=None, **fields):
    files = {"file": ("w.png", io.BytesIO(data), "image/png")} if data is not None else None
    return client.patch(f"{URL}/{wid}", data=fields, files=files)


def _sql(call) -> str:
    return str(call.args[0].compile(compile_kwargs={"literal_binds": True})).replace("\n", " ")


class TestCreate:
    def test_create_is_pending_in_own_store(self, client):
        u = _user()
        own = _store(u)
        db = _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"):
            res = _post(client)
        assert res.status_code == 201, res.text
        w = db.add.call_args.args[0]
        assert (w.status, w.kind, w.store_id, w.uploaded_by) == ("pending", "oboy", own.id, u.id)
        assert w.storage_key.startswith("wallpapers/") and w.storage_key.endswith(".jpg")
        body = res.json()
        assert body["status"] == "pending" and body["store_id"] == str(own.id)
        assert (body["price_uzs"], body["width_cm"], body["total_length_m"]) == (50000, 53.0, 10.0)
        dup, count = _sql(db.execute.call_args_list[1]), _sql(db.execute.call_args_list[2])
        assert "wallpapers.kind = 'oboy'" in dup and "wallpapers.sha256 = " in dup
        assert f"wallpapers.store_id = '{own.id.hex}'" in count and "wallpapers.status = 'pending'" in count

    def test_concurrent_duplicate_at_flush_is_409(self, client):
        u = _user()
        db = _as(u, [R(_store(u)), R(None), R(0)])
        db.flush.side_effect = IntegrityError("insert", {}, Exception("uq_wallpapers_sha256_kind"))
        with patch(UPLOAD, return_value="/media/x.jpg"):
            res = _post(client)
        assert res.status_code == 409
        assert res.json()["detail"] == "Bu rasm kutubxonada allaqachon bor"
        db.rollback.assert_awaited()

    def test_create_requires_approved_store(self, client):
        u = _user()
        db = _as(u, [R(_store(u, "pending"))])
        assert _post(client).status_code == 403
        db.add.assert_not_called()

    def test_create_validates_ranges(self, client):
        u = _user()
        for bad in ({"price_uzs": "0"}, {"width_cm": "20"}, {"total_length_m": "60"}, {"name": ""}):
            db = _as(u, [R(_store(u)), R(None), R(0)])
            assert _post(client, **bad).status_code == 422, bad
            db.add.assert_not_called()

    def test_duplicate_own_image_409_edit_hint(self, client):
        u = _user()
        own = _store(u)
        existing = _wp(own)
        db = _as(u, [R(own), R(existing)])
        res = _post(client)
        assert res.status_code == 409
        assert res.json()["detail"] == "Bu oboy ro'yxatingizda bor, uni tahrirlang"
        db.add.assert_not_called()

    def test_duplicate_foreign_image_409(self, client):
        u = _user()
        foreign = _wp(_store(_user()), name="Begona", price_uzs=1)
        db = _as(u, [R(_store(u)), R(foreign)])
        res = _post(client)
        assert res.status_code == 409
        assert res.json()["detail"] == "Bu rasm kutubxonada allaqachon bor"
        assert (foreign.name, foreign.price_uzs, foreign.status) == ("Begona", 1, "approved")
        db.add.assert_not_called()

    def test_pending_cap_429(self, client):
        u = _user()
        db = _as(u, [R(_store(u)), R(None), R(50)])
        res = _post(client)
        assert res.status_code == 429
        assert res.json()["detail"] == "Tekshiruvni kutayotgan oboylar juda ko'p (50)"
        db.add.assert_not_called()

    def test_non_image_is_415(self, client):
        u = _user()
        _as(u, [R(_store(u))])
        assert _post(client, data=b"x", ctype="text/plain").status_code == 415


class TestList:
    def test_list_only_own_store(self, client):
        u = _user()
        own = _store(u)
        db = _as(u, [R(own), R(many=[_wp(own, "pending"), _wp(own, "rejected")])])
        res = client.get(URL)
        assert f"wallpapers.store_id = '{own.id.hex}'" in _sql(db.execute.call_args_list[1])
        assert res.status_code == 200
        assert [r["status"] for r in res.json()] == ["pending", "rejected"]
        assert {r["store_id"] for r in res.json()} == {str(own.id)}


class TestEdit:
    def test_patch_foreign_404(self, client):
        u = _user()
        foreign = _wp(_store(_user()))
        _as(u, [R(_store(u)), R(foreign)])
        assert _patch(client, foreign.id, name="Hack").status_code == 404
        assert foreign.name == "Eski"

    def test_patch_missing_404(self, client):
        u = _user()
        _as(u, [R(_store(u)), R(None)])
        assert _patch(client, uuid.uuid4(), name="X").status_code == 404

    def test_patch_requires_approved_store(self, client):
        u = _user()
        _as(u, [R(_store(u, "rejected"))])
        assert _patch(client, uuid.uuid4(), name="X").status_code == 403

    def test_patch_rejected_resubmits(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "rejected")
        _as(u, [R(own), R(w), R(3)])
        res = _patch(client, w.id, name="Yangi")
        assert res.status_code == 200, res.text
        assert (w.name, w.status, w.moderation_note) == ("Yangi", "pending", None)

    def test_patch_approved_name_price_stays_approved(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own)
        _as(u, [R(own), R(w)])
        res = _patch(client, w.id, name="Yangi", price_uzs="60000")
        assert res.status_code == 200, res.text
        assert (w.name, w.price_uzs, w.status) == ("Yangi", 60000, "approved")

    def test_patch_validates_ranges(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own)
        _as(u, [R(own), R(w)])
        assert _patch(client, w.id, width_cm="200").status_code == 422
        assert w.width_cm == 53

    def test_patch_file_on_approved_409(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own)
        _as(u, [R(own), R(w)])
        with patch(UPLOAD) as up:
            res = _patch(client, w.id, data=PNG)
        assert res.status_code == 409
        up.assert_not_called()
        assert w.storage_key == "wallpapers/old.jpg"

    def test_patch_file_on_pending_replaces(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "pending")
        _as(u, [R(own), R(w), R(None)])
        with patch(UPLOAD, return_value="/media/x.png"):
            res = _patch(client, w.id, data=PNG)
        assert res.status_code == 200, res.text
        assert w.storage_key != "wallpapers/old.jpg" and w.storage_key.endswith(".png")
        assert w.sha256 != "a" * 64 and w.content_type == "image/png" and w.size_bytes == len(PNG)
        assert w.status == "pending"

    def test_patch_file_duplicate_409(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "pending")
        other = _wp(_store(_user()), name="Begona")
        _as(u, [R(own), R(w), R(other)])
        with patch(UPLOAD) as up:
            res = _patch(client, w.id, data=PNG)
        assert res.status_code == 409
        up.assert_not_called()
        assert w.storage_key == "wallpapers/old.jpg" and other.name == "Begona"


class TestDelete:
    def test_delete_foreign_404(self, client):
        u = _user()
        foreign = _wp(_store(_user()))
        db = _as(u, [R(_store(u)), R(foreign)])
        assert client.delete(f"{URL}/{foreign.id}").status_code == 404
        db.delete.assert_not_called()
        assert foreign.status == "approved"

    def test_delete_pending_removes_row(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "pending")
        db = _as(u, [R(own), R(w)])
        assert client.delete(f"{URL}/{w.id}").status_code == 204
        db.delete.assert_awaited_once_with(w)

    def test_delete_rejected_removes_row(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "rejected")
        db = _as(u, [R(own), R(w)])
        assert client.delete(f"{URL}/{w.id}").status_code == 204
        db.delete.assert_awaited_once_with(w)

    def test_delete_approved_hides(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own)
        db = _as(u, [R(own), R(w)])
        assert client.delete(f"{URL}/{w.id}").status_code == 204
        db.delete.assert_not_called()
        assert (w.status, w.moderation_note) == ("rejected", "Do'kon olib tashladi")


class TestShopHidden:
    """A row the shop itself removed keeps old rooms priced: nothing the seller
    does may delete it, swap its image or send it back to review."""

    def _hidden(self, own):
        return _wp(own, "rejected", moderation_note="Do'kon olib tashladi")

    def test_delete_hidden_is_noop(self, client):
        u = _user()
        own = _store(u)
        w = self._hidden(own)
        db = _as(u, [R(own), R(w)])
        assert client.delete(f"{URL}/{w.id}").status_code == 204
        db.delete.assert_not_called()
        assert (w.status, w.moderation_note) == ("rejected", "Do'kon olib tashladi")

    def test_patch_file_on_hidden_409(self, client):
        u = _user()
        own = _store(u)
        w = self._hidden(own)
        _as(u, [R(own), R(w)])
        with patch(UPLOAD) as up:
            res = _patch(client, w.id, data=PNG)
        assert res.status_code == 409
        up.assert_not_called()
        assert w.storage_key == "wallpapers/old.jpg"

    def test_patch_hidden_unhides_to_approved(self, client):
        u = _user()
        own = _store(u)
        w = self._hidden(own)
        db = _as(u, [R(own), R(w)])  # no cap count: it was approved before
        res = _patch(client, w.id, name="Yangi")
        assert res.status_code == 200, res.text
        assert (w.name, w.status, w.moderation_note, w.storage_key) == ("Yangi", "approved", None, "wallpapers/old.jpg")
        assert db.execute.await_count == 2


def _real_jpeg() -> bytes:
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (64, 48), (180, 150, 120)).save(buf, "JPEG")
    return buf.getvalue()


class TestClean:
    """POST /seller/wallpapers/clean: answers the cleaned picture, stores nothing."""

    def test_answers_cleaned_jpeg_and_stores_nothing(self, client):
        u = _user()
        db = _as(u, [R(_store(u))])
        with patch(UPLOAD) as up:
            res = client.post(f"{URL}/clean", files={"file": ("w.jpg", io.BytesIO(_real_jpeg()), "image/jpeg")})
        assert res.status_code == 200, res.text
        assert res.headers["content-type"] == "image/jpeg"
        assert res.content[:3] == b"\xff\xd8\xff"
        up.assert_not_called()
        db.add.assert_not_called()

    def test_requires_approved_store(self, client):
        u = _user()
        _as(u, [R(_store(u, "pending"))])
        res = client.post(f"{URL}/clean", files={"file": ("w.jpg", io.BytesIO(_real_jpeg()), "image/jpeg")})
        assert res.status_code == 403

    def test_non_image_is_415(self, client):
        u = _user()
        _as(u, [R(_store(u))])
        res = client.post(f"{URL}/clean", files={"file": ("w.txt", io.BytesIO(b"x"), "text/plain")})
        assert res.status_code == 415

    def test_unreadable_image_is_422(self, client):
        u = _user()
        _as(u, [R(_store(u))])
        res = client.post(f"{URL}/clean", files={"file": ("w.jpg", io.BytesIO(JPEG), "image/jpeg")})
        assert res.status_code == 422


class TestOriginal:
    """The uncleaned photo the seller started from is kept beside the chosen one."""

    def test_create_stores_original(self, client):
        u = _user()
        db = _as(u, [R(_store(u)), R(None), R(0)])
        with patch(UPLOAD, side_effect=lambda data, key, content_type: f"/media/{key}") as up:
            res = client.post(URL, data=FORM, files={
                "file": ("w.jpg", io.BytesIO(JPEG), "image/jpeg"),
                "original": ("o.jpg", io.BytesIO(JPEG + b"o"), "image/jpeg"),
            })
        assert res.status_code == 201, res.text
        assert up.call_count == 2
        w = db.add.call_args.args[0]
        assert w.original_storage_key.startswith("wallpapers/originals/")
        assert w.storage_key.startswith("wallpapers/") and "originals" not in w.storage_key
        assert res.json()["original_url"].endswith(w.original_storage_key)

    def test_the_drawn_image_is_optimized_and_the_original_kept_as_sent(self, client):
        from tests.test_wallpaper_optimize import _photo

        big = _photo(3000, 1500)
        u = _user()
        db = _as(u, [R(_store(u)), R(None), R(0)])
        # The suggestion is pinned at 1: only the stored forms are under test here.
        with patch(UPLOAD, side_effect=lambda data, key, content_type: f"/media/{key}") as up, _measure(1.0):
            res = client.post(URL, data=FORM, files={
                "file": ("w.png", io.BytesIO(big), "image/png"),
                "original": ("o.png", io.BytesIO(big + b"o"), "image/png"),
            })
        assert res.status_code == 201, res.text
        stored = {c.args[1]: (c.args[0], c.kwargs["content_type"]) for c in up.call_args_list}
        w = db.add.call_args.args[0]
        assert w.storage_key.endswith(".jpg") and stored[w.storage_key][1] == "image/jpeg"
        assert len(stored[w.storage_key][0]) < len(big) / 4
        assert w.original_storage_key.endswith(".png") and stored[w.original_storage_key][0] == big + b"o"

    def test_create_without_original(self, client):
        u = _user()
        db = _as(u, [R(_store(u)), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"):
            res = _post(client)
        assert res.status_code == 201
        assert db.add.call_args.args[0].original_storage_key is None
        assert res.json()["original_url"] is None

    def test_original_must_be_an_image(self, client):
        u = _user()
        db = _as(u, [R(_store(u)), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"):
            res = client.post(URL, data=FORM, files={
                "file": ("w.jpg", io.BytesIO(JPEG), "image/jpeg"),
                "original": ("o.txt", io.BytesIO(b"x"), "text/plain"),
            })
        assert res.status_code == 415
        db.add.assert_not_called()

    def test_patch_new_photo_with_original(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "pending")
        _as(u, [R(own), R(w), R(None)])
        with patch(UPLOAD, side_effect=lambda data, key, content_type: f"/media/{key}"):
            res = client.patch(f"{URL}/{w.id}", files={
                "file": ("w.png", io.BytesIO(PNG), "image/png"),
                "original": ("o.jpg", io.BytesIO(JPEG), "image/jpeg"),
            })
        assert res.status_code == 200, res.text
        assert w.original_storage_key.startswith("wallpapers/originals/")

    def test_patch_new_photo_without_original_clears_it(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "pending", original_storage_key="wallpapers/originals/old.jpg")
        _as(u, [R(own), R(w), R(None)])
        with patch(UPLOAD, return_value="/media/x.png"):
            res = _patch(client, w.id, data=PNG)
        assert res.status_code == 200, res.text
        assert w.original_storage_key is None

    def test_patch_original_alone_is_422(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "pending")
        _as(u, [R(own), R(w)])
        res = client.patch(f"{URL}/{w.id}", files={"original": ("o.jpg", io.BytesIO(JPEG), "image/jpeg")})
        assert res.status_code == 422


class TestRapport:
    """The pattern's repeat height (rapport, cm): optional, kept and returned (2026-12-13)."""

    def test_create_with_rapport(self, client):
        u = _user()
        db = _as(u, [R(_store(u)), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"):
            res = _post(client, rapport_cm="64")
        assert res.status_code == 201, res.text
        assert db.add.call_args.args[0].rapport_cm == 64
        assert res.json()["rapport_cm"] == 64.0

    def test_create_without_rapport_is_null(self, client):
        u = _user()
        _as(u, [R(_store(u)), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"):
            res = _post(client)
        assert res.status_code == 201, res.text
        assert res.json()["rapport_cm"] is None

    @pytest.mark.parametrize("bad", ["0", "-5", "250"])
    def test_create_rejects_a_nonsense_rapport(self, client, bad):
        u = _user()
        _as(u, [R(_store(u)), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"):
            assert _post(client, rapport_cm=bad).status_code == 422

    def test_patch_sets_and_clears_rapport(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own)
        _as(u, [R(own), R(w)])
        assert _patch(client, w.id, rapport_cm="53").status_code == 200
        assert (w.rapport_cm, w.status) == (53, "approved")
        _as(u, [R(own), R(w)])
        res = _patch(client, w.id, rapport_cm="0")
        assert res.status_code == 200, res.text
        assert w.rapport_cm is None and res.json()["rapport_cm"] is None


TONE = "app.routers.seller.set_brightness"
DESCRIBE = "app.routers.seller.enqueue_describe_after_commit"
AUTO = "app.routers.seller.auto_flatten_after_commit"


class TestBrightness:
    """The shop's brightness slider (spec 2026-12-19-wallpaper-brightness): 0.6–1.8, applied on
    the server; a tone-only edit of a live oboy keeps it live (the picture itself is the same)."""

    def test_create_with_brightness(self, client):
        u = _user()
        own = _store(u)
        db = _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"), patch(TONE, AsyncMock()) as tone, patch(AUTO):
            res = _post(client, brightness="1.5")
        assert res.status_code == 201, res.text
        tone.assert_awaited_once()
        assert tone.await_args.args[0] is db.add.call_args.args[0] and tone.await_args.args[1] == 1.5

    def test_create_without_brightness_does_not_tone(self, client):
        u = _user()
        own = _store(u)
        _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"), patch(TONE, AsyncMock()) as tone, patch(AUTO):
            res = _post(client)
        assert res.status_code == 201, res.text
        tone.assert_not_awaited()
        assert res.json()["brightness"] == 1.0 and res.json()["brightness_base_url"] is None

    @pytest.mark.parametrize("bad", ["0.59", "1.81", "0", "abc"])
    def test_create_rejects_out_of_range(self, client, bad):
        u = _user()
        own = _store(u)
        _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD) as up, patch(TONE, AsyncMock()) as tone:
            res = _post(client, brightness=bad)
        assert res.status_code == 422
        up.assert_not_called()
        tone.assert_not_awaited()

    def test_patch_brightness_on_approved_stays_approved_and_is_described_again(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, brightness=1.0, image_rev=0)
        _as(u, [R(own), R(w)])

        async def _tone(row, b):
            row.brightness, row.image_rev = b, row.image_rev + 1

        with patch(TONE, AsyncMock(side_effect=_tone)) as tone, patch(DESCRIBE) as describe:
            res = _patch(client, w.id, brightness="1.4")
        assert res.status_code == 200, res.text
        tone.assert_awaited_once_with(w, 1.4)
        assert (w.status, w.moderation_note) == ("approved", None)
        describe.assert_called_once()
        body = res.json()
        assert body["brightness"] == 1.4 and body["status"] == "approved"
        assert body["url"].endswith("/wallpapers/old.jpg?v=1")
        assert body["brightness_base_url"].endswith("/wallpapers/pre-tone/old.jpg?v=1")

    def test_patch_out_of_range_is_422(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own)
        _as(u, [R(own), R(w)])
        with patch(TONE, AsyncMock()) as tone:
            assert _patch(client, w.id, brightness="2").status_code == 422
        tone.assert_not_awaited()

    def test_patch_unreadable_is_422(self, client):
        from app.services.wallpaper_photo import FlattenUnavailable

        u = _user()
        own = _store(u)
        w = _wp(own)
        _as(u, [R(own), R(w)])
        with patch(TONE, AsyncMock(side_effect=FlattenUnavailable("x"))):
            assert _patch(client, w.id, brightness="1.3").status_code == 422

    def test_patch_without_brightness_does_not_tone(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, brightness=1.3)
        _as(u, [R(own), R(w)])
        with patch(TONE, AsyncMock()) as tone:
            res = _patch(client, w.id, name="Yangi")
        assert res.status_code == 200
        tone.assert_not_awaited()
        assert res.json()["brightness"] == 1.3

    def test_a_new_photo_starts_at_one(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "pending", brightness=1.3)
        _as(u, [R(own), R(w), R(None)])
        with patch(UPLOAD, return_value="/media/x.png"), patch(TONE, AsyncMock()) as tone, patch(AUTO):
            res = _patch(client, w.id, data=PNG)
        assert res.status_code == 200, res.text
        tone.assert_not_awaited()
        assert w.brightness == 1.0

    def test_a_new_photo_with_brightness(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "pending", brightness=1.3)
        _as(u, [R(own), R(w), R(None)])
        seen = []

        async def _tone(row, b):
            seen.append((row.storage_key, row.brightness, b))

        with patch(UPLOAD, return_value="/media/x.png"), patch(TONE, AsyncMock(side_effect=_tone)), patch(AUTO):
            res = _patch(client, w.id, data=PNG, brightness="1.2")
        assert res.status_code == 200, res.text
        assert len(seen) == 1 and seen[0][0].endswith(".png") and seen[0][1:] == (1.0, 1.2)


MEASURE = "app.routers.seller.measured_auto"
BASE_AUTO = "app.routers.seller._base_auto"
SUGGEST = "app.routers.seller.suggest_brightness"


def _measure(value):
    return patch(MEASURE, AsyncMock(return_value=value))


class TestAutoBrightness:
    """The server's own brightness suggestion (spec 2026-12-20-wallpaper-auto-brightness): applied
    when the shop sends none with a new photo; a value the shop sends wins; old rows keep theirs."""

    def test_create_without_brightness_applies_the_suggestion(self, client):
        u = _user()
        own = _store(u)
        db = _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"), _measure(1.55), \
             patch(TONE, AsyncMock()) as tone, patch(AUTO):
            res = _post(client)
        assert res.status_code == 201, res.text
        w = db.add.call_args.args[0]
        tone.assert_awaited_once_with(w, 1.55)
        assert (w.brightness_auto, w.brightness_is_auto) == (1.55, True)
        body = res.json()
        assert body["brightness_auto"] == 1.55 and body["brightness_is_auto"] is True

    def test_create_with_a_suggestion_of_one_writes_nothing(self, client):
        u = _user()
        own = _store(u)
        db = _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"), _measure(1.0), \
             patch(TONE, AsyncMock()) as tone, patch(AUTO):
            res = _post(client)
        assert res.status_code == 201, res.text
        tone.assert_not_awaited()
        w = db.add.call_args.args[0]
        assert (w.brightness_auto, w.brightness_is_auto) == (1.0, True)

    def test_create_with_brightness_wins_over_the_suggestion(self, client):
        u = _user()
        own = _store(u)
        db = _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"), _measure(1.55), \
             patch(TONE, AsyncMock()) as tone, patch(AUTO):
            res = _post(client, brightness="1.2")
        assert res.status_code == 201, res.text
        w = db.add.call_args.args[0]
        tone.assert_awaited_once_with(w, 1.2)
        assert (w.brightness_auto, w.brightness_is_auto) == (1.55, False)
        assert res.json()["brightness_is_auto"] is False

    def test_create_sending_the_suggested_value_counts_as_auto(self, client):
        u = _user()
        own = _store(u)
        db = _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"), _measure(1.55), \
             patch(TONE, AsyncMock()), patch(AUTO):
            assert _post(client, brightness="1.55").status_code == 201
        assert db.add.call_args.args[0].brightness_is_auto is True

    def test_create_unreadable_photo_keeps_one(self, client):
        u = _user()
        own = _store(u)
        db = _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"), _measure(None), \
             patch(TONE, AsyncMock()) as tone, patch(AUTO):
            res = _post(client)
        assert res.status_code == 201, res.text
        tone.assert_not_awaited()
        w = db.add.call_args.args[0]
        assert (w.brightness_auto, w.brightness_is_auto) == (None, False)
        assert res.json()["brightness_auto"] is None

    def test_create_flattened_measures_the_evened_out_base(self, client):
        u = _user()
        own = _store(u)
        db = _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"), _measure(0.9) as raw, \
             patch("app.routers.seller.set_flattened", AsyncMock()), \
             patch(BASE_AUTO, AsyncMock(return_value=1.3)), patch(TONE, AsyncMock()) as tone:
            res = _post(client, flattened="true")
        assert res.status_code == 201, res.text
        raw.assert_not_awaited()
        w = db.add.call_args.args[0]
        tone.assert_awaited_once_with(w, 1.3)
        assert w.brightness_auto == 1.3

    def test_a_new_photo_without_brightness_applies_the_suggestion(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "pending", brightness=1.3, brightness_is_auto=False)
        _as(u, [R(own), R(w), R(None)])
        seen = []

        async def _tone(row, b):
            seen.append((row.brightness, b))

        with patch(UPLOAD, return_value="/media/x.png"), _measure(1.45), \
             patch(TONE, AsyncMock(side_effect=_tone)), patch(AUTO):
            res = _patch(client, w.id, data=PNG)
        assert res.status_code == 200, res.text
        assert seen == [(1.0, 1.45)]
        assert (w.brightness_auto, w.brightness_is_auto) == (1.45, True)

    def test_a_new_photo_with_brightness_is_not_auto(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "pending", brightness=1.3)
        _as(u, [R(own), R(w), R(None)])
        with patch(UPLOAD, return_value="/media/x.png"), _measure(1.45), \
             patch(TONE, AsyncMock()) as tone, patch(AUTO):
            assert _patch(client, w.id, data=PNG, brightness="1.1").status_code == 200
        tone.assert_awaited_once_with(w, 1.1)
        assert (w.brightness_auto, w.brightness_is_auto) == (1.45, False)

    def test_a_brightness_only_edit_turns_auto_off(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, brightness=1.45, brightness_auto=1.45, brightness_is_auto=True)
        _as(u, [R(own), R(w)])
        with patch(TONE, AsyncMock()), patch(DESCRIBE), _measure(9) as m:
            assert _patch(client, w.id, brightness="1.2").status_code == 200
        m.assert_not_awaited()
        assert (w.brightness_auto, w.brightness_is_auto) == (1.45, False)

    def test_back_to_auto_uses_the_stored_suggestion(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, brightness=1.2, brightness_auto=1.45, brightness_is_auto=False)
        _as(u, [R(own), R(w)])
        with patch(TONE, AsyncMock()) as tone, patch(DESCRIBE) as describe, \
             patch(BASE_AUTO, AsyncMock()) as base:
            res = _patch(client, w.id, auto_brightness="true")
        assert res.status_code == 200, res.text
        base.assert_not_awaited()
        tone.assert_awaited_once_with(w, 1.45)
        assert w.brightness_is_auto is True and w.status == "approved"
        describe.assert_called_once()

    def test_back_to_auto_on_an_old_row_measures_its_base(self, client):
        """A row from before the suggestion has none stored: it is measured now, on the shop's ask."""
        u = _user()
        own = _store(u)
        w = _wp(own, brightness=0.85)
        _as(u, [R(own), R(w)])
        with patch(TONE, AsyncMock()) as tone, patch(DESCRIBE), \
             patch(BASE_AUTO, AsyncMock(return_value=1.0)):
            res = _patch(client, w.id, auto_brightness="true")
        assert res.status_code == 200, res.text
        tone.assert_awaited_once_with(w, 1.0)
        assert (w.brightness_auto, w.brightness_is_auto) == (1.0, True)
        assert res.json()["brightness_auto"] == 1.0

    def test_brightness_and_auto_together_is_422(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own)
        _as(u, [R(own), R(w)])
        with patch(TONE, AsyncMock()) as tone:
            assert _patch(client, w.id, brightness="1.2", auto_brightness="true").status_code == 422
        tone.assert_not_awaited()

    def test_switching_flatten_re_measures_and_follows_when_auto(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "pending", brightness=1.45, brightness_auto=1.45, brightness_is_auto=True, flattened=False)

        async def _switch(row, on):
            row.flattened = on

        _as(u, [R(own), R(w)])
        with patch("app.routers.seller.set_flattened", AsyncMock(side_effect=_switch)), \
             patch(BASE_AUTO, AsyncMock(return_value=1.3)), patch(TONE, AsyncMock()) as tone:
            assert _patch(client, w.id, flattened="true").status_code == 200
        tone.assert_awaited_once_with(w, 1.3)
        assert w.brightness_auto == 1.3

    def test_switching_flatten_keeps_a_hand_set_value(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, "pending", brightness=1.2, brightness_auto=1.45, brightness_is_auto=False, flattened=False)

        async def _switch(row, on):
            row.flattened = on

        _as(u, [R(own), R(w)])
        with patch("app.routers.seller.set_flattened", AsyncMock(side_effect=_switch)), \
             patch(BASE_AUTO, AsyncMock(return_value=1.3)), patch(TONE, AsyncMock()) as tone:
            assert _patch(client, w.id, flattened="true").status_code == 200
        tone.assert_not_awaited()
        assert (w.brightness, w.brightness_auto) == (1.2, 1.3)

    def test_old_rows_are_shown_with_no_suggestion(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, brightness=0.85)
        _as(u, [R(own), R(many=[w])])
        res = client.get(URL)
        assert res.status_code == 200, res.text
        assert (res.json()[0]["brightness"], res.json()[0]["brightness_auto"], res.json()[0]["brightness_is_auto"]) == (0.85, None, False)


class TestBrightnessMode:
    """brightness_mode (review 2026-12-21, 03): the client says auto or manual outright, so a shop
    that picks exactly the suggested value by hand keeps it as its own; absent keeps the old rule."""

    def test_create_manual_equal_to_the_suggestion_stays_manual(self, client):
        u = _user()
        own = _store(u)
        db = _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"), _measure(1.55), \
             patch(TONE, AsyncMock()) as tone, patch(AUTO):
            res = _post(client, brightness="1.55", brightness_mode="manual")
        assert res.status_code == 201, res.text
        w = db.add.call_args.args[0]
        tone.assert_awaited_once_with(w, 1.55)
        assert (w.brightness_auto, w.brightness_is_auto) == (1.55, False)
        assert res.json()["brightness_is_auto"] is False

    def test_create_auto_applies_the_suggestion(self, client):
        u = _user()
        own = _store(u)
        db = _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"), _measure(1.4), \
             patch(TONE, AsyncMock()) as tone, patch(AUTO):
            res = _post(client, brightness_mode="auto")
        assert res.status_code == 201, res.text
        w = db.add.call_args.args[0]
        tone.assert_awaited_once_with(w, 1.4)
        assert w.brightness_is_auto is True

    def test_create_without_mode_keeps_the_old_rule(self, client):
        """Older apps (the Flutter one not updated yet): an equal value still counts as auto."""
        u = _user()
        own = _store(u)
        db = _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg"), _measure(1.55), patch(TONE, AsyncMock()), patch(AUTO):
            assert _post(client, brightness="1.55").status_code == 201
        assert db.add.call_args.args[0].brightness_is_auto is True

    @pytest.mark.parametrize("fields", [
        {"brightness_mode": "auto", "brightness": "1.2"},
        {"brightness_mode": "manual"},
        {"brightness_mode": "both", "brightness": "1.2"},
    ])
    def test_create_contradictions_are_422(self, client, fields):
        u = _user()
        own = _store(u)
        db = _as(u, [R(own), R(None), R(0)])
        with patch(UPLOAD, return_value="/media/x.jpg") as up, _measure(1.55), patch(TONE, AsyncMock()), patch(AUTO):
            res = _post(client, **fields)
        assert res.status_code == 422, res.text
        up.assert_not_called()
        db.add.assert_not_called()

    def test_edit_manual_equal_to_the_suggestion_stays_manual(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, brightness=1.2, brightness_auto=1.45, brightness_is_auto=False)
        _as(u, [R(own), R(w)])
        with patch(TONE, AsyncMock()) as tone, patch(DESCRIBE):
            res = _patch(client, w.id, brightness="1.45", brightness_mode="manual")
        assert res.status_code == 200, res.text
        tone.assert_awaited_once_with(w, 1.45)
        assert w.brightness_is_auto is False

    def test_edit_manual_alone_pins_the_value_it_has(self, client):
        """The slider was on the suggestion and the shop says «this one is mine»: nothing is
        rewritten, and the next evening-out no longer moves it."""
        u = _user()
        own = _store(u)
        w = _wp(own, "pending", brightness=1.45, brightness_auto=1.45, brightness_is_auto=True)
        _as(u, [R(own), R(w)])
        with patch(TONE, AsyncMock()) as tone:
            res = _patch(client, w.id, brightness_mode="manual")
        assert res.status_code == 200, res.text
        tone.assert_not_awaited()
        assert (w.brightness, w.brightness_is_auto) == (1.45, False)

    def test_edit_auto_is_back_to_auto(self, client):
        u = _user()
        own = _store(u)
        w = _wp(own, brightness=1.2, brightness_auto=1.45, brightness_is_auto=False)
        _as(u, [R(own), R(w)])
        with patch(TONE, AsyncMock()) as tone, patch(DESCRIBE):
            res = _patch(client, w.id, brightness_mode="auto")
        assert res.status_code == 200, res.text
        tone.assert_awaited_once_with(w, 1.45)
        assert w.brightness_is_auto is True

    @pytest.mark.parametrize("fields", [
        {"brightness_mode": "auto", "brightness": "1.2"},
        {"brightness_mode": "manual", "auto_brightness": "true"},
    ])
    def test_edit_contradictions_are_422(self, client, fields):
        u = _user()
        own = _store(u)
        w = _wp(own, brightness=1.2, brightness_auto=1.45, brightness_is_auto=False)
        _as(u, [R(own), R(w)])
        with patch(TONE, AsyncMock()) as tone:
            assert _patch(client, w.id, **fields).status_code == 422
        tone.assert_not_awaited()
        assert (w.brightness, w.brightness_is_auto) == (1.2, False)


class TestAutoBrightnessEndpoint:
    """POST /seller/wallpapers/auto-brightness: the suggestion for a photo the form holds; stores
    nothing."""

    def test_answers_the_suggestion(self, client):
        u = _user()
        _as(u, [R(_store(u))])
        with patch(SUGGEST, AsyncMock(return_value=1.55)) as s, patch(UPLOAD) as up:
            res = client.post(f"{URL}/auto-brightness", files={"image": ("w.jpg", io.BytesIO(JPEG), "image/jpeg")})
        assert res.status_code == 200, res.text
        assert res.json() == {"brightness": 1.55}
        assert s.await_args.args == (JPEG, None)
        up.assert_not_called()

    def test_passes_the_flatten_choice(self, client):
        u = _user()
        _as(u, [R(_store(u))])
        with patch(SUGGEST, AsyncMock(return_value=1.0)) as s:
            res = client.post(f"{URL}/auto-brightness", data={"flattened": "false"},
                              files={"image": ("w.jpg", io.BytesIO(JPEG), "image/jpeg")})
        assert res.status_code == 200
        assert s.await_args.args == (JPEG, False)

    def test_an_edit_asks_with_the_rows_pattern(self, client):
        """With wallpaper_id the decision gets the oboy's ai_pattern, as the background pass does."""
        u = _user()
        own = _store(u)
        w = _wp(own, "pending", ai_pattern="stripes")
        _as(u, [R(own), R(w)])
        with patch(SUGGEST, AsyncMock(return_value=1.2)) as s:
            res = client.post(f"{URL}/auto-brightness", data={"wallpaper_id": str(w.id)},
                              files={"image": ("w.jpg", io.BytesIO(JPEG), "image/jpeg")})
        assert res.status_code == 200, res.text
        assert s.await_args.kwargs == {"ai_pattern": "stripes"}

    def test_someone_elses_wallpaper_id_is_404(self, client):
        u = _user()
        own = _store(u)
        other = _wp(_store(_user()), "pending")
        _as(u, [R(own), R(other)])
        with patch(SUGGEST, AsyncMock(return_value=1.2)) as s:
            res = client.post(f"{URL}/auto-brightness", data={"wallpaper_id": str(other.id)},
                              files={"image": ("w.jpg", io.BytesIO(JPEG), "image/jpeg")})
        assert res.status_code == 404
        s.assert_not_awaited()

    def test_real_photo_end_to_end(self, client):
        u = _user()
        _as(u, [R(_store(u))])
        res = client.post(f"{URL}/auto-brightness", files={"image": ("w.jpg", io.BytesIO(_real_jpeg()), "image/jpeg")})
        assert res.status_code == 200, res.text
        assert 0.6 <= res.json()["brightness"] <= 1.8

    def test_unreadable_is_422(self, client):
        u = _user()
        _as(u, [R(_store(u))])
        res = client.post(f"{URL}/auto-brightness", files={"image": ("w.jpg", io.BytesIO(JPEG), "image/jpeg")})
        assert res.status_code == 422

    def test_not_an_image_is_415(self, client):
        u = _user()
        _as(u, [R(_store(u))])
        res = client.post(f"{URL}/auto-brightness", files={"image": ("w.txt", io.BytesIO(b"x"), "text/plain")})
        assert res.status_code == 415

    def test_unapproved_shop_is_403(self, client):
        u = _user()
        _as(u, [R(_store(u, status="pending"))])
        res = client.post(f"{URL}/auto-brightness", files={"image": ("w.jpg", io.BytesIO(_real_jpeg()), "image/jpeg")})
        assert res.status_code == 403
