"""The CC0 (Poly Haven) models: their data file, and the seed that adds them to the catalog.

The data pins what the studio relies on: valid category / room / placement / yaw, a model and a
card picture on disk for every row, sizes in centimetres, names the studio reads as the right kind
of piece (``infer_role``), and the lamps (catalog version 2) hung from the ceiling or on a wall, with names the
AI designer reads as lights and leaves out of its furniture. The seed runs once
per catalog version, never adds a name twice, and takes its uploads back out when it fails.

No database: ``_FakeSession`` answers the few statements the seed issues.
"""
from __future__ import annotations

import json
import struct
import uuid

import pytest
from sqlalchemy.sql.elements import BinaryExpression, BooleanClauseList, Null

from app import seed_cc0_models as cc0
from app.models.furniture import Furniture
from app.models.seed_marker import SeedMarker
from app.schemas.admin_catalog import FURNITURE_CATEGORIES, FURNITURE_STYLES, PLACEMENTS, ROOM_TYPES
from app.services.ai_designer import _LIGHT_LIKE, infer_role

CATALOG = cc0.load_catalog()
ITEMS = CATALOG["items"]


# ---------------------------------------------------------------------------
# The data file
# ---------------------------------------------------------------------------

def test_every_row_is_a_valid_catalog_piece():
    assert len(ITEMS) == 22
    assert CATALOG["version"] == 3
    assert len({i["slug"] for i in ITEMS}) == len(ITEMS)
    assert len({i["name_uz"] for i in ITEMS}) == len(ITEMS)
    for item in ITEMS:
        assert 1 <= cc0.item_since(item) <= CATALOG["version"], item["slug"]
        assert item["category"] in FURNITURE_CATEGORIES, item["slug"]
        assert item["room_type"] is None or item["room_type"] in ROOM_TYPES, item["slug"]
        assert item["placement"] in PLACEMENTS, item["slug"]
        assert item["model_yaw"] in (0, 90, 180, 270), item["slug"]
        assert set(item["styles"]) <= set(FURNITURE_STYLES), item["slug"]
        # Poly Haven's (v1, v2) or poly.pizza's CC0 models (v3: Kenney, Quaternius, MilkAndBanana).
        assert item["source"].startswith(("https://polyhaven.com/a/", "https://poly.pizza/m/")), item["slug"]
        assert len(item["name_uz"]) <= 200
        # Centimetres, not metres: a nightstand is tens of cm, nothing is over 2.5 m.
        for field in ("footprint_w", "footprint_d", "height_cm"):
            assert 2 <= item[field] <= 250, (item["slug"], field)


def test_every_row_has_its_model_and_picture_on_disk():
    for item in ITEMS:
        glb = (cc0.DATA_DIR / "models" / f"{item['slug']}.glb").read_bytes()
        magic, version, length = struct.unpack("<4sII", glb[:12])
        assert magic == b"glTF" and version == 2 and length == len(glb), item["slug"]
        assert len(glb) < 2 * 1024 * 1024, item["slug"]  # 1k textures keep each model small
        thumb = (cc0.DATA_DIR / "thumbs" / f"{item['slug']}.jpg").read_bytes()
        assert thumb[:3] == b"\xff\xd8\xff", item["slug"]


def test_names_read_as_the_piece_they_are():
    roles = {i["slug"]: infer_role(i["category"], i["name_uz"]) for i in ITEMS if i["category"] != "lampa"}
    assert roles["classicnightstand_01"] == roles["painted_wooden_nightstand"] == "nightstand"
    assert roles["modern_coffee_table_01"] == roles["coffee_table_round_01"] == "coffee_table"
    assert roles["modern_wooden_cabinet"] == "tv_unit"
    assert roles["schooldesk_01"] == "desk"
    for slug in ("drawer_cabinet", "vintage_wooden_drawer_01", "wooden_bookshelf_worn",
                 "wooden_display_shelves_01", "painted_wooden_cabinet"):
        assert roles[slug] == "shelf", slug
    # The only plumbing is v3's basin on its drawers (a sink: Jihozlar, its fitting priced); the
    # bathroom mirror and the mirror cabinet stay in Mebel.
    plumbing = {s: r for s, r in roles.items() if r in {"bathtub", "sink", "toilet", "shower", "bidet"}}
    assert plumbing == {"hammom-tumba-rakovina": "sink"}
    assert roles["ikki-qavatli-karavot"] == "bed"
    assert roles["hammom-oynali-shkafcha"] == roles["oshxona-osma-shkaf-2"] == "wardrobe"


