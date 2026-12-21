"""The three-variant run: cards fill one by one, stay apart, fail alone, fall back when nothing is drawn."""
from __future__ import annotations

import asyncio
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.models.ai_concept import AiConceptSet
from app.services import ai_concept_runner as r
from app.services.ai_concepts import Concept
from app.services.ai_design_shop import ShopCatalog, floor_entry
from app.services.image_gen import ImageRefused

SUMMARY = {"area": 12.0, "width": 4.0, "depth": 3.0, "ceiling_h": 2.7, "room_type": None,
           "walls": [{"id": w, "length": l, "openings": []} for w, l in (("A", 4.0), ("B", 3.0), ("C", 4.0), ("D", 3.0))]}
FLOORS = [{"id": f"f{i}", "name": f"Pol {i}", "category": "laminat", "colors": [c], "price_uzs": 100_000, "unit": "m2"}
          for i, c in enumerate(("#c8a77e", "#7a5634", "#eeeeee"), start=1)]
SHOP = ShopCatalog(floors=FLOORS)
WALLS = {"safe": "#f3efe7", "bold": "#1f5e4f", "unexpected": "#b8644a"}


def _concepts():
    return [Concept(kind=k, name=f"{k} n", idea="i", palette=[c], wall={"kind": "paint", "color": c, "pattern": None},
                    floor={"category": "laminat", "color": "#7a5634"}, image_prompt=f"{k} room") for k, c in WALLS.items()]


class FakeDb:
    def __init__(self, row):
        self.row, self.snapshots = row, []

    async def commit(self):
        self.snapshots.append([(v["kind"], v["status"]) for v in self.row.variants])


def _row():
    return AiConceptSet(id=uuid.uuid4(), user_id=uuid.uuid4(), room_id=uuid.uuid4(), prompt="yorug' yotoqxona")


def _plan(kind):
    return {"title": kind, "summary": "s", "walls": {"main": {"type": "paint", "color": WALLS[kind]}},
            "floor": floor_entry(FLOORS[0]), "lights": [], "furniture": [{"id": "x", "name": "Divan"}], "trim": None}


def _deps(draw=None, design=None, delays=None):
    delays = delays or {}

    async def default_draw(prompt):
        kind = prompt.split(" ", 1)[0]
        await asyncio.sleep(delays.get(kind, 0))
        return b"jpeg-" + kind.encode()

    async def default_design(prompt, summary, furniture, *, user_id, image=None, shop=None, avoid=None, **kw):
        kind = next((k for k in WALLS if prompt.startswith(k)), "safe")
        return _plan(kind)

    return r.Deps(
        inputs=AsyncMock(return_value=(SUMMARY, [], SHOP)),
        furniture_prices=AsyncMock(return_value={"x": 1_000_000}),
        upload=AsyncMock(return_value="url"),
        refund=AsyncMock(),
        draw=draw or default_draw,
        concepts=AsyncMock(return_value=_concepts()),
        design=design or default_design,
    )


@pytest.fixture(autouse=True)
def no_image_prep(monkeypatch):
    monkeypatch.setattr(r, "prepare_design_image", lambda data, ct: SimpleNamespace(media_type="image/jpeg", data_b64="x"))


async def test_variants_become_ready_one_by_one_and_first_never_changes():
    row = _row()
    db = FakeDb(row)
    deps = _deps(delays={"safe": 0.03, "bold": 0.0, "unexpected": 0.06})
    await r.run_set(db, row, None, deps)
    assert row.status == "done"
    ready_order = []
    for snap in db.snapshots:
        for kind, status in snap:
            if status == "ready" and kind not in ready_order:
                ready_order.append(kind)
    assert ready_order == ["bold", "safe", "unexpected"]
    bold = next(v for v in row.variants if v["kind"] == "bold")
    assert bold["plan"]["floor"]["id"] == "f1"
    assert all(v["image_key"].startswith(f"ai-inspiration/{row.room_id}/{row.id}/") for v in row.variants)


async def test_later_variants_do_not_repeat_the_floor():
    row = _row()
    await r.run_set(FakeDb(row), row, None, _deps(delays={"safe": 0.0, "bold": 0.02, "unexpected": 0.04}))
    floors = [v["plan"]["floor"]["id"] for v in row.variants]
    assert len(set(floors)) == 3


async def test_price_is_written():
    row = _row()
    await r.run_set(FakeDb(row), row, None, _deps())
    assert all(v["price_uzs"] and v["price_uzs"] >= 1_000_000 for v in row.variants)


