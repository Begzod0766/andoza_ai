"""QA #6: the ten placeholder ustalar, and the one-off command that takes them out.

``app.seed_catalog`` and ``app.seeds`` used to insert five made-up craftsmen each
(phones +998901112201..05 and +998901111101..05) on every deploy. Those numbers may
belong to real subscribers, and the app shows a "call" button on every usta card.
The seeders no longer write ustalar (pinned in tests/test_seed_catalogs.py); this
file pins ``python -m app.remove_demo_ustalar``:

* it touches only a row whose (phone, name) is one of the ten seeded pairs AND whose
  ``owner_user_id`` is null — an usta a real user runs is never touched;
* a row with history (a lead or a portfolio item; both FKs are ON DELETE CASCADE, so
  a delete would silently take a user's request with it) is set ``is_active=false``
  instead of deleted;
* ``--dry-run`` writes nothing and leaves the cache alone;
* a real run drops the cached ``ustalar:*`` lists, so the app stops showing them
  at once rather than after the 10-minute TTL;
* running it twice is safe.

No database: ``_FakeSession`` interprets the few statements the command issues.
"""
from __future__ import annotations

import uuid

import pytest
from sqlalchemy.sql.elements import BinaryExpression

from app import remove_demo_ustalar as rdu
from app.core.cache import cache_get, cache_set
from app.models.lead import Lead
from app.models.usta import Usta
from app.models.usta_portfolio import UstaPortfolioItem

# ---------------------------------------------------------------------------
# In-memory session
# ---------------------------------------------------------------------------

class _Scalars:
    def __init__(self, rows):
        self._rows = rows

    def all(self):
        return list(self._rows)


class _Result:
    def __init__(self, rows):
        self._rows = rows

    def scalars(self):
        return _Scalars(self._rows)


class _FakeSession:
    def __init__(self, rows):
        self.rows = list(rows)
        self.deleted: list[object] = []
        self.commits = 0

    async def execute(self, stmt):
        desc = stmt.column_descriptions[0]
        entity = desc["entity"]
        where = stmt.whereclause
        assert isinstance(where, BinaryExpression), f"unsupported: {where}"
        col = where.left.name
        wanted = set(where.right.value)  # col.in_([...])
        matches = [
            r for r in self.rows
            if isinstance(r, entity) and getattr(r, col) in wanted
        ]
        if desc["expr"] is entity:  # select(Model)
            return _Result(matches)
        return _Result([getattr(r, desc["name"]) for r in matches])  # select(Model.col)

    async def delete(self, obj):
        self.rows.remove(obj)
        self.deleted.append(obj)

    async def commit(self):
        self.commits += 1

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


def _usta(phone: str, name: str, *, owner=None, active=True) -> Usta:
    return Usta(
        id=uuid.uuid4(), name=name, phone=phone, category="elektrik",
        owner_user_id=owner, is_active=active,
    )


def _demo_rows() -> list[Usta]:
    return [_usta(phone, name) for phone, name in rdu.DEMO_USTALAR]


def _ustalar(session) -> list[Usta]:
    return [r for r in session.rows if isinstance(r, Usta)]


# ---------------------------------------------------------------------------
# The list itself
# ---------------------------------------------------------------------------

def test_the_list_is_exactly_the_ten_seeded_placeholders():
    phones = {p for p, _ in rdu.DEMO_USTALAR}
    assert phones == {f"+99890111220{i}" for i in range(1, 6)} | {
        f"+99890111110{i}" for i in range(1, 6)
    }
    assert len(rdu.DEMO_USTALAR) == 10


# ---------------------------------------------------------------------------
# What a run touches
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_removes_all_ten_demo_rows_and_nothing_else():
    real = _usta("+998935550000", "Haqiqiy Usta")
    session = _FakeSession([*_demo_rows(), real])

    result = await rdu.remove_demo_ustalar(session, dry_run=False)

    assert len(result.deleted) == 10
    assert _ustalar(session) == [real]
    assert real.is_active is True


@pytest.mark.asyncio
async def test_an_usta_run_by_a_real_user_is_never_touched():
    """Same phone and name as a placeholder, but a user owns the profile now."""
    phone, name = rdu.DEMO_USTALAR[0]
    owned = _usta(phone, name, owner=uuid.uuid4())
    session = _FakeSession([owned])

    result = await rdu.remove_demo_ustalar(session, dry_run=False)

    assert result.deleted == [] and result.deactivated == []
    assert result.kept == [owned]
    assert _ustalar(session) == [owned] and owned.is_active is True