def test_the_lamps_hang_and_come_in_version_2():
    # The studio hangs a catalog lamp (2026-12-06): "shift" from the ceiling, its top at the ceiling,
    # "devor" on a wall as a hung piece. They came with catalog version 2, for every room.
    lamps = {i["slug"]: i for i in ITEMS if i["category"] == "lampa"}
    assert {s: (i["placement"], i["since"], i["room_type"]) for s, i in lamps.items()} == {
        "chandelier_02": ("shift", 2, None),
        "modern_ceiling_lamp_01": ("shift", 2, None),
        "industrial_wall_sconce": ("devor", 2, None),
    }
    assert {s: (i["footprint_w"], i["footprint_d"], i["height_cm"]) for s, i in lamps.items()} == {
        "chandelier_02": (68.0, 62.0, 85.0),
        "modern_ceiling_lamp_01": (43.0, 43.0, 95.0),
        "industrial_wall_sconce": (15.0, 25.0, 34.0),
    }
    # Only a lamp hangs from the ceiling, and every version-1 row is still there.
    assert all(i["category"] == "lampa" for i in ITEMS if i["placement"] == "shift")
    assert sum(1 for i in ITEMS if cc0.item_since(i) == 1) == 13
    # A lamp's name reads as a light: the AI designer leaves it out of its furniture (it lights a
    # room with the studio's own fixtures); no other name does.
    assert all(_LIGHT_LIKE.search(i["name_uz"]) for i in lamps.values())
    assert not any(_LIGHT_LIKE.search(i["name_uz"]) for i in ITEMS if i["category"] != "lampa")


# ---------------------------------------------------------------------------
# The seed
# ---------------------------------------------------------------------------

def _criteria(clause) -> list[tuple[str, object]]:
    if clause is None:
        return []
    if isinstance(clause, BooleanClauseList):
        return [pair for c in clause.clauses for pair in _criteria(c)]
    assert isinstance(clause, BinaryExpression), clause
    right = clause.right
    return [(clause.left.name, None if isinstance(right, Null) else right.value)]


class _Result:
    def __init__(self, rows):
        self._rows = rows

    def scalars(self):
        return self

    def all(self):
        return list(self._rows)


class _FakeSession:
    def __init__(self) -> None:
        self.rows: list[object] = []
        self.fail_on_flush: int | None = None
        self.flushes = 0

    def _match(self, stmt):
        entity = stmt.column_descriptions[0]["entity"]
        wanted = _criteria(stmt.whereclause)
        return [r for r in self.rows if isinstance(r, entity) and all(getattr(r, c) == v for c, v in wanted)]

    async def scalar(self, stmt):
        found = self._match(stmt)
        return found[0] if found else None

    async def execute(self, stmt):
        return _Result(self._match(stmt))

    def add(self, row) -> None:
        if isinstance(row, Furniture):
            row.id = uuid.uuid4()
        self.rows.append(row)

    async def flush(self) -> None:
        self.flushes += 1
        if self.fail_on_flush is not None and self.flushes >= self.fail_on_flush:
            raise RuntimeError("database went away")

    async def delete(self, row) -> None:
        self.rows.remove(row)

    def of(self, model) -> list:
        return [r for r in self.rows if isinstance(r, model)]

    def begin(self):
        return _Ctx(None)


class _Ctx:
    def __init__(self, value):
        self.value = value

    async def __aenter__(self):
        return self.value

    async def __aexit__(self, *exc):
        return False


@pytest.fixture
def env(monkeypatch):
    session, uploads, deleted, queued = _FakeSession(), [], [], []

    async def fake_upload(data: bytes, key: str, content_type: str = "") -> str:
        assert data and key.startswith("furniture/cc0/")
        assert content_type == ("model/gltf-binary" if key.endswith(".glb") else "image/jpeg")
        uploads.append(key)
        return f"/media/{key}"

    async def fake_delete(key):
        deleted.append(key)

    async def fake_after_commit(ids):
        queued.extend(ids)

    monkeypatch.setattr(cc0, "AsyncSessionLocal", lambda: _Ctx(session))
    monkeypatch.setattr(cc0, "upload_file", fake_upload)
    monkeypatch.setattr(cc0, "delete_file", fake_delete)
    monkeypatch.setattr(cc0, "_after_commit", fake_after_commit)
    return session, uploads, deleted, queued