async def test_one_image_fails_others_ready_no_refund():
    async def draw(prompt):
        if prompt.startswith("bold"):
            raise ImageRefused("SAFETY")
        return b"x"

    row = _row()
    deps = _deps(draw=draw)
    await r.run_set(FakeDb(row), row, None, deps)
    statuses = {v["kind"]: (v["status"], v["error"]) for v in row.variants}
    assert statuses["bold"] == ("failed", r.ERR_IMAGE)
    assert statuses["safe"][0] == statuses["unexpected"][0] == "ready"
    assert row.status == "done"
    deps.refund.assert_not_awaited()


async def test_all_images_refused_falls_back_and_refunds():
    async def draw(prompt):
        raise ImageRefused("SAFETY")

    calls = []

    async def design(prompt, summary, furniture, *, user_id, image=None, shop=None, avoid=None):
        calls.append(image)
        return _plan("safe")

    row = _row()
    deps = _deps(draw=draw, design=design)
    await r.run_set(FakeDb(row), row, None, deps)
    assert row.status == "fallback"
    assert row.fallback_plan["title"] == "safe"
    assert calls == [None]
    deps.refund.assert_awaited_once_with(str(row.user_id), "ai_concept")


async def test_concepts_failing_falls_back():
    row = _row()
    deps = _deps()
    deps.concepts = AsyncMock(side_effect=RuntimeError("down"))
    await r.run_set(FakeDb(row), row, None, deps)
    assert row.status == "fallback"
    deps.refund.assert_awaited_once()


async def test_retry_redraws_only_that_variant():
    row = _row()
    drawn = []

    async def draw(prompt):
        drawn.append(prompt.split(" ", 1)[0])
        if prompt.startswith("bold") and drawn.count("bold") == 1:
            raise ImageRefused("x")
        return b"x"

    deps = _deps(draw=draw)
    await r.run_set(FakeDb(row), row, None, deps)
    safe_before = next(v for v in row.variants if v["kind"] == "safe")
    row.retries = {"bold": 1}
    await r.run_retry(FakeDb(row), row, None, "bold", deps)
    assert drawn.count("bold") == 2 and drawn.count("safe") == 1
    bold = next(v for v in row.variants if v["kind"] == "bold")
    assert bold["status"] == "ready" and bold["image_key"].endswith("bold-r1.jpg")
    assert next(v for v in row.variants if v["kind"] == "safe") == safe_before
    deps.refund.assert_not_awaited()


async def test_design_gets_concept_words_and_the_picture():
    seen = {}

    async def design(prompt, summary, furniture, *, user_id, image=None, shop=None, avoid=None, **kw):
        seen.setdefault(prompt.split(" ", 1)[0], (prompt, image))
        kind = next(k for k in WALLS if prompt.startswith(k))
        return _plan(kind)

    row = _row()
    await r.run_set(FakeDb(row), row, None, _deps(design=design))
    prompt, image = seen["safe"]
    assert "yorug' yotoqxona" in prompt and image is not None


def test_avoid_of_reads_shop_ids():
    plan = _plan("safe")
    a = r.avoid_of(plan)
    assert a["floor_id"] == "f1" and a["wall_color"] == WALLS["safe"] and a["wallpaper_id"] is None


async def test_ready_plan_carries_the_card_name_as_its_title():
    row = _row()
    await r.run_set(FakeDb(row), row, None, _deps())
    assert all(v["plan"]["title"] == v["name"] for v in row.variants)


async def test_design_is_held_to_the_concept_s_walls_floor_and_palette():
    seen = {}

    async def design(prompt, summary, furniture, *, user_id, image=None, shop=None, avoid=None, wants=None):
        kind = next(k for k in WALLS if prompt.startswith(k))
        seen[kind] = (prompt, wants)
        return _plan(kind)

    row = _row()
    await r.run_set(FakeDb(row), row, None, _deps(design=design))
    prompt, wants = seen["bold"]
    assert WALLS["bold"] in prompt and "Pol:" in prompt
    assert wants[0].colors == [WALLS["bold"]] and wants[1].colors == ["#7a5634"]


