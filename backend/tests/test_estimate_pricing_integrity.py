"""External review items 03, 04, 12, 13, 14 (2026-12-20).

03: a saved estimate keeps the prices the user saw (market ones included), with their source,
    date and dollar rate.
04: the PDF is of the chosen or saved estimate and never spends the market-price limit.
12: a market price that could not be checked against a real catalog price stays approximate;
    a price for another unit is not used.
13: the dollar rate says where it came from and whether it is the stand-in or stale.
14: every looked-up line says found / not_found / service_error / limit; a failed search is
    not cached as "not found".
"""
from __future__ import annotations

import time
import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import httpx
import pytest
import respx

from app.config import settings
from app.models.estimate import Estimate
from app.routers import estimate as router
from app.services import currency
from app.services import market_prices as mp
from app.services.smeta import ComputedEstimate, ComputedLine, recompute_totals
from tests.test_estimate_router import _Result, _as, _material, _norm, _room, _user, client  # noqa: F401


@pytest.fixture(autouse=True)
def _known_rate():
    """No real call to the rate APIs: a fresh CBU rate is already cached."""
    currency._cache.rate = 12_700.0
    currency._cache.fetched_at = time.monotonic()
    currency._cache.failed_at = None
    currency._cache.source = "cbu"
    currency._cache.fetched_wall = datetime.now(timezone.utc)
    yield
    currency._cache.rate = None
    currency._cache.fetched_at = 0.0
    currency._cache.source = None
    currency._cache.fetched_wall = None


def _db(*results: _Result) -> AsyncMock:
    """Scripted execute() results, then empty ones for whatever else runs (catalog loaders)."""
    queue = list(results)
    db = AsyncMock()
    db.execute = AsyncMock(side_effect=lambda *_a, **_k: queue.pop(0) if queue else _Result(many=[]))
    saved: list = []

    def add(obj):
        saved.append(obj)

    async def refresh(obj):
        obj.id = uuid.uuid4()
        obj.created_at = datetime.now(timezone.utc)

    db.add = add
    db.refresh = AsyncMock(side_effect=refresh)
    db.saved = saved
    return db


def _pricing_results(room, mat):
    return [
        _Result(one=room),          # _load_room_for_user
        _Result(many=[]),           # room_finishes
        _Result(many=[mat]),        # _load_materials
        _Result(one=None),          # _load_wiring_meters
        _Result(many=[_norm()]),    # _load_norms
        _Result(one=None),          # _load_stage
    ]


def ln(category="suvoq", price=100_000, qty=1, unit="qop", approx=False, warning=None, label="Suvoq 30 kg"):
    return ComputedLine(label=label, formula="f", qty=qty, unit=unit, unit_price_uzs=price,
                        subtotal_uzs=int(qty * price), category=category, is_approximate=approx,
                        warning=warning)


@pytest.fixture
def on(monkeypatch):
    monkeypatch.setattr(settings, "MARKET_PRICES_ENABLED", True)
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "k")


@pytest.fixture
def no_ai():
    """The AI gap-fill passes the estimate through (it is not what these tests are about)."""
    with patch.object(router, "fill_ai_price_gaps", AsyncMock(side_effect=lambda c, user_id: c)):
        yield


def _catalog_estimate() -> ComputedEstimate:
    """One market-searchable line at the catalog's 100 000 so'm."""
    return recompute_totals([ln()])


QUOTE_90K = mp.MarketQuote(90_000, "Stroy Market", "https://shop.uz/p/1", "2026-12-19", unit="qop")


# ---------------------------------------------------------------------------
# 03: save what was shown
# ---------------------------------------------------------------------------

