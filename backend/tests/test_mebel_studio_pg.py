"""A furniture project's Studio model against a real Postgres and real files (see
test_rooms_patch_race_pg.py for how the database is found; skipped without one).

Rooms hold the ids of these rows, so what matters is that an id never changes and never
disappears: not by a second press of the button, not by a half leaving the project, not by the
project being deleted. Rows are committed for real, and deleted with their user at the end."""
from __future__ import annotations

import asyncio
import io
import json
import uuid
from pathlib import Path

import pytest
from fastapi import HTTPException, UploadFile
from sqlalchemy import delete, select
from starlette.requests import Request
from starlette.datastructures import Headers

from app.config import settings
from app.database import _run_after_commit_hooks
from app.models.apartment import Apartment
from app.models.furniture import Furniture
from app.models.furniture_project import FurnitureProject
from app.models.room import Room
from app.models.user import User
from app.models.user_model import UserModel
from app.routers import mebel, mebel_studio, room_share, user_models
from app.schemas.mebel import ProjectIn
from app.services.account_deletion import delete_account
from app.services.estimate_catalog import load_estimate_catalog, load_made_furniture
from app.services.made_furniture import MadePiece
from app.services.smeta import compute_estimate, made_catalog_key
from tests.test_mebel import _data
from tests.test_mebel_save_guard_pg import Session, world  # noqa: F401  (fixtures)
from tests.test_mebel_studio import CABINET, JPEG, _piece
from tests.test_rooms_patch_race_pg import _url
from tests.test_user_model_scale import _box

pytestmark = pytest.mark.skipif(_url() is None, reason="no Postgres (set GUEST_PG_TEST_URL or DATABASE_URL)")

WIDER = _box([-0.4, 0, -0.28], [0.4, 0.72, 0.28])


@pytest.fixture(autouse=True)
def media(tmp_path, monkeypatch) -> Path:
    monkeypatch.setattr(settings, "MEDIA_ROOT", str(tmp_path))
    return tmp_path


def _files_in(media: Path) -> set[str]:
    return {p.relative_to(media).as_posix() for p in media.rglob("*") if p.is_file()}


def _upload(data: bytes | None, kind: str) -> UploadFile | None:
    return None if data is None else UploadFile(io.BytesIO(data), filename="f", headers=Headers({"content-type": kind}))


async def _send(db, user, project_id, stamp, pieces, *, state_key="s1", glb=CABINET):
    """The PUT with a model and a picture for every named half; the caller commits."""
    named = {p["part"] for p in pieces}
    files = {}
    for part in ("floor", "wall"):
        files[f"{part}_glb"] = _upload(glb if part in named else None, "model/gltf-binary")
        files[f"{part}_thumb"] = _upload(JPEG if part in named else None, "image/jpeg")
    return await mebel_studio.put_studio_model(
        project_id, user, db, expected_updated_at=stamp, state_key=state_key, pieces=json.dumps(pieces), **files)


async def _put(Session, user, project_id, stamp, pieces, **kw):
    """One PUT as get_db runs it: the route, the commit, then what waited for the commit."""
    async with Session() as db:
        try:
            out = await _send(db, user, project_id, stamp, pieces, **kw)
            await db.commit()
        except Exception:
            await db.rollback()
            raise
        await _run_after_commit_hooks(db)
        return out


async def _rows(Session, user) -> dict[str, UserModel]:
    async with Session() as db:
        found = (await db.execute(select(UserModel).where(UserModel.user_id == user.id))).scalars().all()
    return {f"{row.name}/{row.mebel_part}": row for row in found}


async def _second_project(Session, user) -> FurnitureProject:
    async with Session() as db:
        project = await mebel.create_project(ProjectIn(name="Ikkinchi", data=_data()), user, db)
        await db.commit()
        return project


BOTH = [_piece("floor", name="Pol", price_uzs=5_100_001), _piece("wall", name="Tepa", price_uzs=2_199_999)]