@pytest.mark.asyncio
async def test_a_renamed_row_on_a_demo_phone_is_kept():
    """An admin turned the row into someone else: not ours to delete any more."""
    phone, _ = rdu.DEMO_USTALAR[3]
    renamed = _usta(phone, "Boshqa Odam")
    session = _FakeSession([renamed])

    result = await rdu.remove_demo_ustalar(session, dry_run=False)

    assert result.kept == [renamed]
    assert _ustalar(session) == [renamed] and renamed.is_active is True


@pytest.mark.asyncio
async def test_a_row_with_leads_or_portfolio_is_deactivated_not_deleted():
    """Lead and UstaPortfolioItem cascade on delete: deactivate so their rows survive."""
    rows = _demo_rows()
    with_lead, with_photo = rows[0], rows[1]
    lead = Lead(id=uuid.uuid4(), usta_id=with_lead.id)
    photo = UstaPortfolioItem(id=uuid.uuid4(), usta_id=with_photo.id)
    session = _FakeSession([*rows, lead, photo])

    result = await rdu.remove_demo_ustalar(session, dry_run=False)

    assert set(map(id, result.deactivated)) == {id(with_lead), id(with_photo)}
    assert len(result.deleted) == 8
    assert with_lead in session.rows and with_lead.is_active is False
    assert with_photo in session.rows and with_photo.is_active is False
    assert lead in session.rows and photo in session.rows


@pytest.mark.asyncio
async def test_dry_run_changes_nothing():
    rows = _demo_rows()
    lead = Lead(id=uuid.uuid4(), usta_id=rows[0].id)
    session = _FakeSession([*rows, lead])

    result = await rdu.remove_demo_ustalar(session, dry_run=True)

    # It reports what a real run would do ...
    assert len(result.deleted) == 9 and len(result.deactivated) == 1
    # ... and does none of it.
    assert session.deleted == []
    assert len(_ustalar(session)) == 10
    assert all(u.is_active for u in _ustalar(session))


@pytest.mark.asyncio
async def test_running_twice_is_safe():
    rows = _demo_rows()
    lead = Lead(id=uuid.uuid4(), usta_id=rows[0].id)
    real = _usta("+998935550000", "Haqiqiy Usta")
    session = _FakeSession([*rows, lead, real])

    await rdu.remove_demo_ustalar(session, dry_run=False)
    second = await rdu.remove_demo_ustalar(session, dry_run=False)

    assert second.deleted == [] and second.deactivated == []
    assert second.already_inactive == [rows[0]]
    assert set(map(id, _ustalar(session))) == {id(rows[0]), id(real)}


# ---------------------------------------------------------------------------
# The command: commit and the Redis-cached list
# ---------------------------------------------------------------------------

CACHED_LIST = "ustalar:None:None:None:None"


@pytest.mark.asyncio
async def test_main_commits_and_drops_the_cached_lists(monkeypatch):
    session = _FakeSession(_demo_rows())
    monkeypatch.setattr(rdu, "AsyncSessionLocal", lambda: session)
    await cache_set(CACHED_LIST, [{"name": "Akmal Yusupov"}], ttl=600)
    await cache_set("materials:v2:x", [1], ttl=600)

    await rdu.main([])

    assert session.commits == 1
    assert _ustalar(session) == []
    assert await cache_get(CACHED_LIST) is None
    assert await cache_get("materials:v2:x") == [1]  # other caches untouched


@pytest.mark.asyncio
async def test_main_dry_run_neither_commits_nor_touches_the_cache(monkeypatch, capsys):
    session = _FakeSession(_demo_rows())
    monkeypatch.setattr(rdu, "AsyncSessionLocal", lambda: session)
    await cache_set(CACHED_LIST, [{"name": "Akmal Yusupov"}], ttl=600)

    await rdu.main(["--dry-run"])

    assert session.commits == 0
    assert len(_ustalar(session)) == 10
    assert await cache_get(CACHED_LIST) == [{"name": "Akmal Yusupov"}]
    out = capsys.readouterr().out
    assert "DRY RUN" in out and "+998901112201" in out
