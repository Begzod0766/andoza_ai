"""Real shop prices for an estimate's materials, found with Gemini + Google Search.

The estimate prices every line from the catalog (or, failing that, an AI builder's
ballpark — see smeta_ai.py). This module is the optional step after that: ask the
web what a shop in Uzbekistan charges today, and where, and put that price on the
line with its source.

What it must never do is turn a model's guess into a number that looks measured, so:
  * the model only *finds* a unit price; quantities and totals stay in code;
  * a price with no shop page behind it is dropped;
  * a price wildly off the catalog's is dropped (probably another product);
  * a price for another unit than the line's (a bag priced per kg) is dropped;
  * a price there was no real catalog price to compare with is used, but stays
    approximate, with a warning saying so;
  * every failure (feature off, no key, quota, timeout, unreadable answer) leaves
    the line exactly as it was. The estimate never breaks over this.

Every line looked at gets a status (ComputedLine.market_status): found, not_found,
service_error (the search itself failed: never cached, the next try searches again)
or limit (past the per-request cap of lines).

Search grounding is not available on Google's free tier, so the feature stays off
until MARKET_PRICES_ENABLED is set with a billing-enabled GEMINI_API_KEY.
"""
from __future__ import annotations

import asyncio
import dataclasses
import hashlib
import json
import re
from dataclasses import dataclass
from datetime import date
from typing import Awaitable, Callable

import httpx
import structlog

from app.config import settings
from app.core.cache import cache_get, cache_set
from app.services.llm import check_and_increment_budget_for
from app.services.smeta import ComputedEstimate, ComputedLine, recompute_totals

log = structlog.get_logger(__name__)

# Lines worth looking up: a material a shop sells at a shelf price. Electrics and
# furniture are composites (a point, a sofa) with no single comparable price, and
# a texture wall is already priced by smeta_ai.
SEARCHABLE_CATEGORIES = frozenset(
    {"suvoq", "grunt", "shpatlyovka", "boyoq", "oboy", "laminat", "plitka", "plintus", "shift"}
)

_CONCURRENCY = 4
# ComputedLine.market_status values.
FOUND, NOT_FOUND, SERVICE_ERROR, LIMIT = "found", "not_found", "service_error", "limit"
# The warning on a market price that could not be checked against a real catalog price, or whose
# unit the shop page did not state: the price is used, but stays approximate (smeta.warning.*).
UNCONFIRMED_WARNING = "Internetdagi narx katalog narxi bilan solishtirib tekshirilmadi — taxminiy."
_MISS_TTL = 24 * 3600  # remember "nothing found" for a day, so a miss is not re-billed per click

_PROMPT = """Siz O'zbekistondagi qurilish materiallari narxlarini tekshiruvchisiz.
Google qidiruvidan foydalanib, quyidagi mahsulotning HOZIRGI chakana narxini O'zbekiston so'mida toping.

Mahsulot: {name}
Narx qaysi birlik uchun: {unit}

Qoidalar:
- Faqat O'zbekistondagi do'kon yoki e'lon saytlaridagi (masalan olx.uz, uzum.uz, do'kon saytlari) haqiqiy narxni oling.
- Narxni o'zingiz taxmin qilmang va eslab qolgan narxni yozmang. Topolmasangiz price_uzs ni null qiling.
- Narx aynan shu birlik uchun bo'lsin (masalan qop uchun, m2 uchun), boshqa o'lchamdagi qadoq narxini bermang.
Javobni FAQAT shu JSON ko'rinishida bering, boshqa matnsiz:
{{"price_uzs": son yoki null, "unit": "narx qaysi birlik uchun (qop, kg, m2, m, litr, dona, rulon, komplekt)", "store": "do'kon nomi", "url": "narx turgan sahifa havolasi", "found_on": "sahifa sarlavhasi"}}"""


@dataclass(frozen=True)
class MarketQuote:
    price_uzs: int
    store: str
    url: str
    checked_at: str  # ISO date
    # The unit the shop page prices it in, as the model read it ("" when it did not say).
    # Quotes cached before this field existed load with "".
    unit: str = ""


class MarketSearchError(Exception):
    """The search itself failed (HTTP error, timeout, network): not the same as "no price found",
    so it is reported as service_error and never cached as a miss."""


Searcher = Callable[[str, str], Awaitable["MarketQuote | None"]]


def market_prices_available() -> bool:
    return bool(settings.MARKET_PRICES_ENABLED and settings.GEMINI_API_KEY)