class TestSaveKeepsTheMarketPrices:
    def _preview_then_save(self, client, save_query_from_preview):
        user = _user()
        mat = _material(price_uzs=25_000)
        room = _room(surfaces={"ALL": str(mat.id)})
        searcher = AsyncMock(return_value=QUOTE_90K)
        with patch.object(router, "compute_estimate", return_value=_catalog_estimate()), \
             patch("app.services.market_prices.gemini_search_quote", new=searcher):
            _as(user, _db(*_pricing_results(room, mat)))
            preview = client.post(f"/api/v1/rooms/{room.id}/estimate/preview?market=true").json()
            db = _db(*_pricing_results(room, mat))
            _as(user, db)
            saved = client.post(f"/api/v1/rooms/{room.id}/estimate{save_query_from_preview(preview)}")
        return preview, saved, db, searcher

    def test_saving_a_market_preview_by_its_calculation_id_keeps_90k(self, client, on, no_ai):
        preview, saved, db, searcher = self._preview_then_save(
            client, lambda p: f"?calculation_id={p['calculation_id']}")
        assert preview["total_uzs"] == 90_000 and preview["price_mode"] == "market"
        assert saved.status_code == 200, saved.text
        body = saved.json()
        assert body["total_uzs"] == 90_000
        assert body["lines"][0]["price_source"] == "market"
        assert body["price_mode"] == "market" and body["priced_at"]
        assert body["calculation_id"] is None
        # Stored with its provenance, and no second search.
        row = db.saved[0]
        assert row.total_uzs == 90_000
        assert row.meta["price_mode"] == "market" and row.meta["usd_rate"] == 12_700.0
        assert row.meta["usd_rate_source"] and "priced_at" in row.meta
        assert searcher.await_count == 1

    def test_an_expired_preview_is_saved_from_the_cached_market_prices(self, client, on, no_ai):
        # No calculation_id kept (expired): market=true reprices from the cache only.
        preview, saved, db, searcher = self._preview_then_save(client, lambda _p: "?market=true")
        assert saved.status_code == 200, saved.text
        assert saved.json()["total_uzs"] == 90_000
        assert db.saved[0].total_uzs == 90_000
        assert searcher.await_count == 1  # saving did not search again

    def test_saving_does_not_spend_the_daily_limit(self, client, on, no_ai, monkeypatch):
        monkeypatch.setattr(settings, "MARKET_PRICES_DAILY_LIMIT", 1)
        _, saved, _, _ = self._preview_then_save(client, lambda _p: "?market=true")
        assert saved.status_code == 200 and saved.json()["total_uzs"] == 90_000

    def test_a_calculation_of_another_room_is_not_saved(self, client, on, no_ai):
        user = _user()
        mat = _material(price_uzs=25_000)
        room, other = _room(surfaces={"ALL": str(mat.id)}), _room(surfaces={"ALL": str(mat.id)})
        with patch.object(router, "compute_estimate", return_value=_catalog_estimate()), \
             patch("app.services.market_prices.gemini_search_quote", new=AsyncMock(return_value=QUOTE_90K)):
            _as(user, _db(*_pricing_results(room, mat)))
            calc = client.post(f"/api/v1/rooms/{room.id}/estimate/preview?market=true").json()["calculation_id"]
            # The other room: room lookup, then (calculation refused) a fresh catalog pricing.
            db = _db(_Result(one=other), *_pricing_results(other, mat))
            _as(user, db)
            saved = client.post(f"/api/v1/rooms/{other.id}/estimate?calculation_id={calc}")
        assert saved.status_code == 200
        assert saved.json()["total_uzs"] == 100_000 and saved.json()["price_mode"] == "catalog"

    def test_a_saved_estimate_shows_the_rate_it_was_saved_at(self, client):
        estimate = Estimate(
            id=uuid.uuid4(), room_id=uuid.uuid4(), lines=[], total_uzs=0, currency="UZS",
            status="final", created_at=datetime.now(timezone.utc),
            meta={"price_mode": "market", "priced_at": "2026-12-01T10:00:00+00:00", "usd_rate": 12_500.0,
                  "usd_rate_source": "cbu", "usd_rate_is_fallback": False, "usd_rate_is_stale": False},
        )
        _as(_user(), _db(_Result(one=estimate)))
        body = client.get(f"/api/v1/estimates/{estimate.id}").json()
        assert body["usd_rate"] == 12_500.0 and body["price_mode"] == "market"
        assert body["priced_at"].startswith("2026-12-01")


# ---------------------------------------------------------------------------
# 04: PDF of the chosen / saved estimate, no AI spent
# ---------------------------------------------------------------------------

