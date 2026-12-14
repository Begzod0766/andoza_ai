"""A shop's own tile and parquet/laminate (2026-12-12 categories design).

What these pin: only an approved shop adds them; a new row starts pending, priced by the
m², with the tile's finish, size (short side first) and surface or the board's thickness;
fields of the other kind are refused; prices and sizes outside sane bounds are refused;
admin/seed rows in the same shop are invisible to the seller; an approved row whose price
or properties change goes back to review (a name-only edit does not); an approved photo
cannot be swapped; a rejected row's edit resubmits it; the pending queue is capped.
Storage and the DB session are stubbed.
"""
from __future__ import annotations

import io
import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models.material import Material
from tests.test_seller import JPEG, _R, _store, _user
from tests.test_seller import _as as _seller_as

URL = "/api/v1/seller/materials"
UPLOAD = "app.routers.seller.upload_file"
TILE = {"category": "plitka", "name": "Kafel Oq", "price_uzs": "150000", "finish": "glossy",
        "tile_w_mm": "600", "tile_h_mm": "600", "surface": "pol"}
BOARD = {"category": "laminat", "name": "Laminat Dub", "price_uzs": "120000"}


@pytest.fixture
def client():
    yield TestClient(app)
    app.dependency_overrides.clear()


def _as(user, results):
    db = _seller_as(user, results)

    async def _refresh(obj, attribute_names=None):
        if getattr(obj, "id", None) is None:
            obj.id = uuid.uuid4()
        if getattr(obj, "created_at", None) is None:
            obj.created_at = datetime.now(timezone.utc)

    db.refresh = AsyncMock(side_effect=_refresh)
    return db


def _row(store, status="approved", uploaded_by=None, **kw):
    m = Material(
        store_id=store.id, category="plitka", name_uz="Kafel", unit="m2", price_uzs=100000,
        pbr_roughness=0.15, image_url="/media/materials/a.webp", texture_key="materials/a.webp",
        is_active=True, status=status, moderation_note="Rasm xira" if status == "rejected" else None,
        finish="glossy", tile_w_mm=600, tile_h_mm=600, surface="pol",
        uploaded_by=uploaded_by if uploaded_by is not None else uuid.uuid4(),
    )
    m.id = uuid.uuid4()
    m.created_at = datetime.now(timezone.utc)
    for k, v in kw.items():
        setattr(m, k, v)
    return m


def _post(client, form, data=JPEG):
    return client.post(URL, data=form, files={"file": ("p.jpg", io.BytesIO(data), "image/jpeg")})


def _patch(client, mid, form, data=None):
    files = {"file": ("p.jpg", io.BytesIO(data), "image/jpeg")} if data is not None else None
    return client.patch(f"{URL}/{mid}", data=form, files=files)