def _parse_quote(text: str) -> MarketQuote | None:
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return None
    try:
        data = json.loads(m.group(0))
        price = int(round(float(data["price_uzs"])))
        store = str(data.get("store") or "").strip()
        url = str(data.get("url") or "").strip()
        unit = str(data.get("unit") or "").strip()
    except (KeyError, TypeError, ValueError, json.JSONDecodeError):
        return None
    if price <= 0 or not store or not url.lower().startswith(("http://", "https://")):
        return None
    return MarketQuote(price_uzs=price, store=store[:120], url=url[:500], checked_at=date.today().isoformat(),
                       unit=unit[:20])


async def gemini_search_quote(name: str, unit: str) -> MarketQuote | None:
    """One Gemini + Google Search call for one material. None when the model found no
    usable price; MarketSearchError when the call itself failed."""
    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent",
                headers={"x-goog-api-key": settings.GEMINI_API_KEY},
                json={
                    "contents": [{"parts": [{"text": _PROMPT.format(name=name, unit=unit)}]}],
                    "tools": [{"google_search": {}}],
                    "generationConfig": {"temperature": 0},
                },
            )
        if resp.status_code != 200:
            log.warning("market_prices.http_error", name=name, status=resp.status_code)
            raise MarketSearchError(f"HTTP {resp.status_code}")
        cand = (resp.json().get("candidates") or [{}])[0]
        text = "".join(p.get("text", "") for p in cand.get("content", {}).get("parts", []))
    except MarketSearchError:
        raise
    except Exception as exc:  # network, timeout, bad JSON: never break the estimate
        log.warning("market_prices.search_failed", name=name, error=str(exc))
        raise MarketSearchError(str(exc)) from exc
    return _parse_quote(text)


def _cache_key(name: str, unit: str) -> str:
    return "market_price:" + hashlib.sha256(f"{name}|{unit}".encode()).hexdigest()[:24]


class _NotCached(Exception):
    """cache_only lookup with nothing cached for the material."""


async def _lookup(name: str, unit: str, searcher: Searcher | None) -> MarketQuote | None:
    """The cached answer for a material, else *searcher*'s (cached: a quote for days, a miss for
    a day). A searcher that raises is not cached. *searcher* None means cache only (_NotCached)."""
    key = _cache_key(name, unit)
    try:
        cached = await cache_get(key)
    except Exception:
        cached = None
    if isinstance(cached, dict):
        if cached.get("miss"):
            return None
        fields = {f.name for f in dataclasses.fields(MarketQuote)}
        return MarketQuote(**{k: v for k, v in cached.items() if k in fields})
    if searcher is None:
        raise _NotCached(name)

    quote = await searcher(name, unit)
    try:
        if quote is None:
            await cache_set(key, {"miss": True}, ttl=_MISS_TTL)
        else:
            await cache_set(key, dataclasses.asdict(quote), ttl=settings.MARKET_PRICE_CACHE_DAYS * 86400)
    except Exception:
        pass
    return quote


def plausible(quote: MarketQuote, reference_uzs: int) -> bool:
    """A found price is only used if it is close enough to the line's current price to be
    the same product. With no price to compare to, a positive one passes, but such a price
    is never confirmed (see confirmed()): it stays approximate."""
    if quote.price_uzs <= 0:
        return False
    if reference_uzs <= 0:
        return True
    ratio = settings.MARKET_PRICE_MAX_DEVIATION
    return reference_uzs / ratio <= quote.price_uzs <= reference_uzs * ratio


# The units a line or a shop page may name, to one spelling each. Anything else cannot be checked.
_UNIT_ALIASES: dict[str, tuple[str, ...]] = {
    "m2": ("m2", "m²", "kv.m", "kv m", "kvm", "m.kv", "кв.м", "кв м", "м2", "м²", "sqm", "square meter"),
    "m": ("m", "metr", "meter", "metre", "пог.м", "п.м", "м", "погонный метр", "running meter"),
    "kg": ("kg", "кг", "kilogram", "kilogramm"),
    "litr": ("litr", "l", "liter", "litre", "л", "литр"),
    "qop": ("qop", "meshok", "мешок", "bag", "sack"),
    "dona": ("dona", "шт", "шт.", "pcs", "pc", "piece", "dana", "штука"),
    "rulon": ("rulon", "рулон", "roll"),
    "komplekt": ("komplekt", "комплект", "set", "kit"),
}
_UNIT_CANON = {alias: canon for canon, aliases in _UNIT_ALIASES.items() for alias in aliases}


def normalize_unit(unit: str | None) -> str | None:
    """*unit* to its one spelling ("м²" -> "m2"), or None when it is not a known unit."""
    u = re.sub(r"\s+", " ", (unit or "").strip().lower()).removeprefix("1 ").strip()
    return _UNIT_CANON.get(u) or _UNIT_CANON.get(u.rstrip("."))