class TestPdfDoesNotSpendTheLimit:
    def test_pdf_of_a_preview_and_of_a_fresh_market_estimate_searches_nothing(self, client, on, no_ai):
        user = _user()
        mat = _material(price_uzs=25_000)
        room = _room(surfaces={"ALL": str(mat.id)})
        searcher = AsyncMock(return_value=QUOTE_90K)
        budget = AsyncMock()
        with patch.object(router, "compute_estimate", return_value=_catalog_estimate()), \
             patch("app.services.market_prices.gemini_search_quote", new=searcher), \
             patch("app.services.market_prices.check_and_increment_budget_for", new=budget):
            _as(user, _db(*_pricing_results(room, mat)))
            calc = client.post(f"/api/v1/rooms/{room.id}/estimate/preview?market=true").json()["calculation_id"]
            assert searcher.await_count == 1 and budget.await_count == 1
            built = []
            with patch.object(router, "_build_pdf", side_effect=lambda r, e, **k: built.append((e, k)) or b"%PDF-1"):
                _as(user, _db(_Result(one=room)))
                r1 = client.get(f"/api/v1/rooms/{room.id}/estimate/pdf?calculation_id={calc}")
                _as(user, _db(*_pricing_results(room, mat)))
                r2 = client.get(f"/api/v1/rooms/{room.id}/estimate/pdf?market=true")
        assert r1.status_code == r2.status_code == 200
        assert searcher.await_count == 1 and budget.await_count == 1  # unchanged by the PDFs
        assert built[0][0].total_uzs == 90_000 and built[1][0].total_uzs == 90_000
        assert built[0][1]["meta"]["price_mode"] == "market"

    def test_pdf_of_a_saved_estimate_prices_nothing(self, client, no_ai):
        room = _room()
        saved = Estimate(
            id=uuid.uuid4(), room_id=room.id, total_uzs=90_000, currency="UZS", status="final",
            created_at=datetime(2026, 12, 1, tzinfo=timezone.utc),
            lines=[{"label": "Suvoq 30 kg", "formula": "f", "qty": 1, "unit": "qop", "unit_price_uzs": 90_000,
                    "subtotal_uzs": 90_000, "category": "suvoq", "price_source": "market",
                    "store_name": "Stroy", "price_checked_at": "2026-11-30"}],
            meta={"price_mode": "market", "priced_at": "2026-12-01T10:00:00+00:00"},
        )
        compute = AsyncMock()
        with patch.object(router, "_price_room", compute), \
             patch.object(router, "_build_pdf", return_value=b"%PDF-1") as build:
            _as(_user(), _db(_Result(one=room), _Result(one=saved)))
            r = client.get(f"/api/v1/rooms/{room.id}/estimate/pdf?estimate_id={saved.id}")
        assert r.status_code == 200
        compute.assert_not_awaited()
        assert build.call_args.args[1].total_uzs == 90_000
        assert "2026-12-01" in r.headers["content-disposition"]

    def test_pdf_of_another_rooms_estimate_is_404(self, client):
        room = _room()
        _as(_user(), _db(_Result(one=room), _Result(one=None)))
        r = client.get(f"/api/v1/rooms/{room.id}/estimate/pdf?estimate_id={uuid.uuid4()}")
        assert r.status_code == 404

    def test_the_pdf_shows_its_date_and_price_source(self):
        from types import SimpleNamespace
        from reportlab import rl_config

        rl_config.pageCompression = 0
        market = ComputedLine(label="Suvoq 30 kg", formula="f", qty=1, unit="qop", unit_price_uzs=90_000,
                              subtotal_uzs=90_000, category="suvoq", price_source="market",
                              store_name="Stroy", price_checked_at="2026-11-30")
        text = router._build_pdf(SimpleNamespace(name="Xona"), recompute_totals([market]),
                                 meta={"priced_at": "2026-12-01T10:00:00+00:00"}).decode("latin-1")
        assert "01.12.2026" in text and "Narx manbasi" in text and "internetdagi" in text
        text = router._build_pdf(SimpleNamespace(name="Xona"), _catalog_estimate()).decode("latin-1")
        assert "katalogi narxlari" in text


# ---------------------------------------------------------------------------
# 12: unconfirmed market prices stay approximate; other units are refused
# ---------------------------------------------------------------------------