async def test_the_first_send_makes_one_row_per_half(world, media):
    Session, user, project_id, stamp = world
    sent = await _put(Session, user, project_id, stamp, BOTH)
    rows = await _rows(Session, user)
    assert set(rows) == {"Pol/floor", "Tepa/wall"}
    floor, wall = rows["Pol/floor"], rows["Tepa/wall"]
    assert {(r.user_id, r.mebel_project_id, r.version, r.is_empty) for r in (floor, wall)} == {
        (user.id, project_id, 1, False)}
    assert (floor.placement, wall.placement, floor.price_uzs, wall.price_uzs) == ("pol", "devor", 5_100_001, 2_199_999)
    assert (floor.has_base, wall.has_base) == (True, False)
    assert [(p.model_id, p.part) for p in sent.pieces] == [(floor.id, "floor"), (wall.id, "wall")]
    assert _files_in(media) == {floor.storage_key, floor.thumb_key, wall.storage_key, wall.thumb_key}
    async with Session() as db:
        read = await mebel_studio.get_studio_model(project_id, user, db)
        assert read == sent
        assert {p.state_key for p in read.pieces} == {"s1"}
        # sending a model is not an edit of the project: the page's next save names the same stamp
        assert (await db.get(FurnitureProject, project_id)).updated_at == stamp


async def test_sending_again_replaces_in_place(world, media):
    Session, user, project_id, stamp = world
    await _put(Session, user, project_id, stamp, BOTH)
    before = await _rows(Session, user)
    old_files = _files_in(media)
    async with Session() as db:
        saved = await mebel.update_project(
            project_id, ProjectIn(name="Keng", data=_data(width=800), expected_updated_at=stamp), user, db)
        await db.commit()

    async with Session() as db:
        edited = [{**p, "size_w_m": 0.8, "price_uzs": 1} for p in BOTH]
        sent = await _send(db, user, project_id, saved.updated_at, edited, state_key="s2", glb=WIDER)
        assert old_files < _files_in(media)  # still there: the commit may yet fail
        await db.commit()
        await _run_after_commit_hooks(db)

    after = await _rows(Session, user)
    assert {k: r.id for k, r in after.items()} == {k: r.id for k, r in before.items()}
    for key, row in after.items():
        assert (row.version, row.mebel_state_key, row.size_w_m, row.price_uzs) == (2, "s2", 0.8, 1)
        assert row.sha256 != before[key].sha256 and row.size_bytes == len(WIDER)
    assert _files_in(media) == {k for r in after.values() for k in (r.storage_key, r.thumb_key)}
    assert not old_files & _files_in(media)  # new names: a browser keeps the old ones for a year
    assert {p.version for p in sent.pieces} == {2}


async def test_a_half_left_out_is_emptied_and_comes_back_under_its_id(world, media):
    Session, user, project_id, stamp = world
    await _put(Session, user, project_id, stamp, BOTH)
    wall_id = (await _rows(Session, user))["Tepa/wall"].id

    sent = await _put(Session, user, project_id, stamp, BOTH[:1])
    rows = await _rows(Session, user)
    wall = rows["Tepa/wall"]
    assert (wall.id, wall.is_empty, wall.version, wall.mebel_state_key) == (wall_id, True, 2, None)
    assert [(p.part, p.is_empty, p.state_key) for p in sent.pieces] == [("floor", False, "s1"), ("wall", True, None)]
    assert _files_in(media) == {rows["Pol/floor"].storage_key, rows["Pol/floor"].thumb_key}

    await _put(Session, user, project_id, stamp, BOTH[:1])  # empty already: not touched again
    assert (await _rows(Session, user))["Tepa/wall"].version == 2

    await _put(Session, user, project_id, stamp, BOTH, state_key="s3")
    wall = (await _rows(Session, user))["Tepa/wall"]
    assert (wall.id, wall.is_empty, wall.version, wall.mebel_state_key) == (wall_id, False, 3, "s3")
    assert (media / wall.storage_key).read_bytes() == CABINET


async def test_two_presses_at_once_make_two_rows(world, media):
    """Review focus 1: the button pressed twice, or on two devices."""
    Session, user, project_id, stamp = world
    first, second = await asyncio.wait_for(asyncio.gather(
        _put(Session, user, project_id, stamp, BOTH), _put(Session, user, project_id, stamp, BOTH)), timeout=20)
    rows = await _rows(Session, user)
    assert len(rows) == 2
    assert {p.model_id for p in first.pieces} == {p.model_id for p in second.pieces} == {r.id for r in rows.values()}
    assert {r.version for r in rows.values()} == {2}
    assert _files_in(media) == {k for r in rows.values() for k in (r.storage_key, r.thumb_key)}


