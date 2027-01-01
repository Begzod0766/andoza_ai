"""The /mebel save guard and the guest cleanup against a real Postgres (see test_rooms_patch_race_pg.py
for how the database is found; skipped without one).

- Two saves that both read the same updated_at: only one may win.
- What is not an edit (making or revoking the workshop link for label QR codes) must not move
  updated_at, or the page's next save is refused by its own print.
- What "Kesildi" keeps (its rules, its layout) stays through any save, and the list does not read it.
- A page that knows of no band prices does not wipe them from the price book.
- A guest with only furniture work is not an "empty" guest (audit 2026-12-31, server-3)."""
from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.models.furniture_project import FurnitureProject
from app.models.mebel_offcut import MebelOffcut
from app.models.price_book import PriceBook
from app.models.user import User
from app.routers import mebel
from app.schemas.mebel import CutIn, PriceBookIn, ProjectIn, ProjectSummary
from app.tasks.maintenance import stale_guests_query
from tests.test_mebel import _data
from tests.test_rooms_patch_race_pg import _url

pytestmark = pytest.mark.skipif(_url() is None, reason="no Postgres (set GUEST_PG_TEST_URL or DATABASE_URL)")


@pytest.fixture
async def Session():
    engine = create_async_engine(_url(), poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            await conn.rollback()
    except Exception as exc:  # noqa: BLE001
        await engine.dispose()
        pytest.skip(f"Postgres not reachable: {type(exc).__name__}")
    yield async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    await engine.dispose()


@pytest.fixture
async def world(Session):
    user = User(id=uuid.uuid4(), language="uz", is_guest=False, username=f"mebel{uuid.uuid4().hex[:8]}")
    async with Session() as db:
        db.add(user)
        await db.flush()
        project = await mebel.create_project(ProjectIn(name="Asl", data=_data()), user, db)
        await db.commit()
    try:
        yield Session, user, project.id, project.updated_at
    finally:
        async with Session() as db:
            await db.execute(delete(User).where(User.id == user.id))
            await db.commit()


def _body(name, stamp):
    return ProjectIn(name=name, data=_data(), expected_updated_at=stamp)


async def _stored(Session, project_id):
    async with Session() as db:
        return (await db.execute(select(FurnitureProject).where(FurnitureProject.id == project_id))).scalar_one()


async def _save(world, name, stamp, *, started=None, wait=None, hold_s=0.0) -> str:
    Session, user, project_id, _ = world
    if wait is not None:
        await wait.wait()
    async with Session() as db:
        try:
            await mebel.update_project(project_id, _body(name, stamp), user, db)
            if started is not None:
                started.set()
            await asyncio.sleep(hold_s)
            await db.commit()
            return "ok"
        except HTTPException as exc:
            await db.rollback()
            return str(exc.status_code)


async def test_two_parallel_saves_of_one_copy_only_one_wins(world):
    Session, _, project_id, stamp = world
    first_wrote = asyncio.Event()
    results = await asyncio.wait_for(asyncio.gather(
        _save(world, "Birinchi", stamp, started=first_wrote, hold_s=0.5),
        _save(world, "Ikkinchi", stamp, wait=first_wrote),
    ), timeout=20)
    assert sorted(results) == ["409", "ok"]
    assert (await _stored(Session, project_id)).name == "Birinchi"


async def test_each_saves_answer_is_the_stamp_of_the_next(world):
    Session, user, project_id, stamp = world
    for name in ("Bir", "Ikki", "Uch"):
        async with Session() as db:
            saved = await mebel.update_project(project_id, _body(name, stamp), user, db)
            await db.commit()
            stamp = saved.updated_at
        assert (await _stored(Session, project_id)).updated_at == stamp
    assert (await _stored(Session, project_id)).name == "Uch"


async def test_the_workshop_link_is_not_an_edit(world):
    Session, user, project_id, stamp = world
    for operation in (mebel.create_workshop_link, mebel.revoke_workshop_link):
        async with Session() as db:
            await operation(project_id, user, db)
            await db.commit()
        row = await _stored(Session, project_id)
        assert bool(row.workshop_token) == (operation is mebel.create_workshop_link)
        assert row.updated_at == stamp
    assert await _save(world, "Yorliqdan keyin", stamp) == "ok"


async def test_revoking_the_link_during_a_save_does_not_bring_the_old_stamp_back(world):
    Session, user, project_id, stamp = world
    async with Session() as db:
        await mebel.create_workshop_link(project_id, user, db)
        await db.commit()
    wrote = asyncio.Event()

    async def revoke() -> None:
        await wrote.wait()
        async with Session() as db:
            await mebel.revoke_workshop_link(project_id, user, db)
            await db.commit()

    saved, _ = await asyncio.wait_for(asyncio.gather(
        _save(world, "Yangi", stamp, started=wrote, hold_s=0.5), revoke()), timeout=20)
    row = await _stored(Session, project_id)
    assert (saved, row.name, row.workshop_token) == ("ok", "Yangi", None)
    assert row.updated_at > stamp
    assert await _save(world, "Eski nusxadan", stamp) == "409"


async def test_kesildi_answers_with_the_stamp_the_next_save_needs(world):
    Session, user, project_id, stamp = world
    async with Session() as db:
        cut = await mebel.cut_project(project_id, CutIn(), user, db)
        await db.commit()
        answered = cut.updated_at
    assert (await _stored(Session, project_id)).updated_at == answered
    assert await _save(world, "Eski nusxadan", stamp) == "409"
    assert await _save(world, "Kesilgandan keyin", answered) == "ok"


async def test_kesildi_from_an_older_page_marks_nothing(world):
    Session, user, project_id, stamp = world
    assert await _save(world, "Telefonda", stamp) == "ok"
    async with Session() as db:
        with pytest.raises(HTTPException) as refused:
            await mebel.cut_project(project_id, CutIn(expected_updated_at=stamp), user, db)
        assert refused.value.status_code == 409
        await db.rollback()
    row = await _stored(Session, project_id)
    assert row.cut_at is None
    async with Session() as db:
        await mebel.cut_project(project_id, CutIn(expected_updated_at=row.updated_at), user, db)
        await db.commit()
    assert (await _stored(Session, project_id)).cut_at is not None


async def test_a_save_during_kesildi_keeps_the_rules_it_was_cut_by(world):
    """A page opened before the stamps names none: its save waits for the cut and leaves the number in."""
    Session, user, project_id, _ = world
    cut = asyncio.Event()

    async def kesildi() -> None:
        async with Session() as db:
            await mebel.cut_project(project_id, CutIn(rules=2), user, db)
            cut.set()
            await asyncio.sleep(0.5)
            await db.commit()

    _, saved = await asyncio.wait_for(asyncio.gather(kesildi(), _save(world, "Eski sahifadan", None, wait=cut)), timeout=20)
    row = await _stored(Session, project_id)
    assert (saved, row.name, row.cut_at is not None, row.data["cutRules"]) == ("ok", "Eski sahifadan", True, 2)


async def test_the_sawn_layout_stays_through_a_save_and_out_of_the_list(world):
    Session, user, project_id, _ = world
    layout = [{"material": "board", "materialId": None, "thickness": 18, "sheets": [{"stockId": "s", "placements": []}]}]
    async with Session() as db:
        await mebel.cut_project(project_id, CutIn(rules=2, layout=layout), user, db)
        await db.commit()
    assert await _save(world, "Eski sahifadan", None) == "ok"
    row = await _stored(Session, project_id)
    assert (row.name, row.data["cutRules"], row.data["cutLayout"]) == ("Eski sahifadan", 2, layout)
    async with Session() as db:
        [listed] = await mebel.list_projects(user, db)
    assert listed.data == {k: v for k, v in row.data.items() if k != "cutLayout"}
    summary = ProjectSummary.model_validate(listed)
    assert (summary.id, summary.name, summary.updated_at, summary.cut_at) == (row.id, row.name, row.updated_at, row.cut_at)
    assert summary.cabinets == len(_data()["cabinets"])


async def test_a_price_book_saved_by_an_older_page_keeps_the_band_prices(world):
    Session, user, _, _ = world

    async def put(data):
        async with Session() as db:
            answered = await mebel.put_price_book(PriceBookIn(data=data), user, db)
            await db.commit()
        async with Session() as db:
            assert await mebel.get_price_book(user, db) == answered
        return answered

    bands = {"0.4": 900, "0.8": None, "1": None, "2": 2500}
    # the first save, by a page of either kind
    assert await put({"markupPercent": 10}) == {"markupPercent": 10}
    assert await put({"markupPercent": 15}) == {"markupPercent": 15}
    assert await put({"markupPercent": 20, "bandPerMeter": bands}) == {"markupPercent": 20, "bandPerMeter": bands}
    assert await put({"markupPercent": 30, "cutPerSheet": 1}) == {"markupPercent": 30, "cutPerSheet": 1, "bandPerMeter": bands}
    # one that knows them can clear them
    assert (await put({"markupPercent": 30, "bandPerMeter": {"2": None}}))["bandPerMeter"] == {"2": None}


# --- the guest cleanup -------------------------------------------------------------------------

NOW = datetime(2026, 12, 31, 4, 0, tzinfo=timezone.utc)


@pytest.fixture
async def guests(Session):
    """Guests idle 15 days, and 101 days, by what they own."""
    made: dict[str, uuid.UUID] = {}

    async def add(name: str, days: int, *owned) -> None:
        user = User(id=uuid.uuid4(), language="uz", is_guest=True, last_seen_at=NOW - timedelta(days=days))
        async with Session() as db:
            db.add(user)
            await db.flush()
            for make in owned:
                db.add(make(user.id))
            await db.commit()
        made[name] = user.id

    try:
        yield add, made
    finally:
        async with Session() as db:
            await db.execute(delete(User).where(User.id.in_(made.values())))
            await db.commit()


async def _due(Session, made) -> set[str]:
    async with Session() as db:
        ids: set = set()
        after = None
        while True:
            page = list((await db.execute(stale_guests_query(NOW, after_id=after))).scalars())
            ids.update(page)
            if len(page) < 200:
                break
            after = page[-1]
    return {name for name, uid in made.items() if uid in ids}


async def test_a_guest_with_furniture_work_is_not_empty(Session, guests):
    add, made = guests
    project = lambda uid: FurnitureProject(user_id=uid, name="Shkaf", data=_data())  # noqa: E731
    offcut = lambda uid: MebelOffcut(user_id=uid, material="board", thickness=18, length=800, width=600)  # noqa: E731
    prices = lambda uid: PriceBook(user_id=uid, data={"cutPerSheet": 40000})  # noqa: E731
    await add("hech narsa yo'q", 15)
    await add("loyiha", 15, project)
    await add("qoldiq", 15, offcut)
    await add("narx daftari", 15, prices)
    # the longer limit still holds for them
    await add("loyiha, 101 kun", 101, project, offcut, prices)
    assert await _due(Session, made) == {"hech narsa yo'q", "loyiha, 101 kun"}
