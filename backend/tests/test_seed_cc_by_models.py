"""The CC BY 4.0 (Sketchfab) models: their data file, the seed, and the credits the licence asks for.

CC BY lets us use a model only if its author is credited where it is used, so every row must carry
a complete credit (``furniture.attribution``) and ``GET /model-credits`` (the /mualliflar page)
must list it. The seed itself behaves as the CC0 one: once per catalog version, never a name
twice, its uploads taken back out when it fails.

No database: ``_FakeSession`` (from the CC0 tests) answers the few statements the seed issues.
"""
from __future__ import annotations

import json
import struct
import uuid
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient

from app import seed_cc0_models as cc0
from app import seed_cc_by_models as ccby
from app.database import get_db
from app.main import app
from app.models.furniture import Furniture
from app.models.seed_marker import SeedMarker
from app.schemas.admin_catalog import FURNITURE_CATEGORIES, FURNITURE_STYLES, PLACEMENTS, ROOM_TYPES
from app.services.ai_designer import _LIGHT_LIKE, infer_role
from app.services.model_credits import studio_asset_credits
from tests.test_seed_cc0_models import _Ctx, _FakeSession, _Result

CATALOG = ccby.load_catalog(ccby.DATA_DIR)
ITEMS = CATALOG["items"]


# ---------------------------------------------------------------------------
# The data file
# ---------------------------------------------------------------------------

def test_every_row_is_a_valid_catalog_piece():
    assert len(ITEMS) == 13
    assert len({i["slug"] for i in ITEMS}) == len(ITEMS)
    assert len({i["name_uz"] for i in ITEMS}) == len(ITEMS)
    for item in ITEMS:
        assert item["category"] in FURNITURE_CATEGORIES, item["slug"]
        assert item["room_type"] is None or item["room_type"] in ROOM_TYPES, item["slug"]
        assert item["placement"] in PLACEMENTS, item["slug"]
        # The GLBs were turned so their front faces +Z: no turn left for the studio.
        assert item["model_yaw"] == 0, item["slug"]
        assert set(item["styles"]) <= set(FURNITURE_STYLES), item["slug"]
        assert len(item["name_uz"]) <= 200
        for field in ("footprint_w", "footprint_d", "height_cm"):
            assert 20 <= item[field] <= 250, (item["slug"], field)


def test_no_name_clashes_with_the_cc0_models():
    # The seeds skip a name already in the catalog: a clash would silently drop a model.
    assert not {i["name_uz"] for i in ITEMS} & {i["name_uz"] for i in cc0.load_catalog()["items"]}


def test_every_row_has_its_model_and_picture_on_disk():
    for item in ITEMS:
        glb = (ccby.DATA_DIR / "models" / f"{item['slug']}.glb").read_bytes()
        magic, version, length = struct.unpack("<4sII", glb[:12])
        assert magic == b"glTF" and version == 2 and length == len(glb), item["slug"]
        assert len(glb) < 2 * 1024 * 1024, item["slug"]
        thumb = (ccby.DATA_DIR / "thumbs" / f"{item['slug']}.jpg").read_bytes()
        assert thumb[:3] == b"\xff\xd8\xff", item["slug"]


def test_no_model_moves_by_itself():
    # The studio draws a model as it stands: a skinned part (Sketchfab's wardrobe doors had bones)
    # came apart from its piece and stood alone in the room, so skins are baked in and the
    # animations dropped.
    for item in ITEMS:
        glb = (ccby.DATA_DIR / "models" / f"{item['slug']}.glb").read_bytes()
        (json_len,) = struct.unpack("<I", glb[12:16])
        gltf = json.loads(glb[20:20 + json_len])
        assert not gltf.get("skins") and not gltf.get("animations"), item["slug"]


def test_every_row_credits_its_author():
    assert CATALOG["license"] == "CC BY 4.0"
    assert CATALOG["license_url"] == "https://creativecommons.org/licenses/by/4.0/"
    for item in ITEMS:
        assert item["title"].strip() and item["author"].strip(), item["slug"]
        assert item["source_url"].startswith(("https://sketchfab.com/3d-models/", "https://poly.pizza/m/")), item["slug"]
        credit = ccby.attribution(CATALOG, item)
        assert set(credit) == {"title", "author", "source_url", "license", "license_url"}
        assert all(credit.values()), item["slug"]