async def test_the_seed_adds_every_model_once(env):
    session, uploads, _, queued = env
    result = await cc0.seed_cc0_models()
    assert result["status"] == "seeded" and result["furniture"] == len(ITEMS)
    rows = session.of(Furniture)
    assert len(rows) == len(ITEMS) and len(uploads) == 2 * len(ITEMS)
    assert sorted(queued) == sorted(str(r.id) for r in rows)  # each gets its compressed copy
    by_name = {r.name_uz: r for r in rows}
    for item in ITEMS:
        row = by_name[item["name_uz"]]
        assert row.store_id is None and row.price_uzs is None
        assert row.status == "approved" and row.is_active
        assert row.glb_key.endswith(".glb") and row.thumbnail_key.endswith("_thumb.jpg")
        assert (row.room_type, row.placement, row.model_yaw) == (item["room_type"], item["placement"], item["model_yaw"])
        assert row.styles_source == "manual"
    assert [m.key for m in session.of(SeedMarker)] == ["cc0_models_v3"]

    again = await cc0.seed_cc0_models()
    assert again == {"status": "already_seeded", "version": 3}
    assert len(session.of(Furniture)) == len(ITEMS)


async def test_a_database_at_version_1_gets_the_lamps_and_the_v3_pieces(env):
    session, uploads, *_ = env
    session.rows.append(SeedMarker(key="cc0_models_v1"))
    result = await cc0.seed_cc0_models()
    assert result["status"] == "seeded" and result["from_version"] == 1 and result["furniture"] == 9
    lamps = sorted(r.name_uz for r in session.of(Furniture) if r.category == "lampa")
    assert lamps == ["Bra chiroq, loft", "Osma chiroq, shar plafon", "Qandil chiroq, klassik"]
    assert len(uploads) == 18


async def test_a_database_at_version_2_gets_only_the_poly_pizza_pieces(env):
    # Prod had v2 (Poly Haven's 16) when v3 shipped: the deploy adds the six poly.pizza models.
    session, uploads, *_ = env
    session.rows.append(SeedMarker(key="cc0_models_v2"))
    result = await cc0.seed_cc0_models()
    assert result == {"status": "seeded", "from_version": 2, "version": 3, "furniture": 6, "existing": 0}
    assert sorted(r.name_uz for r in session.of(Furniture)) == sorted(
        i["name_uz"] for i in ITEMS if cc0.item_since(i) == 3)
    assert len(uploads) == 12


async def test_a_deleted_model_is_not_put_back(env):
    session, *_ = env
    await cc0.seed_cc0_models()
    await session.delete(session.of(Furniture)[0])
    await cc0.seed_cc0_models()
    assert len(session.of(Furniture)) == len(ITEMS) - 1


async def test_a_name_already_in_the_catalog_is_skipped(env):
    session, uploads, *_ = env
    session.rows.append(Furniture(id=uuid.uuid4(), store_id=None, name_uz=ITEMS[0]["name_uz"], category="shkaf"))
    result = await cc0.seed_cc0_models()
    assert result["existing"] == 1 and result["furniture"] == len(ITEMS) - 1
    assert len(uploads) == 2 * (len(ITEMS) - 1)


async def test_a_dry_run_writes_nothing(env):
    session, uploads, *_ = env
    result = await cc0.seed_cc0_models(dry_run=True)
    assert result["status"] == "dry_run" and result["furniture"] == len(ITEMS)
    assert session.rows == [] and uploads == []


async def test_a_failed_seed_takes_its_files_back(env):
    session, uploads, deleted, queued = env
    session.fail_on_flush = 3
    with pytest.raises(RuntimeError):
        await cc0.seed_cc0_models()
    assert uploads and sorted(deleted) == sorted(uploads)
    assert queued == []


def test_the_v3_pieces_are_real_size_and_where_they_belong():
    # The owner's missing list (2026-12-06): sizes in cm as asked, a wall piece hangs.
    v3 = {i["slug"]: i for i in ITEMS if cc0.item_since(i) == 3}
    size = {s: (i["footprint_w"], i["footprint_d"], i["height_cm"]) for s, i in v3.items()}
    assert size["kir-mashina"] == (60.0, 60.0, 85.0) and v3["kir-mashina"]["room_type"] == "hammom"
    assert size["gaz-plita"] == (60.0, 60.0, 85.0) and v3["gaz-plita"]["room_type"] == "oshxona"
    assert 60 <= size["hammom-tumba-rakovina"][0] <= 80 and size["hammom-tumba-rakovina"][2] == 85.0
    assert {s for s, i in v3.items() if i["placement"] == "devor"} == {"hammom-oynali-shkafcha", "oshxona-osma-shkaf-2"}
    for item in v3.values():
        glb = (cc0.DATA_DIR / "models" / f"{item['slug']}.glb").read_bytes()
        (json_len,) = struct.unpack("<I", glb[12:16])
        gltf = json.loads(glb[20:20 + json_len])
        tris = sum(gltf["accessors"][p["indices"]]["count"] // 3 for m in gltf["meshes"] for p in m["primitives"])
        assert tris <= 100_000 and not gltf.get("skins") and not gltf.get("animations"), item["slug"]