async def test_a_project_saved_since_the_export_is_refused(world, media):
    """Review focus 2."""
    Session, user, project_id, stamp = world
    await _put(Session, user, project_id, stamp, BOTH)
    before, files = await _rows(Session, user), _files_in(media)
    async with Session() as db:
        await mebel.update_project(project_id, ProjectIn(name="Telefonda", data=_data()), user, db)
        await db.commit()
    with pytest.raises(HTTPException) as refused:
        await _put(Session, user, project_id, stamp, BOTH[:1], state_key="s2")
    assert refused.value.status_code == 409
    after = await _rows(Session, user)
    assert {k: (r.version, r.storage_key, r.is_empty) for k, r in after.items()} == {
        k: (r.version, r.storage_key, r.is_empty) for k, r in before.items()}
    assert _files_in(media) == files


async def test_a_save_that_lands_during_the_send_is_seen(world, media):
    """The send waits for a save already under way, then compares with what it left."""
    Session, user, project_id, stamp = world
    wrote = asyncio.Event()

    async def save():
        async with Session() as db:
            await mebel.update_project(project_id, ProjectIn(name="Yangi", data=_data()), user, db)
            wrote.set()
            await asyncio.sleep(0.5)
            await db.commit()

    async def send():
        await wrote.wait()
        await _put(Session, user, project_id, stamp, BOTH)

    _, refused = await asyncio.wait_for(asyncio.gather(save(), send(), return_exceptions=True), timeout=20)
    assert isinstance(refused, HTTPException) and refused.status_code == 409
    assert await _rows(Session, user) == {} and _files_in(media) == set()


async def test_projects_with_the_same_cabinet_keep_their_own_rows(world):
    """Review focus 3."""
    Session, user, project_id, stamp = world
    other = await _second_project(Session, user)
    await _put(Session, user, project_id, stamp, BOTH)
    await _put(Session, user, other.id, other.updated_at, [
        _piece("floor", name="Pol 2", price_uzs=10), _piece("wall", name="Tepa 2", price_uzs=20)])
    rows = await _rows(Session, user)
    assert {k: (r.mebel_project_id, r.price_uzs) for k, r in rows.items()} == {
        "Pol/floor": (project_id, 5_100_001), "Tepa/wall": (project_id, 2_199_999),
        "Pol 2/floor": (other.id, 10), "Tepa 2/wall": (other.id, 20)}
    assert len({r.sha256 for r in rows.values()}) == 1


async def test_the_model_outlives_its_project(world, media):
    Session, user, project_id, stamp = world
    await _put(Session, user, project_id, stamp, BOTH)
    before, files = await _rows(Session, user), _files_in(media)
    async with Session() as db:
        await mebel.delete_project(project_id, user, db)
        await db.commit()
    after = await _rows(Session, user)
    assert {k: (r.id, r.mebel_project_id, r.mebel_part, r.is_empty) for k, r in after.items()} == {
        k: (r.id, None, r.mebel_part, False) for k, r in before.items()}
    assert _files_in(media) == files


async def test_someone_elses_project_is_not_found(world, media):
    Session, user, project_id, stamp = world
    await _put(Session, user, project_id, stamp, BOTH)
    files = _files_in(media)
    stranger = User(id=uuid.uuid4(), language="uz", is_guest=False, username=f"begona{uuid.uuid4().hex[:8]}")
    async with Session() as db:
        db.add(stranger)
        await db.commit()
    try:
        async with Session() as db:
            with pytest.raises(HTTPException) as read:
                await mebel_studio.get_studio_model(project_id, stranger, db)
        with pytest.raises(HTTPException) as written:
            await _put(Session, stranger, project_id, stamp, BOTH)
        assert (read.value.status_code, written.value.status_code) == (404, 404)
        assert await _rows(Session, stranger) == {} and _files_in(media) == files
    finally:
        async with Session() as db:
            await db.execute(delete(User).where(User.id == stranger.id))
            await db.commit()


async def test_a_name_the_database_refuses_leaves_no_file(world, media):
    Session, user, project_id, stamp = world
    with pytest.raises(Exception, match="(?i)invalid byte|0x00|null"):
        await _put(Session, user, project_id, stamp, [_piece(name="Shkaf\x00")])
    assert await _rows(Session, user) == {} and _files_in(media) == set()


# --- the other routes over user_models -----------------------------------------------------------

