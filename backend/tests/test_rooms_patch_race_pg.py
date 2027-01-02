"""PATCH /rooms/{id} with expected_updated_at against a real Postgres: two saves that both read
the same updated_at race, and only one may win (tashqi tahlil 01, 2026-12-20).

Without a row lock the second save read the old updated_at before the first one committed, passed
the check and then overwrote it. Needs a migrated database (CI's DATABASE_URL, or
GUEST_PG_TEST_URL locally); skipped otherwise. Rows are committed for real (the race needs two
transactions), then deleted at the end.
"""
from __future__ import annotations

import asyncio
import os
import uuid
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.models.apartment import Apartment
from app.models.room import Room
from app.models.user import User
from app.routers.rooms import update_room
from app.schemas.room import RoomUpdate

_PLACEHOLDER = "postgresql+asyncpg://test:test@localhost/test"


def _url() -> str | None:
    url = os.environ.get("GUEST_PG_TEST_URL")
    if url:
        return url
    url = os.environ.get("DATABASE_URL")
    return None if not url or url == _PLACEHOLDER else url


pytestmark = pytest.mark.skipif(_url() is None, reason="no Postgres (set GUEST_PG_TEST_URL or DATABASE_URL)")


@pytest.fixture
async def world():
    engine = create_async_engine(_url(), poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            await conn.rollback()
    except Exception as exc:  # noqa: BLE001
        await engine.dispose()
        pytest.skip(f"Postgres not reachable: {type(exc).__name__}")
    Session = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    user = User(id=uuid.uuid4(), language="uz", is_guest=False, username=f"race{uuid.uuid4().hex[:8]}")
    async with Session() as db:
        db.add(user)
        await db.flush()
        apt = Apartment(user_id=user.id, name="Uy")
        db.add(apt)
        await db.flush()
        room = Room(apartment_id=apt.id, name="Asl")
        db.add(room)
        await db.commit()
        ids = {"user": user, "apartment": apt.id, "room": room.id, "stamp": room.updated_at}
    try:
        yield Session, ids
    finally:
        async with Session() as db:
            await db.execute(delete(Room).where(Room.apartment_id == ids["apartment"]))
            await db.execute(delete(Apartment).where(Apartment.id == ids["apartment"]))
            await db.execute(delete(User).where(User.id == user.id))
            await db.commit()
        await engine.dispose()


async def _save(Session, ids, name: str, started: asyncio.Event | None, wait: asyncio.Event | None,
                hold_s: float) -> str:
    """One PATCH as get_db runs it: the route, then commit (or rollback on an HTTPException)."""
    if wait is not None:
        await wait.wait()
    async with Session() as db:
        try:
            body = RoomUpdate(name=name, expected_updated_at=ids["stamp"])
            await update_room(ids["room"], body, db, ids["user"], MagicMock())
            if started is not None:
                started.set()
            await asyncio.sleep(hold_s)
            await db.commit()
            return "ok"
        except HTTPException as exc:
            await db.rollback()
            if started is not None:
                started.set()
            return str(exc.status_code)


async def test_two_parallel_saves_from_the_same_read_only_one_wins(world):
    Session, ids = world
    first_wrote = asyncio.Event()
    # The second save starts while the first is written but not yet committed.
    results = await asyncio.wait_for(asyncio.gather(
        _save(Session, ids, "Birinchi", first_wrote, None, 0.5),
        _save(Session, ids, "Ikkinchi", None, first_wrote, 0.0),
    ), timeout=20)
    assert sorted(results) == ["409", "ok"], results
    async with Session() as db:
        name = (await db.execute(select(Room.name).where(Room.id == ids["room"]))).scalar_one()
    assert name == "Birinchi"


async def test_sequential_save_with_the_returned_stamp_passes(world):
    Session, ids = world
    async with Session() as db:
        out = await update_room(ids["room"], RoomUpdate(name="Bir", expected_updated_at=ids["stamp"]),
                                db, ids["user"], MagicMock())
        await db.commit()
    async with Session() as db:
        stored = (await db.execute(select(Room.updated_at).where(Room.id == ids["room"]))).scalar_one()
    assert stored != ids["stamp"]
    async with Session() as db:
        await update_room(ids["room"], RoomUpdate(name="Ikki", expected_updated_at=stored),
                          db, ids["user"], MagicMock())
        await db.commit()
    async with Session() as db:
        name = (await db.execute(select(Room.name).where(Room.id == ids["room"]))).scalar_one()
    assert name == "Ikki"
    assert out is not None


async def test_thumbnail_upload_keeps_updated_at(world):
    """The studio uploads a new card picture after every save: it is not an edit, so it must not move
    updated_at, or the studio's next guarded save is refused by its own picture."""
    from unittest.mock import AsyncMock, patch

    from app.routers.rooms import upload_room_thumbnail

    Session, ids = world
    file = MagicMock()
    file.content_type = "image/jpeg"
    file.read = AsyncMock(return_value=b"\xff\xd8jpeg")
    with patch("app.routers.rooms.upload_file", new=AsyncMock(return_value="thumbnails/x.jpg")):
        async with Session() as db:
            await upload_room_thumbnail(ids["room"], file, db, ids["user"], MagicMock())
            await db.commit()
    async with Session() as db:
        row = (await db.execute(select(Room.updated_at, Room.thumbnail_key).where(Room.id == ids["room"]))).one()
    assert row.thumbnail_key is not None
    assert row.updated_at == ids["stamp"]


async def test_answers_in_the_scan_sheet_keep_updated_at(world):
    """«Xonaga qo'shish» adds the furniture on the page and sends these at once; the studio's save of it comes two
    seconds later, over the version the page had. They moved it, and one device was asked about another one."""
    from app.routers.room_scan_review import (
        CheckAnswerBody, ReviewBody, room_scan_check_answer, room_scan_finish_review, room_scan_review,
    )

    Session, ids = world
    check = {"code": "window_floor_to_ceiling", "status": "unconfirmed", "stage": "geometry", "values": {},
             "target": {"type": "opening", "wall_id": "1", "element_id": "w1", "kind": "deraza"}}
    async with Session() as db:
        room = await db.get(Room, ids["room"])
        room.room_scan = {"objects": [], "checks": [check]}
        await db.commit()
        await db.refresh(room)
        ids["stamp"] = room.updated_at
    curtain = CheckAnswerBody(code=check["code"], wall_id="1", element_id="w1", answer="curtain")
    for answer in (
        lambda db: room_scan_review(ids["room"], ReviewBody(imported=True), ids["user"], db),
        lambda db: room_scan_finish_review(ids["room"], ids["user"], db),
        lambda db: room_scan_check_answer(ids["room"], curtain, ids["user"], db),
    ):
        async with Session() as db:
            await answer(db)
            await db.commit()
        async with Session() as db:
            row = (await db.execute(select(Room.updated_at, Room.room_scan).where(Room.id == ids["room"]))).one()
        assert row.updated_at == ids["stamp"]
    assert row.room_scan["review_done"] and row.room_scan["finish_review_done"]
    assert row.room_scan["checks"][0]["answer"] == "curtain"

    assert await _save(Session, ids, "Divan bilan", None, None, 0) == "ok"


async def test_sharing_and_revoking_preserve_the_guarded_design_revision(world):
    from app.routers.room_share import create_share_link, revoke_share_link

    Session, ids = world
    for operation in (create_share_link, revoke_share_link):
        async with Session() as db:
            await operation(ids["room"], ids["user"], db)
            await db.commit()
        async with Session() as db:
            row = (await db.execute(
                select(Room.updated_at, Room.share_token).where(Room.id == ids["room"])
            )).one()
            assert bool(row.share_token) == (operation is create_share_link)
            assert row.updated_at == ids["stamp"]

    assert await _save(Session, ids, "Renamed", None, None, 0) == "ok"


async def test_opening_room_survives_edits_and_skips_a_removed_room(world):
    from app.routers.apartments import get_apartment

    Session, ids = world
    async with Session() as db:
        sibling = Room(apartment_id=ids["apartment"], name="Yangi")
        db.add(sibling)
        await db.commit()
        sibling_id = sibling.id
    async with Session() as db:
        apt = await get_apartment(ids["apartment"], db, ids["user"], MagicMock())
        assert apt.rooms[0].id == sibling_id
        assert apt.first_room_id == ids["room"]
        first = await db.get(Room, ids["room"])
        first.name = "Yangilangan"
        await db.commit()
    async with Session() as db:
        apt = await get_apartment(ids["apartment"], db, ids["user"], MagicMock())
        assert apt.first_room_id == ids["room"]
        first = await db.get(Room, ids["room"])
        first.deleted = True
        await db.commit()
    async with Session() as db:
        apt = await get_apartment(ids["apartment"], db, ids["user"], MagicMock(), include_deleted=True)
        assert apt.first_room_id == sibling_id
