"""A room with no window or balcony door is relit with a lamp-lit mood, never a sun one.

Prod 2026-12-21: a children's room made with the quick form had no openings, and
its golden_light relight came back with window-shaped sun patches on two walls.
The same rule lives in frontend/src/lib/daylight.ts.
"""
from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.services.myarchitect import INTERIOR_LIGHTING
from app.services.room_daylight import SUN_MOOD_FALLBACK, has_daylight, lighting_for


def _geometry(*walls):
    return {"walls": [{"id": chr(65 + i), "length": 3.0, "elements": [{"type": t} for t in types]} for i, types in enumerate(walls)]}


BARE = _geometry([], [], [], [])


class TestHasDaylight:
    def test_a_window_or_a_balcony_door_lets_daylight_in(self):
        assert has_daylight(_geometry([], ["deraza"]))
        assert has_daylight(_geometry(["balkon"]))

    def test_no_openings_or_doors_only_is_no_daylight(self):
        assert not has_daylight(BARE)
        assert not has_daylight(_geometry(["eshik"], []))

    @pytest.mark.parametrize("geometry", [None, {}, {"walls": []}, {"walls": None}, "junk"])
    def test_unknown_walls_are_left_as_daylight(self, geometry):
        assert has_daylight(geometry)


class TestLightingFor:
    @pytest.mark.parametrize("sun, lamps", list(SUN_MOOD_FALLBACK.items()))
    def test_a_sun_mood_becomes_lamp_lit_without_daylight(self, sun, lamps):
        assert lighting_for(sun, BARE) == lamps

    @pytest.mark.parametrize("mood", INTERIOR_LIGHTING)
    def test_a_room_with_a_window_keeps_every_mood(self, mood):
        assert lighting_for(mood, _geometry(["deraza"])) == mood

    @pytest.mark.parametrize("mood", ["ambient_light", "warm_lamps", "dimmed_mood"])
    def test_lamp_moods_stay_in_a_windowless_room(self, mood):
        assert lighting_for(mood, BARE) == mood

    def test_every_fallback_is_a_known_lamp_mood(self):
        for sun, lamps in SUN_MOOD_FALLBACK.items():
            assert sun in INTERIOR_LIGHTING and lamps in INTERIOR_LIGHTING
            assert lamps not in SUN_MOOD_FALLBACK


class TestRelightRouteSwapsSunMoods:
    @pytest.fixture
    def client(self, monkeypatch):
        from fastapi.testclient import TestClient

        from app.api.v1.deps import get_current_active_user
        from app.database import get_db
        from app.main import app
        from app.routers import render as render_router

        monkeypatch.setattr(render_router.settings, "MYARCHITECT_API_KEY", "k")
        monkeypatch.setattr(render_router.settings, "RENDER_DAILY_LIMIT", 3)
        user = MagicMock(is_active=True, is_admin=False)
        user.id = "6f1c0c2e-0000-4000-8000-000000000001"
        db = AsyncMock()
        db.add = MagicMock()
        app.dependency_overrides[get_current_active_user] = lambda: user
        app.dependency_overrides[get_db] = lambda: db
        c = TestClient(app)
        c.user = user
        yield c
        app.dependency_overrides.clear()

    def _relight(self, client, lighting, geometry):
        key = f"renders/{client.user.id}/a.jpg"
        task = MagicMock(id="job-1")
        with patch("app.routers.render.check_and_increment_budget_for", new=AsyncMock()), \
             patch("app.routers.render._render_room_geometry", new=AsyncMock(return_value=geometry)), \
             patch("app.routers.render.relight_render.delay", return_value=task) as delay:
            res = client.post("/api/v1/render/relight", json={"render_key": key, "lighting": lighting})
        assert res.status_code == 202
        return delay.call_args.args[2]

    def test_golden_light_in_a_windowless_room_is_sent_as_warm_lamps(self, client):
        assert self._relight(client, "golden_light", BARE) == "warm_lamps"

    def test_golden_light_in_a_room_with_a_window_is_sent_as_asked(self, client):
        assert self._relight(client, "golden_light", _geometry(["deraza"])) == "golden_light"

    def test_a_render_with_no_known_room_is_sent_as_asked(self, client):
        assert self._relight(client, "midday_light", None) == "midday_light"


class TestRenderRoomGeometry:
    def _db(self, *values):
        results = []
        for v in values:
            r = MagicMock()
            r.scalar_one_or_none.return_value = v
            results.append(r)
        return MagicMock(execute=AsyncMock(side_effect=results))

    async def test_a_saved_rooms_geometry(self):
        from app.routers.render import _render_room_geometry

        assert await _render_room_geometry(self._db("room-1", BARE), "u", "k") == BARE

    async def test_falls_back_to_the_draft(self):
        from app.routers.render import _render_room_geometry

        assert await _render_room_geometry(self._db("room-1", None, {"geometry": BARE}), "u", "k") == BARE

    async def test_a_render_with_no_room(self):
        from app.routers.render import _render_room_geometry

        assert await _render_room_geometry(self._db(None), "u", "k") is None

    async def test_a_failed_lookup_is_not_an_error(self):
        from app.routers.render import _render_room_geometry

        db = MagicMock(execute=AsyncMock(side_effect=RuntimeError("db down")))
        assert await _render_room_geometry(db, "u", "k") is None