def test_names_read_as_the_piece_they_are():
    roles = {i["slug"]: infer_role(i["category"], i["name_uz"]) for i in ITEMS}
    assert roles["bolalar-karavoti"] == "bed"
    # The basins are plumbing: the studio offers them in Jihozlar, the estimate prices their fitting.
    assert roles["hammom-tumba-1"] == roles["hammom-tumba-2"] == "sink"
    assert roles["tv-tumba"] == "tv_unit"
    assert roles["shkaf-oynali"] == roles["oshxona-osma-shkaf"] == "wardrobe"
    assert roles["oyoq-kiyim-javoni"] == roles["oyinchoq-javoni"] == "shelf"
    assert roles["bolalar-shkafi"] == "wardrobe"
    assert roles["trelyaj"] == roles["vityajka-1"] == roles["vityajka-orol"] == "decor"
    assert not any(_LIGHT_LIKE.search(i["name_uz"]) for i in ITEMS)


def test_the_wall_pieces_hang_on_the_wall():
    hung = {i["slug"] for i in ITEMS if i["placement"] == "devor"}
    assert hung == {"oshxona-osma-shkaf", "vityajka-1", "konditsioner"}


def test_the_island_hood_hangs_from_the_ceiling():
    # Catalog v2 (2026-12-06): the studio hangs a `shift` piece with its top at the ceiling (#500),
    # and offers a kitchen's on the ceiling ring's «Mebel». It is no lamp, so not under «Chiroq».
    (hood,) = [i for i in ITEMS if i["placement"] == "shift"]
    assert hood["slug"] == "vityajka-orol" and hood["room_type"] == "oshxona"
    assert hood["category"] != "lampa" and ccby.item_since(hood) == 2
    assert not _LIGHT_LIKE.search(hood["name_uz"])
    # Its chimney stands on the middle of the canopy: wider than deep, as an island hood is.
    assert hood["footprint_w"] > hood["footprint_d"]
    assert all(ccby.item_since(i) in (1, 3) for i in ITEMS if i is not hood)


# ---------------------------------------------------------------------------
# The seed
# ---------------------------------------------------------------------------

@pytest.fixture
def env(monkeypatch):
    session, uploads, deleted, queued = _FakeSession(), [], [], []

    async def fake_upload(data: bytes, key: str, content_type: str = "") -> str:
        assert data and key.startswith("furniture/cc-by/")
        assert content_type == ("model/gltf-binary" if key.endswith(".glb") else "image/jpeg")
        uploads.append(key)
        return f"/media/{key}"

    async def fake_delete(key):
        deleted.append(key)

    async def fake_after_commit(ids):
        queued.extend(ids)

    monkeypatch.setattr(ccby, "AsyncSessionLocal", lambda: _Ctx(session))
    monkeypatch.setattr(ccby, "upload_file", fake_upload)
    monkeypatch.setattr(ccby, "delete_file", fake_delete)
    monkeypatch.setattr(ccby, "_after_commit", fake_after_commit)
    return session, uploads, deleted, queued


async def test_the_seed_adds_every_model_once_with_its_credit(env):
    session, uploads, _, queued = env
    result = await ccby.seed_cc_by_models()
    assert result["status"] == "seeded" and result["furniture"] == len(ITEMS)
    rows = session.of(Furniture)
    assert len(rows) == len(ITEMS) and len(uploads) == 2 * len(ITEMS)
    assert sorted(queued) == sorted(str(r.id) for r in rows)
    by_name = {r.name_uz: r for r in rows}
    for item in ITEMS:
        row = by_name[item["name_uz"]]
        assert row.store_id is None and row.price_uzs is None
        assert row.status == "approved" and row.is_active and row.styles_source == "manual"
        assert (row.room_type, row.placement, row.model_yaw) == (item["room_type"], item["placement"], 0)
        assert row.attribution == ccby.attribution(CATALOG, item)
    assert [m.key for m in session.of(SeedMarker)] == ["cc_by_models_v3"]

    again = await ccby.seed_cc_by_models()
    assert again == {"status": "already_seeded", "version": 3}
    assert len(session.of(Furniture)) == len(ITEMS)