class TestCreate:
    def test_create_tile_pending(self, client):
        u = _user()
        store = _store(u)
        db = _as(u, [_R(store), _R(0)])
        with patch(UPLOAD, new=AsyncMock(return_value="materials/x.webp")):
            res = _post(client, TILE)
        assert res.status_code == 201, res.text
        m = db.add.call_args.args[0]
        assert (m.store_id, m.status, m.unit, m.category) == (store.id, "pending", "m2", "plitka")
        assert (m.finish, m.tile_w_mm, m.tile_h_mm, m.surface) == ("glossy", 600, 600, "pol")
        assert float(m.pbr_roughness) == 0.15 and m.uploaded_by == u.id and m.is_active is False
        body = res.json()
        assert body["status"] == "pending" and body["name"] == "Kafel Oq" and "/materials/" in body["image_url"] and m.texture_key.startswith("materials/")

    def test_matte_tile_is_rough(self, client):
        u = _user()
        db = _as(u, [_R(_store(u)), _R(0)])
        with patch(UPLOAD, new=AsyncMock(return_value="materials/x.webp")):
            assert _post(client, {**TILE, "finish": "matte"}).status_code == 201
        assert float(db.add.call_args.args[0].pbr_roughness) == 0.7

    def test_tile_requires_tile_fields(self, client):
        for missing in ("finish", "surface", "tile_w_mm"):
            u = _user()
            _as(u, [_R(_store(u)), _R(0)])
            form = {k: v for k, v in TILE.items() if k != missing}
            assert _post(client, form).status_code == 422, missing

    def test_tile_size_bounds(self, client):
        for w in ("0", "4000"):
            u = _user()
            _as(u, [_R(_store(u)), _R(0)])
            assert _post(client, {**TILE, "tile_w_mm": w}).status_code == 422, w
        u = _user()
        db = _as(u, [_R(_store(u)), _R(0)])
        with patch(UPLOAD, new=AsyncMock(return_value="materials/x.webp")):
            assert _post(client, {**TILE, "tile_w_mm": "1200", "tile_h_mm": "600"}).status_code == 201
        m = db.add.call_args.args[0]
        assert (m.tile_w_mm, m.tile_h_mm) == (600, 1200)

    def test_board_rejects_tile_fields(self, client):
        u = _user()
        _as(u, [_R(_store(u)), _R(0)])
        assert _post(client, {**BOARD, "category": "parket", "finish": "glossy"}).status_code == 422
        u = _user()
        db = _as(u, [_R(_store(u)), _R(0)])
        with patch(UPLOAD, new=AsyncMock(return_value="materials/x.webp")):
            res = _post(client, {**BOARD, "thickness_mm": "8"})
        assert res.status_code == 201
        m = db.add.call_args.args[0]
        assert float(m.pbr_roughness) == 0.5 and float(m.thickness_mm) == 8 and m.finish is None

    def test_tile_rejects_thickness(self, client):
        u = _user()
        _as(u, [_R(_store(u)), _R(0)])
        assert _post(client, {**TILE, "thickness_mm": "8"}).status_code == 422

    def test_only_tile_and_boards(self, client):
        u = _user()
        _as(u, [_R(_store(u)), _R(0)])
        assert _post(client, {**BOARD, "category": "boyoq"}).status_code == 422

    def test_price_bounds(self, client):
        for price in ("999", "20000001"):
            u = _user()
            _as(u, [_R(_store(u)), _R(0)])
            assert _post(client, {**BOARD, "price_uzs": price}).status_code == 422, price

    def test_unapproved_store_403(self, client):
        u = _user()
        _as(u, [_R(_store(u, "pending"))])
        assert _post(client, TILE).status_code == 403

    def test_pending_cap_429(self, client):
        u = _user()
        _as(u, [_R(_store(u)), _R(50)])
        assert _post(client, TILE).status_code == 429


class TestOwnRows:
    def test_list_returns_own_uploads(self, client):
        u = _user()
        store = _store(u)
        mine = _row(store, "pending", uploaded_by=u.id)
        _as(u, [_R(store), _R(many=[mine])])
        res = client.get(URL)
        assert res.status_code == 200
        [item] = res.json()
        assert item["id"] == str(mine.id) and item["status"] == "pending" and item["surface"] == "pol"

    def test_admin_rows_invisible_to_seller(self, client):
        """The list query itself leaves out rows nobody uploaded from the app."""
        u = _user()
        store = _store(u)
        db = _as(u, [_R(store), _R(many=[])])
        client.get(URL)
        listed = str(db.execute.await_args_list[-1].args[0].compile())
        assert "materials.uploaded_by IS NOT NULL" in listed
        admin_row = _row(store, uploaded_by=None)
        admin_row.uploaded_by = None
        for call, kw in (("patch", {"data": {"name": "X"}}), ("delete", {})):
            _as(u, [_R(store), _R(admin_row)])
            assert getattr(client, call)(f"{URL}/{admin_row.id}", **kw).status_code == 404
        theirs = _row(_store(_user()))
        _as(u, [_R(store), _R(theirs)])
        assert client.delete(f"{URL}/{theirs.id}").status_code == 404