def _request() -> Request:
    return Request({"type": "http", "scheme": "http", "server": ("test", 80), "path": "/", "headers": []})


async def _remove(Session, user, model_id):
    async with Session() as db:
        await user_models.delete_user_model(model_id, user, db)
        await db.commit()
        await _run_after_commit_hooks(db)


async def test_a_plain_upload_of_the_same_bytes_makes_its_own_row(world):
    """Review focus 3: and a second such upload finds the first one, not the made piece."""
    Session, user, project_id, stamp = world
    await _put(Session, user, project_id, stamp, BOTH)
    for name in ("Yuklangan", "Yana"):
        async with Session() as db:
            await user_models.upload_user_model(
                _request(), _upload(CABINET, "model/gltf-binary"), user, db, name=name, scale=1.0, size_w_m=0.6,
                size_d_m=0.56, size_h_m=0.72, has_textures=False, category=None, placement=None, price_uzs=None)
            await db.commit()
    rows = await _rows(Session, user)
    assert set(rows) == {"Pol/floor", "Tepa/wall", "Yana/None"}
    assert (rows["Yana/None"].mebel_project_id, rows["Pol/floor"].price_uzs) == (None, 5_100_001)


async def test_a_piece_deleted_in_the_studio_comes_back_when_sent_again(world, media):
    Session, user, project_id, stamp = world
    await _put(Session, user, project_id, stamp, BOTH)
    floor = (await _rows(Session, user))["Pol/floor"]
    for _ in range(2):  # the second time it is empty already
        await _remove(Session, user, floor.id)
    emptied = (await _rows(Session, user))["Pol/floor"]
    assert (emptied.id, emptied.is_empty, emptied.version, emptied.storage_key) == (floor.id, True, 2, "")
    assert not {floor.storage_key, floor.thumb_key} & _files_in(media)
    async with Session() as db:
        listed = {m.id: m for m in await user_models.list_user_models(_request(), user, db)}
    assert (listed[floor.id].is_empty, listed[floor.id].url) == (True, "")

    sent = await _put(Session, user, project_id, stamp, BOTH)
    assert [(p.model_id, p.version, p.is_empty) for p in sent.pieces if p.part == "floor"] == [(floor.id, 3, False)]


async def test_a_piece_deleted_while_it_is_being_refreshed_leaves_no_stray_file(world, media):
    Session, user, project_id, stamp = world
    await _put(Session, user, project_id, stamp, BOTH)
    floor_id = (await _rows(Session, user))["Pol/floor"].id
    wrote = asyncio.Event()

    async def refresh():
        async with Session() as db:
            await _send(db, user, project_id, stamp, BOTH, state_key="s2", glb=WIDER)
            wrote.set()
            await asyncio.sleep(0.5)
            await db.commit()
            await _run_after_commit_hooks(db)

    async def remove():
        await wrote.wait()
        await _remove(Session, user, floor_id)

    await asyncio.wait_for(asyncio.gather(refresh(), remove()), timeout=20)
    rows = await _rows(Session, user)
    assert (rows["Pol/floor"].is_empty, rows["Pol/floor"].version) == (True, 3)
    assert _files_in(media) == {rows["Tepa/wall"].storage_key, rows["Tepa/wall"].thumb_key}


async def test_deleting_the_account_deletes_the_made_models_files(world, media):
    Session, user, project_id, stamp = world
    await _put(Session, user, project_id, stamp, BOTH)
    async with Session() as db:
        await delete_account(db, await db.get(User, user.id))
        await db.commit()
        await _run_after_commit_hooks(db)
    assert await _rows(Session, user) == {} and _files_in(media) == set()


# --- the estimate --------------------------------------------------------------------------------

async def _room_with(Session, owner, *model_ids) -> uuid.UUID:
    async with Session() as db:
        apartment = Apartment(user_id=owner.id, name="Uy")
        db.add(apartment)
        await db.flush()
        room = Room(apartment_id=apartment.id, name="Oshxona", state={"furniture": [
            {"id": f"p{i}", "furniture_id": str(model_id), "name": "Eski nom", "unitPriceUzs": 1_000_000}
            for i, model_id in enumerate(model_ids)]})
        db.add(room)
        await db.commit()
        return room.id