async def test_its_marker_is_its_own(env):
    # The CC0 seed's marker does not count as this one's, nor the other way round.
    session, *_ = env
    session.rows.append(SeedMarker(key="cc0_models_v5"))
    result = await ccby.seed_cc_by_models()
    assert result["status"] == "seeded"
    assert sorted(m.key for m in session.of(SeedMarker)) == ["cc0_models_v5", "cc_by_models_v3"]



async def test_a_database_at_v2_gets_only_the_v3_models(env):
    # Prod has v2 (the nine models and the island hood) when v3 ships: the deploy adds the three
    # poly.pizza models alone.
    session, uploads, _, queued = env
    session.rows.append(SeedMarker(key="cc_by_models_v2"))
    result = await ccby.seed_cc_by_models()
    assert result == {"status": "seeded", "from_version": 2, "version": 3, "furniture": 3, "existing": 0}
    rows = session.of(Furniture)
    assert {r.attribution["license"] for r in rows} == {"CC BY 3.0"}
    assert len(uploads) == 6 and sorted(queued) == sorted(str(r.id) for r in rows)
    assert [m.key for m in session.of(SeedMarker)] == ["cc_by_models_v3"]


async def test_a_deleted_model_is_not_put_back(env):
    session, *_ = env
    await ccby.seed_cc_by_models()
    await session.delete(session.of(Furniture)[0])
    await ccby.seed_cc_by_models()
    assert len(session.of(Furniture)) == len(ITEMS) - 1


async def test_a_name_already_in_the_catalog_is_skipped(env):
    session, uploads, *_ = env
    session.rows.append(Furniture(id=uuid.uuid4(), store_id=None, name_uz=ITEMS[0]["name_uz"], category="karavot"))
    result = await ccby.seed_cc_by_models()
    assert result["existing"] == 1 and result["furniture"] == len(ITEMS) - 1
    assert len(uploads) == 2 * (len(ITEMS) - 1)


async def test_a_dry_run_writes_nothing(env):
    session, uploads, *_ = env
    result = await ccby.seed_cc_by_models(dry_run=True)
    assert result["status"] == "dry_run" and result["furniture"] == len(ITEMS)
    assert session.rows == [] and uploads == []


async def test_a_failed_seed_takes_its_files_back(env):
    session, uploads, deleted, queued = env
    session.fail_on_flush = 3
    with pytest.raises(RuntimeError):
        await ccby.seed_cc_by_models()
    assert uploads and sorted(deleted) == sorted(uploads)
    assert queued == []


# ---------------------------------------------------------------------------
# GET /model-credits
# ---------------------------------------------------------------------------

def _row(name: str, attribution: dict | None) -> Furniture:
    return Furniture(id=uuid.uuid4(), store_id=None, name_uz=name, category="shkaf", room_type="mehmonxona",
                     thumbnail_key="furniture/cc-by/x_thumb.jpg", attribution=attribution, is_active=True)


@pytest.fixture
def credits_db():
    db = AsyncMock()
    app.dependency_overrides[get_db] = lambda: db
    yield db
    app.dependency_overrides.clear()


def test_the_credits_list_shows_each_complete_credit(credits_db):
    full = ccby.attribution(CATALOG, ITEMS[0])
    credits_db.execute = AsyncMock(return_value=_Result([
        _row("A", full),
        _row("B", {**full, "author": ""}),  # half a credit is not shown as one
    ]))
    response = TestClient(app).get("/api/v1/model-credits")
    assert response.status_code == 200
    body = response.json()
    # The row's credit, and the radiator's (a studio asset, no row), sorted by name.
    assert [c["name_uz"] for c in body] == ["A", "Isitish radiatori (Studio)"]
    assert {k: body[0][k] for k in full} == full
    assert body[0]["thumbnail_url"].endswith("furniture/cc-by/x_thumb.jpg")

    sql = str(credits_db.execute.call_args.args[0].compile(compile_kwargs={"literal_binds": True})).lower()
    # Only live rows with a credit, and none of a closed shop's.
    assert "attribution is not null" in sql and "is_active" in sql and "store_id is null" in sql