class TestUnconfirmedMarketPrices:
    async def test_a_price_checked_against_a_real_catalog_price_is_exact(self, on):
        out, _, updated = await mp.apply_market_prices(
            recompute_totals([ln(label="exact1")]), user_id="u", searcher=AsyncMock(return_value=QUOTE_90K))
        line = out.lines[0]
        assert updated == 1 and line.is_approximate is False and line.warning is None
        assert line.market_status == "found"

    async def test_no_catalog_price_to_compare_keeps_it_approximate_with_its_warning(self, on):
        for line_in in (ln(price=0, label="zero1"), ln(approx=True, warning="Mahsulot tanlanmagan", label="appr1")):
            out, _, updated = await mp.apply_market_prices(
                recompute_totals([line_in]), user_id=str(uuid.uuid4()), searcher=AsyncMock(return_value=QUOTE_90K))
            line = out.lines[0]
            assert updated == 1 and line.price_source == "market"
            assert line.is_approximate is True and line.warning
            assert out.total_approx_uzs == line.subtotal_uzs

    def test_reprice_without_a_reference_says_why(self):
        line = mp._reprice(ln(price=0), QUOTE_90K)
        assert line.is_approximate is True and line.warning == mp.UNCONFIRMED_WARNING

    def test_reprice_with_the_unit_unstated_stays_approximate(self):
        no_unit = mp.MarketQuote(90_000, "S", "https://a.uz", "d")
        assert mp._reprice(ln(), no_unit).is_approximate is True

    def test_plausible_still_compares_with_the_reference(self):
        assert mp.plausible(QUOTE_90K, 100_000)
        assert not mp.plausible(QUOTE_90K, 1_000_000)

    async def test_a_price_for_another_unit_is_not_used(self, on):
        per_kg = mp.MarketQuote(3_000, "S", "https://a.uz", "d", unit="kg")
        out, _, updated = await mp.apply_market_prices(
            recompute_totals([ln(price=3_500, label="unit1")]), user_id="u", searcher=AsyncMock(return_value=per_kg))
        assert updated == 0 and out.lines[0].price_source is None
        assert out.lines[0].unit_price_uzs == 3_500 and out.lines[0].market_status == "not_found"

    @pytest.mark.parametrize(("a", "b", "same"), [
        ("m²", "m2", True), ("кв.м", "m²", True), ("dona", "шт", True), ("qop", "мешок", True),
        ("kg", "qop", False), ("m", "m²", False), ("litr", "l", True), ("qadoq", "qop", None), ("", "qop", None),
    ])
    def test_unit_matching(self, a, b, same):
        assert mp.unit_matches(a, b) is same

    def test_the_answer_carries_its_unit(self):
        q = mp._parse_quote('{"price_uzs": 70000, "unit": "qop", "store": "S", "url": "https://a.uz/x"}')
        assert q.unit == "qop"


# ---------------------------------------------------------------------------
# 14: per-line status; a failed search is not cached as a miss
# ---------------------------------------------------------------------------

class TestMarketStatuses:
    async def test_statuses_found_not_found_service_error_limit(self, on, monkeypatch):
        monkeypatch.setattr(settings, "MARKET_PRICE_MAX_LINES", 3)

        async def searcher(name, unit):
            if name == "err":
                raise mp.MarketSearchError("HTTP 503")
            return QUOTE_90K if name == "ok" else None

        e = recompute_totals([ln(label="ok"), ln(label="none"), ln(label="err"), ln(label="past cap")])
        out, checked, updated = await mp.apply_market_prices(e, user_id="u", searcher=searcher)
        assert (checked, updated) == (3, 1)
        assert [x.market_status for x in out.lines] == ["found", "not_found", "service_error", "limit"]
        assert mp.market_summary(out.lines) == {"found": 1, "not_found": 1, "service_error": 1, "limit": 1}

    async def test_a_service_error_is_not_cached(self, on):
        searcher = AsyncMock(side_effect=mp.MarketSearchError("timeout"))
        e = recompute_totals([ln(label="flaky")])
        await mp.apply_market_prices(e, user_id="u1", searcher=searcher)
        searcher.side_effect = None
        searcher.return_value = QUOTE_90K
        out, _, updated = await mp.apply_market_prices(e, user_id="u2", searcher=searcher)
        assert searcher.await_count == 2 and updated == 1 and out.lines[0].market_status == "found"

    async def test_gemini_http_failure_is_a_service_error_not_a_miss(self, on):
        with respx.mock:
            respx.post(url__regex=r"https://generativelanguage\.googleapis\.com/.*").mock(
                return_value=httpx.Response(503, json={}))
            with pytest.raises(mp.MarketSearchError):
                await mp.gemini_search_quote("Suvoq", "qop")

    async def test_gemini_found_nothing_is_none(self, on):
        answer = {"candidates": [{"content": {"parts": [{"text": '{"price_uzs": null}'}]}}]}
        with respx.mock:
            respx.post(url__regex=r"https://generativelanguage\.googleapis\.com/.*").mock(
                return_value=httpx.Response(200, json=answer))
            assert await mp.gemini_search_quote("Suvoq", "qop") is None

    def test_preview_reports_the_statuses(self, client, on, no_ai):
        mat = _material(price_uzs=25_000)
        room = _room(surfaces={"ALL": str(mat.id)})
        with patch.object(router, "compute_estimate", return_value=_catalog_estimate()), \
             patch("app.services.market_prices.gemini_search_quote",
                   new=AsyncMock(side_effect=mp.MarketSearchError("down"))):
            _as(_user(), _db(*_pricing_results(room, mat)))
            body = client.post(f"/api/v1/rooms/{room.id}/estimate/preview?market=true").json()
        assert body["market_summary"] == {"service_error": 1}
        assert body["lines"][0]["market_status"] == "service_error"
        assert body["market_updated"] == 0 and body["price_mode"] == "catalog"