class TestEdit:
    def test_price_edit_on_approved_goes_pending(self, client):
        u = _user()
        store = _store(u)
        m = _row(store, uploaded_by=u.id)
        _as(u, [_R(store), _R(m), _R(0)])
        res = _patch(client, m.id, {"price_uzs": "20000000"})
        assert res.status_code == 200 and m.status == "pending" and m.price_uzs == 20000000

        m2 = _row(store, uploaded_by=u.id)
        _as(u, [_R(store), _R(m2)])
        res = _patch(client, m2.id, {"name": "Kafel Yangi"})
        assert res.status_code == 200 and m2.status == "approved" and m2.name_uz == "Kafel Yangi"

    def test_same_value_is_not_a_change(self, client):
        u = _user()
        store = _store(u)
        m = _row(store, uploaded_by=u.id)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"price_uzs": "100000", "surface": "pol"}).status_code == 200
        assert m.status == "approved"

    def test_photo_on_approved_409(self, client):
        u = _user()
        store = _store(u)
        m = _row(store, uploaded_by=u.id)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {}, data=JPEG).status_code == 409

    def test_rejected_edit_resubmits(self, client):
        u = _user()
        store = _store(u)
        m = _row(store, "rejected", uploaded_by=u.id)
        _as(u, [_R(store), _R(m), _R(0)])
        with patch(UPLOAD, new=AsyncMock(return_value="materials/y.webp")):
            res = _patch(client, m.id, {"name": "Toza"}, data=JPEG)
        assert res.status_code == 200 and m.status == "pending" and m.moderation_note is None
        assert m.texture_key.startswith("materials/") and m.texture_key != "materials/a.webp"

    def test_tile_cannot_become_a_board(self, client):
        u = _user()
        store = _store(u)
        m = _row(store, uploaded_by=u.id)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"category": "laminat"}).status_code == 422

    def test_board_type_switch_goes_pending(self, client):
        u = _user()
        store = _store(u)
        m = _row(store, uploaded_by=u.id, category="parket", finish=None, tile_w_mm=None,
                 tile_h_mm=None, surface=None, pbr_roughness=0.5)
        _as(u, [_R(store), _R(m), _R(0)])
        assert _patch(client, m.id, {"category": "laminat"}).status_code == 200
        assert (m.category, m.status) == ("laminat", "pending")

    def test_delete_204(self, client):
        """A pending row is really deleted."""
        u = _user()
        store = _store(u)
        m = _row(store, status="pending", uploaded_by=u.id)
        db = _as(u, [_R(store), _R(m)])
        assert client.delete(f"{URL}/{m.id}").status_code == 204
        db.delete.assert_awaited_once_with(m)

    def test_delete_approved_hides_it_and_keeps_rooms_priced(self, client):
        """Review 2026-12-12: a room that picked an approved floor keeps it (room_finishes would
        lose it on a hard delete); the row only leaves the catalogue and the seller's list."""
        u = _user()
        store = _store(u)
        m = _row(store, status="approved", uploaded_by=u.id)
        db = _as(u, [_R(store), _R(m)])
        assert client.delete(f"{URL}/{m.id}").status_code == 204
        db.delete.assert_not_awaited()
        assert m.is_active is False
        assert m.status == "approved"  # id lookups (rooms, estimate) still find it
        assert m.moderation_note == "Do'kon olib tashladi"

    def test_removed_row_is_gone_for_the_seller(self, client):
        u = _user()
        store = _store(u)
        m = _row(store, status="approved", uploaded_by=u.id, is_active=False,
                 moderation_note="Do'kon olib tashladi")
        _as(u, [_R(store), _R(m)])
        assert client.delete(f"{URL}/{m.id}").status_code == 404

    def test_list_leaves_out_removed_rows(self, client):
        u = _user()
        store = _store(u)
        db = _as(u, [_R(store), _R(many=[])])
        assert client.get(URL).status_code == 200
        sql = str(db.execute.call_args_list[1].args[0].compile(compile_kwargs={"literal_binds": True}))
        assert "olib tashladi" in sql