async def test_the_estimate_reads_the_rows_as_they_are_now_and_writes_nothing(world):
    Session, user, project_id, stamp = world
    await _put(Session, user, project_id, stamp, BOTH)
    ids = {k: r.id for k, r in (await _rows(Session, user)).items()}
    room_id = await _room_with(Session, user, ids["Pol/floor"], ids["Tepa/wall"])
    async with Session() as db:
        saved = await db.get(Room, room_id)
        before = (saved.state, saved.updated_at)

    async def priced() -> dict[str, int]:
        async with Session() as db:
            room = await db.get(Room, room_id)
            estimate = compute_estimate(room, {}, {}, catalog=await load_estimate_catalog(db, room))
            assert not db.dirty  # a copy of the room would share its change tracking
            await db.commit()
            return {ln.label: ln.subtotal_uzs for ln in estimate.lines if ln.category == "jihoz"}

    assert await priced() == {"Jihoz: Pol": 5_100_001, "Jihoz: Tepa": 2_199_999}
    await _put(Session, user, project_id, stamp, [_piece("floor", name="Yangi", price_uzs=6_000_000)])
    assert await priced() == {"Jihoz: Yangi": 6_000_000}  # the wall half left the project
    async with Session() as db:
        room = await db.get(Room, room_id)
        # the Studio's next save names this stamp, and would be refused
        assert (room.state, room.updated_at) == before


async def test_someone_elses_made_piece_is_not_read_for_a_room(world):
    """Review focus 4: its name and price appear nowhere."""
    Session, user, project_id, stamp = world
    await _put(Session, user, project_id, stamp, BOTH)
    floor = (await _rows(Session, user))["Pol/floor"]
    stranger = User(id=uuid.uuid4(), language="uz", is_guest=False, username=f"begona{uuid.uuid4().hex[:8]}")
    async with Session() as db:
        db.add(stranger)
        await db.commit()
    try:
        theirs, own = await _room_with(Session, stranger, floor.id), await _room_with(Session, user, floor.id)
        async with Session() as db:
            room = await db.get(Room, theirs)
            assert await load_made_furniture(db, room) == {}
            estimate = compute_estimate(room, {}, {}, catalog=await load_estimate_catalog(db, room))
            assert [(ln.label, ln.unit_price_uzs) for ln in estimate.lines if ln.label.startswith("Jihoz")] == [
                ("Jihoz: Eski nom", 1_000_000)]
            assert await load_made_furniture(db, await db.get(Room, own)) == {
                made_catalog_key(str(floor.id)): MadePiece("Pol", 5_100_001, price_incomplete=False, is_empty=False)}
    finally:
        async with Session() as db:
            await db.execute(delete(User).where(User.id == stranger.id))
            await db.commit()


# --- the shared room -----------------------------------------------------------------------------

async def test_the_shared_room_has_only_the_shops_piece(world, monkeypatch):
    Session, user, project_id, stamp = world
    await _put(Session, user, project_id, stamp, [_piece("floor", name="Pol", price_uzs=5_100_001)])
    async with Session() as db:
        db.add(UserModel(user_id=user.id, name="Stul", storage_key="u/stul.glb", sha256="c" * 64, size_bytes=1,
                         content_type="model/gltf-binary"))
        await db.commit()
    own = [row.id for row in (await _rows(Session, user)).values()]
    assert len(own) == 2
    shop, token = uuid.uuid4(), uuid.uuid4().hex
    async with Session() as db:
        db.add(Furniture(id=shop, category="divan", name_uz="Divan", price_uzs=4_200_000, is_active=False))
        await db.commit()
    # Also the id of a row that was deleted, and one that only a browser knew.
    room_id = await _room_with(Session, user, own[0], shop, own[1], uuid.uuid4(), "V1StGXR8_Z5jdHi6B-myT")

    async def no_limit(*args):
        return None

    monkeypatch.setattr(room_share, "get_redis", lambda: None)
    monkeypatch.setattr(room_share, "_get_client_ip", lambda request: "test")
    monkeypatch.setattr(room_share, "_enforce_rate_limit", no_limit)
    try:
        async with Session() as db:
            (await db.get(Room, room_id)).share_token = token
            await db.commit()
            shared = await room_share.get_public_room(token, _request(), db)
    finally:
        async with Session() as db:
            await db.execute(delete(Furniture).where(Furniture.id == shop))
            await db.commit()
    assert [item["furniture_id"] for item in shared.state["furniture"]] == [str(shop)]
    assert "unitPriceUzs" not in shared.model_dump_json()