# ---------------------------------------------------------------------------
# 13: the dollar rate's provenance
# ---------------------------------------------------------------------------

@pytest.fixture
def fresh_rate_cache():
    currency._cache.rate = None
    currency._cache.fetched_at = 0.0
    currency._cache.failed_at = None
    currency._cache.source = None
    currency._cache.fetched_wall = None
    yield
    currency._cache.rate = None
    currency._cache.fetched_at = 0.0
    currency._cache.failed_at = None
    currency._cache.source = None
    currency._cache.fetched_wall = None


class TestRateProvenance:
    async def test_nothing_fetched_is_the_flagged_fallback(self, fresh_rate_cache):
        with respx.mock:
            respx.get(currency.CBU_USD_RATE_URL).mock(side_effect=httpx.ConnectError("x"))
            respx.get(currency.ER_API_USD_URL).mock(side_effect=httpx.ConnectError("x"))
            info = await currency.get_usd_rate_info()
        assert info.rate == currency.FALLBACK_USD_RATE
        assert info.is_fallback is True and info.source == "fallback" and info.fetched_at is None

    async def test_a_fetched_rate_names_its_source(self, fresh_rate_cache):
        with respx.mock:
            respx.get(currency.CBU_USD_RATE_URL).mock(side_effect=httpx.ConnectError("x"))
            respx.get(currency.ER_API_USD_URL).mock(
                return_value=httpx.Response(200, json={"result": "success", "rates": {"UZS": 12_650}}))
            info = await currency.get_usd_rate_info()
        assert (info.rate, info.source, info.is_fallback, info.is_stale) == (12_650, "er_api", False, False)
        assert info.fetched_at is not None

    async def test_the_last_good_rate_after_a_failed_refresh_is_stale(self, fresh_rate_cache):
        with respx.mock:
            respx.get(currency.CBU_USD_RATE_URL).mock(
                return_value=httpx.Response(200, json=[{"Rate": "12600"}]))
            await currency.get_usd_rate_info()
        currency._cache.fetched_at -= currency.CACHE_TTL_SECONDS + 1
        with respx.mock:
            respx.get(currency.CBU_USD_RATE_URL).mock(side_effect=httpx.ConnectError("x"))
            respx.get(currency.ER_API_USD_URL).mock(side_effect=httpx.ConnectError("x"))
            info = await currency.get_usd_rate_info()
        assert info.rate == 12_600 and info.is_stale is True and info.is_fallback is False

    def test_the_api_keeps_its_old_fields_and_adds_the_new(self, client, fresh_rate_cache):
        with respx.mock:
            respx.get(currency.CBU_USD_RATE_URL).mock(side_effect=httpx.ConnectError("x"))
            respx.get(currency.ER_API_USD_URL).mock(side_effect=httpx.ConnectError("x"))
            body = client.get("/api/v1/currency/usd-rate").json()
        assert body["usd_rate"] == currency.FALLBACK_USD_RATE and body["date"]
        assert body["is_fallback"] is True and body["source"] == "fallback" and body["fetched_at"] is None

    def test_the_estimate_carries_the_rate_flags(self, client, fresh_rate_cache, no_ai):
        currency._cache.failed_at = time.monotonic()  # nothing fetched, retry not due: fallback
        mat = _material(price_uzs=25_000)
        room = _room(surfaces={"ALL": str(mat.id)})
        _as(_user(), _db(*_pricing_results(room, mat)))
        body = client.post(f"/api/v1/rooms/{room.id}/estimate/preview").json()
        assert body["usd_rate"] == currency.FALLBACK_USD_RATE
        assert body["usd_rate_is_fallback"] is True and body["usd_rate_source"] == "fallback"