class TestReviewFixes:
    """Review minors, 2026-12-12."""

    def test_price_edit_on_approved_also_goes_inactive(self, client):
        """A row waiting for review reads as inactive in the admin products tab; approve turns it on."""
        u = _user()
        store = _store(u)
        m = _row(store, uploaded_by=u.id)
        _as(u, [_R(store), _R(m), _R(0)])
        assert _patch(client, m.id, {"price_uzs": "200000"}).status_code == 200
        assert m.status == "pending" and m.is_active is False

    def test_thickness_rounded_to_one_decimal(self, client):
        u = _user()
        db = _as(u, [_R(_store(u)), _R(0)])
        with patch(UPLOAD, new=AsyncMock(return_value="materials/x.webp")):
            assert _post(client, {**BOARD, "thickness_mm": "8.25"}).status_code == 201
        assert float(db.add.call_args.args[0].thickness_mm) == 8.3

    def test_same_thickness_after_rounding_is_no_change(self, client):
        u = _user()
        store = _store(u)
        m = _row(store, uploaded_by=u.id, category="laminat", finish=None, tile_w_mm=None,
                 tile_h_mm=None, surface=None, thickness_mm=8.3, pbr_roughness=0.5)
        _as(u, [_R(store), _R(m)])
        assert _patch(client, m.id, {"thickness_mm": "8.25"}).status_code == 200
        assert m.status == "approved"

    def test_replaced_photo_file_is_deleted_after_commit(self, client):
        u = _user()
        store = _store(u)
        m = _row(store, "pending", uploaded_by=u.id)
        _as(u, [_R(store), _R(m)])
        with patch(UPLOAD, new=AsyncMock(return_value="materials/y.webp")), \
                patch("app.routers.seller_materials._delete_files_after_commit") as gone:
            assert _patch(client, m.id, {}, data=JPEG).status_code == 200
        assert gone.call_args.args[1] == ["materials/a.webp"]

    def test_hard_deleted_row_file_is_deleted_after_commit(self, client):
        u = _user()
        store = _store(u)
        m = _row(store, "pending", uploaded_by=u.id)
        _as(u, [_R(store), _R(m)])
        with patch("app.routers.seller_materials._delete_files_after_commit") as gone:
            assert client.delete(f"{URL}/{m.id}").status_code == 204
        assert gone.call_args.args[1] == ["materials/a.webp"]


class TestBoardFace:
    """A board photo's real floor size (face_w_mm/face_h_mm), so the Studio lays it at its size."""

    def test_board_keeps_its_face_size(self, client):
        u = _user()
        db = _as(u, [_R(_store(u)), _R(0)])
        with patch(UPLOAD, new=AsyncMock(return_value="materials/x.webp")):
            res = _post(client, {**BOARD, "face_w_mm": "760", "face_h_mm": "570"})
        assert res.status_code == 201, res.text
        m = db.add.call_args.args[0]
        assert (m.face_w_mm, m.face_h_mm) == (760, 570)
        assert (res.json()["face_w_mm"], res.json()["face_h_mm"]) == (760, 570)

    def test_face_is_a_pair_within_bounds_and_boards_only(self, client):
        for form in (
            {**BOARD, "face_w_mm": "760"},
            {**BOARD, "face_w_mm": "40", "face_h_mm": "570"},
            {**BOARD, "face_w_mm": "760", "face_h_mm": "6000"},
            {**TILE, "face_w_mm": "760", "face_h_mm": "570"},
        ):
            u = _user()
            _as(u, [_R(_store(u)), _R(0)])
            assert _post(client, form).status_code == 422, form

    def test_face_change_on_approved_board_goes_back_to_review(self, client):
        u = _user()
        store = _store(u)
        m = _row(store, uploaded_by=u.id, category="laminat", finish=None, tile_w_mm=None, tile_h_mm=None,
                 surface=None, pbr_roughness=0.5)
        _as(u, [_R(store), _R(m), _R(0)])
        res = _patch(client, m.id, {"face_w_mm": "800", "face_h_mm": "600"})
        assert res.status_code == 200, res.text
        assert (m.face_w_mm, m.face_h_mm, m.status) == (800, 600, "pending")