async def test_living_room_after_diversification_matches_user_and_materials():
    row = _row()
    row.prompt = ("Och eman laminat, uch kishilik bej divan, qarshisida televizor, jurnal stoli va gilam. "
                  "Karavot va ish stoli qo'ymang.")
    catalog = [
        {"id": key, "name_uz": name, "category": category, "footprint_w": width}
        for key, name, category, width in (
            ("booth", "PW SOFA baland yonli divani", "divan", 115),
            ("small", "TERASA ikki kishilik divan", "divan", 172),
            ("sofa", "Divan Loft", "divan", 269),
            ("hall", "Yo'lak mebeli", "shkaf", 267),
            ("work", "Ish joyi", "stol", 240),
            ("bed", "Karavot", "karavot", 180),
            ("coffee", "Jurnal stoli JS-grid", "stol", 110),
            ("other", "Kofe stolchasi", "stol", 147),
            ("tv", "Televizor 1", "boshqa", 285),
            ("rug", "Gilam", "boshqa", 200),
        )
    ]
    plan = _plan("safe")
    plan["furniture"] = [{"id": f["id"], "role": "decor", "name": f["name_uz"]} for f in catalog[:8]]
    concepts = _concepts()
    for c in concepts:
        c.name, c.idea, c.floor["category"] = "Geometrik plitka", "Pol oq plitka.", "plitka"
    deps = _deps(draw=AsyncMock(return_value=b"jpeg"), design=AsyncMock(return_value=plan))
    deps.concepts.return_value = concepts
    deps.inputs.return_value = ({**SUMMARY, "room_type": "mehmonxona"}, catalog, SHOP)
    await r.run_set(FakeDb(row), row, None, deps)
    for call in deps.draw.await_args_list:
        assert "three-seat sofa" in call.args[0] and "TV opposite" in call.args[0]
        assert "laminate flooring" in call.args[0] and "desk" in call.args[0]
    for v in row.variants:
        assert v["status"] == "ready"
        assert {item["id"] for item in v["plan"]["furniture"]} == {"sofa", "tv", "coffee", "rug"}
        assert len(v["plan"]["furniture"]) == 4
        assert "plitka" not in (v["name"] + v["idea"]).lower()
        assert v["plan"]["floor"]["name"] in v["idea"]
        assert v["plan"]["title"] == v["name"]


def test_hallway_and_booth_never_substitute_for_living_room_seating():
    catalog = [
        {"id": "work", "name_uz": "PW SOFA", "category": "divan", "footprint_w": 115},
        {"id": "home", "name_uz": "Uy divani", "category": "divan", "footprint_w": 215},
    ]
    plan = {"furniture": [{"id": "work", "role": "sofa"}]}
    r.align_furniture(plan, "Shinam xona", {**SUMMARY, "room_type": "mehmonxona"}, catalog)
    assert [f["id"] for f in plan["furniture"]] == ["home"]


def test_owned_and_excluded_furniture_stay_out_of_plan():
    catalog = [
        {"id": "office", "name_uz": "Ish joyi", "category": "stol"},
        {"id": "tv", "name_uz": "Televizor 2", "category": "boshqa"},
        {"id": "sofa", "name_uz": "Divan", "category": "divan", "footprint_w": 240},
    ]
    plan = {"furniture": [{"id": "office", "role": "decor"}]}
    r.align_furniture(plan, "Divan va televizor. Ish stoli kerak emas.",
                      {**SUMMARY, "room_type": "mehmonxona", "owned_roles": ["tv_unit"]}, catalog)
    assert [f["id"] for f in plan["furniture"]] == ["sofa"]


def test_furniture_replacement_does_not_count_unknown_prices_as_free():
    catalog = [
        {"id": "zero", "name_uz": "Televizor", "category": "boshqa", "price_uzs": None},
        {"id": "sofa", "name_uz": "Divan", "category": "divan", "footprint_w": 210, "price_uzs": 900},
    ]
    plan = {"furniture": []}
    r.align_furniture(plan, "Divan va televizor", {**SUMMARY, "room_type": "mehmonxona"}, catalog, 1000)
    assert [f["id"] for f in plan["furniture"]] == ["sofa"]
    assert plan["furniture_total_uzs"] == 900


def test_sofa_upholstery_outweighs_small_beige_details():
    catalog = [
        {"id": "orange", "name_uz": "Uch kishilik divan", "category": "divan",
         "footprint_w": 228, "colors": ["#e13a03", "#aa2008", "#c9a092"]},
        {"id": "grey", "name_uz": "Divan Loft", "category": "divan",
         "footprint_w": 269, "colors": ["#848484", "#bdbdbd", "#3f3f3f"]},
    ]
    plan = {"furniture": [{"id": "orange", "role": "sofa"}]}
    room = {**SUMMARY, "room_type": "mehmonxona"}
    r.align_furniture(plan, "Uch kishilik bej divan", room, catalog)
    assert plan["furniture"][0]["id"] == "grey"
    assert "Bej rangga mos divan topilmadi" in plan["image_notes"]
    catalog[0]["colors"] = ["#dccbb4"]
    exact = {"furniture": []}
    r.align_furniture(exact, "Uch kishilik bej divan", room, catalog)
    assert exact["furniture"][0]["id"] == "orange"
    assert not exact.get("image_notes")