def unit_matches(quote_unit: str | None, line_unit: str | None) -> bool | None:
    """True/False when both units are known; None when either cannot be read (not checkable)."""
    q, ln = normalize_unit(quote_unit), normalize_unit(line_unit)
    if q is None or ln is None:
        return None
    return q == ln


def confirmed(quote: MarketQuote, ln: ComputedLine) -> bool:
    """Whether a (plausible) market price is confirmed: it was compared with a real catalog
    price (not a stand-in, a norm default or an AI guess) and the page priced the line's unit."""
    return ln.unit_price_uzs > 0 and not ln.is_approximate and unit_matches(quote.unit, ln.unit) is True


def _reprice(ln: ComputedLine, quote: MarketQuote) -> ComputedLine:
    subtotal = round(ln.qty * quote.price_uzs * 100) // 100
    sure = confirmed(quote, ln)
    return dataclasses.replace(
        ln,
        unit_price_uzs=quote.price_uzs,
        subtotal_uzs=subtotal,
        store_name=quote.store,
        # A shop found on the web, not one of ours: the line leaves our shop's group.
        store_id=None,
        # Only a price checked against a real catalog price and unit is exact; any other keeps
        # the line approximate and says why (its own warning, or the unconfirmed one).
        is_approximate=not sure,
        warning=None if sure else (ln.warning or UNCONFIRMED_WARNING),
        price_source="market",
        source_url=quote.url,
        price_checked_at=quote.checked_at,
        market_status=FOUND,
    )


def market_summary(lines: list[ComputedLine]) -> dict[str, int]:
    """How many lines got each market status (only the statuses present)."""
    out: dict[str, int] = {}
    for ln in lines:
        if ln.market_status:
            out[ln.market_status] = out.get(ln.market_status, 0) + 1
    return out


async def apply_market_prices(
    est: ComputedEstimate,
    *,
    user_id: str,
    searcher: Searcher | None = None,
    cache_only: bool = False,
) -> tuple[ComputedEstimate, int, int]:
    """Reprice the searchable lines with real shop prices.

    Returns (estimate, lines_checked, lines_updated). Raises BudgetExceededError when
    the user is out of refreshes for the day; every other failure just leaves the
    affected line as it was, with its market_status saying what happened. Never mutates *est*.

    *cache_only*: use only what earlier lookups cached: no search, no budget spent (saving or
    printing an estimate the user already repriced). A line with nothing cached is left as it is.
    """
    searcher = None if cache_only else (searcher or gemini_search_quote)
    candidates = [
        i for i, ln in enumerate(est.lines)
        if ln.category in SEARCHABLE_CATEGORIES and ln.qty > 0 and ln.price_source is None
    ]
    todo = candidates[: settings.MARKET_PRICE_MAX_LINES]
    over_cap = [] if cache_only else candidates[settings.MARKET_PRICE_MAX_LINES:]
    if not todo:
        return est, 0, 0

    if not cache_only:
        await check_and_increment_budget_for(user_id, "market_prices", settings.MARKET_PRICES_DAILY_LIMIT)

    sem = asyncio.Semaphore(_CONCURRENCY)

    async def one(i: int) -> tuple[int, MarketQuote | None, str | None]:
        async with sem:
            ln = est.lines[i]
            try:
                quote = await _lookup(ln.label, ln.unit, searcher)
            except _NotCached:
                return i, None, None
            except Exception as exc:
                log.warning("market_prices.lookup_failed", name=ln.label, error=str(exc))
                return i, None, SERVICE_ERROR
            return i, quote, (FOUND if quote is not None else NOT_FOUND)

    results = await asyncio.gather(*(one(i) for i in todo))

    lines = list(est.lines)
    updated = 0
    for i, quote, status in results:
        if status is None:
            continue
        if quote is not None:
            ln = lines[i]
            if plausible(quote, ln.unit_price_uzs) and unit_matches(quote.unit, ln.unit) is not False:
                lines[i] = _reprice(ln, quote)
                updated += 1
                continue
            # Found, but another product or another unit: not used, reported as not found.
            status = NOT_FOUND
        lines[i] = dataclasses.replace(lines[i], market_status=status)
    for i in over_cap:
        lines[i] = dataclasses.replace(lines[i], market_status=LIMIT)
    if updated == 0:
        # Totals unchanged; the lines still carry their statuses.
        return dataclasses.replace(est, lines=lines), len(todo), 0
    return recompute_totals(lines), len(todo), updated