def test_the_poly_pizza_models_credit_their_own_licence():
    # Catalog v3 (2026-12-06): Google Poly's models on poly.pizza are CC BY 3.0, not the file's 4.0.
    v3 = {i["slug"]: i for i in ITEMS if ccby.item_since(i) == 3}
    assert set(v3) == {"konditsioner", "bolalar-shkafi", "oyinchoq-javoni"}
    assert ccby.catalog_version(CATALOG) == 3  # v2 is the island hood's (PR #507)
    for item in v3.values():
        credit = ccby.attribution(CATALOG, item)
        assert credit["license"] == "CC BY 3.0"
        assert credit["license_url"] == "https://creativecommons.org/licenses/by/3.0/"
        assert credit["source_url"].startswith("https://poly.pizza/m/")
    # The Sketchfab rows keep the file's licence.
    assert all(ccby.attribution(CATALOG, i)["license"] == "CC BY 4.0" for i in ITEMS if ccby.item_since(i) == 1)
    # The split unit hangs on a wall, in any room.
    assert (v3["konditsioner"]["placement"], v3["konditsioner"]["room_type"]) == ("devor", None)


async def test_a_database_at_v1_gets_the_hood_and_the_v3_models(env):
    session, uploads, *_ = env
    session.rows.append(SeedMarker(key="cc_by_models_v1"))
    result = await ccby.seed_cc_by_models()
    # A database still at v1 gets the island hood (v2) and the three poly.pizza models (v3).
    assert result["furniture"] == 4 and result["from_version"] == 1 and result["version"] == 3
    assert {r.attribution["license"] for r in session.of(Furniture)} == {"CC BY 3.0", "CC BY 4.0"}
    assert any(r.name_uz.startswith("Orol vityajkasi") for r in session.of(Furniture))


# ---------------------------------------------------------------------------
# The studio's own CC BY models (no catalog row): the radiator's section
# ---------------------------------------------------------------------------

REPO = ccby.DATA_DIR.parents[3]


def test_the_radiator_section_is_credited_and_on_disk():
    (asset,) = CATALOG["studio_assets"]
    assert asset["slug"] == "radiator-section"
    assert asset["source_url"].startswith("https://sketchfab.com/3d-models/") and asset["author"] == "thethieme"
    glb = (REPO / asset["file"]).read_bytes()
    magic, version, length = struct.unpack("<4sII", glb[:12])
    assert magic == b"glTF" and version == 2 and length == len(glb) and len(glb) < 256 * 1024
    (json_len,) = struct.unpack("<I", glb[12:16])
    gltf = json.loads(glb[20:20 + json_len])
    # One section, repeated by the studio: a single mesh, nothing moving.
    assert len(gltf["meshes"]) == 1 and not gltf.get("skins") and not gltf.get("animations")
    thumb = REPO / "frontend" / "public" / asset["thumbnail_url"].lstrip("/")
    assert thumb.read_bytes()[:3] == b"\xff\xd8\xff"


def test_the_studio_asset_credit_is_complete_and_stable():
    (credit,) = studio_asset_credits(CATALOG)
    assert {k: credit[k] for k in ("title", "author", "license", "license_url")} == {
        "title": "Old Radiator", "author": "thethieme",
        "license": "CC BY 4.0", "license_url": "https://creativecommons.org/licenses/by/4.0/",
    }
    assert credit["id"] == studio_asset_credits(CATALOG)[0]["id"]  # the page's key stays put
    # The seed adds no furniture for it: it is no catalog piece.
    assert "radiator-section" not in {i["slug"] for i in ITEMS}
