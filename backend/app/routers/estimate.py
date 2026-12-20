"""Estimate router — compute/preview/persist smeta + history + PDF download.

Endpoints
---------
POST /rooms/{room_id}/estimate/preview
    Compute a live smeta preview without persisting.

POST /rooms/{room_id}/estimate
    Compute a fresh smeta snapshot and persist it as an Estimate row.

GET  /rooms/{room_id}/estimates?limit=&offset=
    Paginated estimate history for a room (summary rows only).

GET  /estimates/{estimate_id}
    Full estimate response for a single persisted estimate.

GET  /rooms/{room_id}/estimate.pdf
GET  /rooms/{room_id}/estimate/pdf
    Stream a ReportLab-generated PDF: of a saved estimate (?estimate_id=), of a preview the user
    is looking at (?calculation_id=), or else of a fresh calculation (market prices, if asked
    for, only from the cache: a PDF never spends the daily market-price limit). Both path forms are supported —
    ``estimate.pdf`` for direct-download/file-extension semantics and
    ``estimate/pdf`` as a slash-only alias for clients/proxies that mangle
    literal dots in path segments.

Registration
------------
Include both routers in your ``app.api.v1`` module::

    from app.routers.estimate import router as estimate_router
    from app.routers.estimate import estimates_router
    api_router.include_router(estimate_router, tags=["estimate"])
    api_router.include_router(estimates_router, tags=["estimate"])
"""
from __future__ import annotations

import dataclasses
import functools
import io
import re
import uuid
from pathlib import Path
from datetime import date, datetime, timezone
from typing import Any
from urllib.parse import quote
from xml.sax.saxutils import escape as xml_escape

import structlog
from fastapi import APIRouter, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    HRFlowable,
    Image,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from sqlalchemy import func, or_, select
from sqlalchemy.orm import selectinload

from app.api.v1.deps import CurrentUser, DbSession
from app.i18n.messages import DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES, request_language
from app.models.apartment import Apartment
from app.models.electrical import RoomElectrical
from app.models.estimate import Estimate
from app.models.material import Material
from app.models.norm import Norm
from app.models.room import Room
from app.models.room_finish import RoomFinish
from app.models.room_state import RoomState
from app.models.store import Store, material_approved
from app.schemas.estimate import (
    EstimateLine,
    EstimateResponse,
    EstimateStore,
    EstimateSummary,
    PaginatedEstimates,
)
from app.core.storage import request_base_url
from app.core.cache import cache_get, cache_set
from app.services.currency import UsdRate, get_usd_rate, get_usd_rate_info, uzs_to_usd
from app.services.estimate_catalog import load_estimate_catalog
from app.services.llm import BudgetExceededError
from app.services.market_prices import apply_market_prices, market_prices_available, market_summary
from app.services.room_finishes import apply_finishes_to_room
from app.services.smeta import (
    ComputedEstimate,
    ComputedLine,
    compute_estimate,
    picked_product_ids,
    recompute_totals,
)
from app.services.smeta_ai import fill_ai_price_gaps
from app.services.smeta_groups import GROUP_COLOUR, format_share, group_lines, share
from app.services.smeta_text import (
    localize_formula,
    localize_label,
    localize_unit,
    localize_warning,
    pdf_text,
)
from app.services.smeta_text import t as smeta_t

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/rooms/{room_id}")

# Separate router — /estimates/{estimate_id} is NOT nested under /rooms/{room_id}.
estimates_router = APIRouter(prefix="/estimates")

_DEFAULT_CURRENCY = "UZS"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

async def _load_room_for_user(
    room_id: uuid.UUID,
    user_id: uuid.UUID,
    db: Any,
) -> Room:
    """Load Room while verifying it belongs to *user_id* via Apartment."""
    result = await db.execute(
        select(Room)
        .join(Apartment, Room.apartment_id == Apartment.id)
        .where(Room.id == room_id, Apartment.user_id == user_id, Room.deleted == False)
    )
    room = result.scalar_one_or_none()
    if room is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Room not found",
        )
    return room


async def _load_materials(
    room: Room,
    db: Any,
) -> dict[str, Material]:
    """Return {str(material_id): Material} for all surfaces on *room*."""
    surfaces: dict = room.surfaces or {}
    # The surfaces' products, and the shop tiles picked for tiled walls (priced at their own price).
    raw_ids = [v for v in surfaces.values() if v] + picked_product_ids(room)
    if not raw_ids:
        return {}
    try:
        mid_uuids = [uuid.UUID(str(mid)) for mid in raw_ids]
    except ValueError:
        return {}
    result = await db.execute(
        select(Material)
        .options(selectinload(Material.store))
        .where(Material.id.in_(mid_uuids), material_approved())
    )
    return {str(m.id): m for m in result.scalars().all()}


async def _load_room_for_pricing(
    room_id: uuid.UUID,
    user_id: uuid.UUID,
    db: Any,
) -> tuple[Room, Room, dict[str, Material], float | None]:
    """Load the room, overlay its room_finishes rows, and load the materials.

    Returns ``(room, priced_room, materials_map, wiring_meters)`` — ``room``
    is the real ORM row (used for display/PDF), ``priced_room`` is the
    shallow copy handed to compute_estimate, and ``wiring_meters`` is the
    measured cable run from the room's electrical plan (None when the room
    has no plan). Loading it here rather than inside the pricing engine is
    deliberate: smeta.py is sync and pure, and a lazy load from inside it
    raises MissingGreenlet under the async session.

    ``room_finishes`` rows were, until now, never read by the smeta at all: a
    finish could be recorded through the finishes API and still cost nothing.
    ``apply_finishes_to_room`` overlays them onto ``surfaces`` /
    ``designState.wallCoverings`` UNDER the room's own values, so a room the
    studio already configured prices exactly as before, while a scanned N-wall
    room whose walls were finished through the API now costs every one of
    them (compute_estimate already walks ``geometry.walls[].id``, so there is
    no per-wall-count logic here or in smeta.py).
    """
    room = await _load_room_for_user(room_id, user_id, db)
    result = await db.execute(select(RoomFinish).where(RoomFinish.room_id == room.id))
    finishes = list(result.scalars().all())
    priced_room = apply_finishes_to_room(room, finishes)
    materials_map = await _load_materials(priced_room, db)
    wiring_meters = await _load_wiring_meters(room.id, db)
    return room, priced_room, materials_map, wiring_meters


async def _load_wiring_meters(room_id: uuid.UUID, db: Any) -> float | None:
    """The cable run measured off the room's placed electrical layout.

    ``room_electrical.wiring_meters`` is written through the electrical API
    when the user places a plan by hand. It is Numeric(8,2), so it comes back
    as Decimal — coerced to float here so the pure pricing engine only ever
    sees plain numbers. Returns None when the room has no plan yet (or has
    one with no run recorded), which makes the smeta fall back to its
    per-point estimate.
    """
    result = await db.execute(
        select(RoomElectrical.wiring_meters).where(RoomElectrical.room_id == room_id)
    )
    value = result.scalar_one_or_none()
    return float(value) if value is not None else None


async def _load_norms(db: Any) -> dict[str, Norm]:
    """Return {material_key: Norm} for all relevant norm keys.

    Keys used by the smeta engine (Phase 4):
      "grunt", "shpatlyovka", "oboy", "laminat", "plitka", "plintus",
      "elektr_kabel", "oboy_tekstura", "oboy_yolli", "oboy_damask",
      "oboy_geometrik", "oboy_gul", "oboy_bolalar"

    Loading all rows is intentional — the table is small and new keys are
    picked up automatically without code changes.
    """
    # The prices an admin set over the norm files (spec 2026-11-15), re-read at most every 30 s.
    from app.services.norm_overrides import refresh

    await refresh(db)
    result = await db.execute(select(Norm))
    return {n.material_key: n for n in result.scalars().all()}


async def _load_stage(room_id: uuid.UUID, db: Any) -> tuple[str, str, str]:
    """Return (current_state, floor_state, ceiling_state) for *room_id*.

    Mirrors app.routers.room_state's per-surface-override fallback: a NULL
    floor_state/ceiling_state on the row means "same stage as the room
    overall". A room with no RoomState row at all (never visited the
    construction-progress step) defaults to "xom" — the safest choice, since
    it includes every prep line rather than silently skipping one. This is
    what makes compute_estimate's stage-gating (suvoq/grunt/shpatlyovka)
    actually take effect on the main preview/create/PDF routes — without it,
    current_state defaults to None inside compute_estimate and those prep
    lines are silently dropped.
    """
    result = await db.execute(select(RoomState).where(RoomState.room_id == room_id))
    room_state = result.scalar_one_or_none()
    if room_state is None:
        return "xom", "xom", "xom"
    current = room_state.current_state
    return (
        current,
        room_state.floor_state or current,
        room_state.ceiling_state or current,
    )


def _computed_to_schema_lines(lines: list[ComputedLine]) -> list[EstimateLine]:
    return [
        EstimateLine(
            label=ln.label,
            formula=ln.formula,
            quantity=ln.qty,
            unit=ln.unit,
            unit_price=ln.unit_price_uzs,
            total_uzs=ln.subtotal_uzs,
            is_approximate=ln.is_approximate,
            store_id=ln.store_id,
            category=ln.category,
            warning=ln.warning,
            price_source=ln.price_source,
            source_url=ln.source_url,
            store_name=ln.store_name,
            price_checked_at=ln.price_checked_at,
            image_url=ln.image_url,
            market_status=ln.market_status,
        )
        for ln in lines
    ]


def _jsonb_lines_to_schema(raw_lines: list[dict]) -> list[EstimateLine]:
    """Convert JSONB-stored ComputedLine dicts back into EstimateLine rows."""
    return [
        EstimateLine(
            label=ln.get("label", ""),
            formula=ln.get("formula", ""),
            quantity=ln.get("qty", 0),
            unit=ln.get("unit", ""),
            unit_price=ln.get("unit_price_uzs", 0),
            total_uzs=ln.get("subtotal_uzs", 0),
            is_approximate=ln.get("is_approximate", False),
            store_id=ln.get("store_id"),
            category=ln.get("category", ""),
            warning=ln.get("warning"),
            price_source=ln.get("price_source"),
            source_url=ln.get("source_url"),
            store_name=ln.get("store_name"),
            price_checked_at=ln.get("price_checked_at"),
            image_url=ln.get("image_url"),
            market_status=ln.get("market_status"),
        )
        for ln in raw_lines
    ]


def _known_stores(*rows_maps: dict | None) -> dict[str, Any]:
    """The shops already loaded on the rows compute_estimate priced from (a Material's or a
    Furniture row's ``store``), by id — so preview/create need no extra query for them."""
    out: dict[str, Any] = {}
    for rows in rows_maps:
        for row in (rows or {}).values():
            store = getattr(row, "store", None)
            sid = getattr(store, "id", None)
            if sid is not None:
                out[str(sid)] = store
    return out


async def _attach_stores(
    lines: list[EstimateLine], db: Any, request: Request, known: dict[str, Any] | None = None,
) -> list[EstimateStore]:
    """Make each line's photo URL absolute and list, once, every shop the lines buy from.

    A saved estimate from before lines carried store_id has only store_name: such a line is
    matched to the one shop of that name (none when two share it). Shops not already loaded
    in *known* are fetched in one query; with nothing to look up, there is no query."""
    base = request_base_url(request)
    for ln in lines:
        if ln.image_url and ln.image_url.startswith("/"):
            ln.image_url = f"{base}{ln.image_url}"
    found: dict[str, Any] = dict(known or {})
    want_ids = {str(ln.store_id) for ln in lines if ln.store_id} - set(found)
    want_names = {ln.store_name for ln in lines if not ln.store_id and ln.store_name and ln.price_source != "market"}
    by_name: dict[str, list[Any]] = {}
    if want_ids or want_names:
        ids = []
        for sid in want_ids:
            try:
                ids.append(uuid.UUID(sid))
            except ValueError:
                pass
        clauses = []
        if ids:
            clauses.append(Store.id.in_(ids))
        if want_names:
            clauses.append(Store.name.in_(want_names))
        if clauses:
            result = await db.execute(select(Store).where(or_(*clauses)))
            for store in result.scalars().all():
                found[str(store.id)] = store
                by_name.setdefault(store.name, []).append(store)
    for ln in lines:
        if not ln.store_id and ln.store_name in by_name and len(by_name[ln.store_name]) == 1 \
                and ln.price_source != "market":
            ln.store_id = by_name[ln.store_name][0].id
    order: list[str] = []
    for ln in lines:
        sid = str(ln.store_id) if ln.store_id else None
        if sid and sid in found and sid not in order:
            order.append(sid)
    out = []
    for sid in order:
        st = found[sid]
        out.append(EstimateStore(
            id=st.id, name=st.name, district=st.district, address=getattr(st, "address", None),
            lat=float(st.lat) if getattr(st, "lat", None) is not None else None,
            lng=float(st.lng) if getattr(st, "lng", None) is not None else None,
            phone=st.phone, telegram=st.telegram,
        ))
    return out


def _lines_to_jsonb(lines: list[ComputedLine]) -> list[dict]:
    """Serialise ComputedLine list to plain dicts for JSONB storage."""
    return [dataclasses.asdict(ln) for ln in lines]


_LINE_FIELDS = {f.name for f in dataclasses.fields(ComputedLine)}


def _jsonb_to_computed(raw_lines: list[dict]) -> ComputedEstimate:
    """A stored line list (an Estimate row's, or a cached preview's) back into a ComputedEstimate,
    totals recomputed from the lines. Keys a ComputedLine does not have are ignored, missing
    ones defaulted, so a snapshot from any version loads."""
    lines = []
    for raw in raw_lines:
        row = {k: v for k, v in raw.items() if k in _LINE_FIELDS}
        for key, default in (("label", ""), ("formula", ""), ("qty", 0), ("unit", ""),
                             ("unit_price_uzs", 0), ("subtotal_uzs", 0)):
            row.setdefault(key, default)
        lines.append(ComputedLine(**row))
    return recompute_totals(lines)


# A preview is kept this long, so "save" and "PDF" can use exactly what the user saw.
_CALC_TTL = 6 * 3600


def _calc_key(user_id: Any, calculation_id: uuid.UUID) -> str:
    return f"estimate_calc:{user_id}:{calculation_id}"


async def _remember_calculation(
    user_id: Any, calculation_id: uuid.UUID, room_id: uuid.UUID, computed: ComputedEstimate, meta: dict,
) -> None:
    """Keep a preview for save/PDF. A cache failure only means they will price it again."""
    try:
        await cache_set(
            _calc_key(user_id, calculation_id),
            {"room_id": str(room_id), "lines": _lines_to_jsonb(computed.lines), "meta": meta},
            ttl=_CALC_TTL,
        )
    except Exception as exc:
        logger.warning("estimate.calc_cache_failed", error=str(exc))


async def _recall_calculation(
    user_id: Any, calculation_id: uuid.UUID | None, room_id: uuid.UUID,
) -> tuple[ComputedEstimate, dict] | None:
    """The preview *calculation_id* of this user's *room_id*, or None (expired, another room)."""
    if calculation_id is None:
        return None
    try:
        snap = await cache_get(_calc_key(user_id, calculation_id))
    except Exception:
        return None
    if not isinstance(snap, dict) or snap.get("room_id") != str(room_id):
        return None
    return _jsonb_to_computed(snap.get("lines") or []), dict(snap.get("meta") or {})


def _pricing_meta(
    rate: UsdRate, *, market: bool, checked: int = 0, updated: int = 0,
    summary: dict[str, int] | None = None,
) -> dict:
    """How an estimate was priced, stored with it (Estimate.meta) and returned with it."""
    return {
        "price_mode": "market" if market and updated > 0 else "catalog",
        "priced_at": datetime.now(timezone.utc).isoformat(),
        "market_checked": checked,
        "market_updated": updated,
        "market_summary": dict(summary or {}),
        "usd_rate": rate.rate,
        "usd_rate_source": rate.source,
        "usd_rate_fetched_at": rate.fetched_at.isoformat() if rate.fetched_at else None,
        "usd_rate_is_fallback": rate.is_fallback,
        "usd_rate_is_stale": rate.is_stale,
    }


def _meta_fields(meta: dict | None) -> dict[str, Any]:
    """EstimateResponse's provenance fields from a pricing meta (None: an old saved row)."""
    meta = meta or {}
    return {
        "price_mode": meta.get("price_mode") or "catalog",
        "priced_at": meta.get("priced_at"),
        "usd_rate_source": meta.get("usd_rate_source"),
        "usd_rate_fetched_at": meta.get("usd_rate_fetched_at"),
        "usd_rate_is_fallback": bool(meta.get("usd_rate_is_fallback", False)),
        "usd_rate_is_stale": bool(meta.get("usd_rate_is_stale", False)),
        "market_summary": dict(meta.get("market_summary") or {}),
    }


def _has_electrical(raw_lines: list[dict]) -> bool:
    """Any electrical line at all — compute_estimate always adds one, so
    this is nearly always True; electrical_confirmed (below) is what
    distinguishes a real point count from the fallback guess."""
    return any(ln.get("category") == "elektr" for ln in raw_lines)


def _electrical_confirmed(raw_lines: list[dict]) -> bool:
    return any(
        ln.get("category") == "elektr" and not ln.get("is_approximate", False)
        for ln in raw_lines
    )


def _totals_from_raw_lines(raw_lines: list[dict]) -> dict[str, int]:
    """Recompute the exact/approx/total/min/max split from a persisted
    Estimate's stored lines JSONB — never from the row's own total_uzs
    column.

    Every ComputedLine has always carried is_approximate + subtotal_uzs, so
    this works uniformly for a snapshot written before this split existed
    (its total_uzs column reflects the old exact-only sum) and one written
    after (whose column already matches). Recomputing here means an old
    snapshot renders with the correct full total instead of the
    historically-understated one, with no migration needed.
    """
    total_exact = sum(
        ln.get("subtotal_uzs", 0) for ln in raw_lines if not ln.get("is_approximate", False)
    )
    total_approx = sum(
        ln.get("subtotal_uzs", 0) for ln in raw_lines if ln.get("is_approximate", False)
    )
    total_uzs = total_exact + total_approx
    return {
        "total_exact_uzs": total_exact,
        "total_approx_uzs": total_approx,
        "total_uzs": total_uzs,
        "total_min": int(total_uzs * 0.9),
        "total_max": int((total_exact + total_approx * 1.3) * 1.1),
    }


def _is_guest(user: Any) -> bool:
    """A guest caller (identity check: only a real True, as deps.registered_user)."""
    return getattr(user, "is_guest", None) is True


async def _fill_ai_price_gaps_unless_guest(computed: ComputedEstimate, user: Any) -> ComputedEstimate:
    """The AI gap-fill costs an LLM call: a guest's estimate keeps the catalog /
    approximate prices instead (and says so, prices_approximate_for_guest)."""
    if _is_guest(user):
        return computed
    return await fill_ai_price_gaps(computed, user_id=str(user.id))


async def _with_market_prices(
    computed: ComputedEstimate, market: bool, user_id: str
) -> tuple[ComputedEstimate, int, int]:
    """Optionally reprice lines with real shop prices (see app.services.market_prices).

    Returns (estimate, lines_checked, lines_updated); (computed, 0, 0) when not asked for.
    """
    if not market:
        return computed, 0, 0
    if not market_prices_available():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Bozor narxlarini tekshirish hozircha yoqilmagan",
        )
    try:
        return await apply_market_prices(computed, user_id=user_id)
    except BudgetExceededError as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(exc))


async def _price_room(
    room_id: uuid.UUID, user: Any, db: Any, *, market: bool, cache_only: bool,
) -> tuple[Room, ComputedEstimate, dict[str, Any], dict]:
    """Price the room afresh: (room, estimate, shops already loaded, pricing meta).

    For save and PDF only: with *market*, market prices come from the cache (*cache_only*),
    so they never search the web or spend the daily limit. A guest gets neither AI nor market.
    """
    room, priced_room, materials_map, wiring_meters = await _load_room_for_pricing(room_id, user.id, db)
    norms_map = await _load_norms(db)
    current_state, floor_state, ceiling_state = await _load_stage(room_id, db)
    catalog = await load_estimate_catalog(db, priced_room)
    computed: ComputedEstimate = compute_estimate(
        priced_room, materials_map, norms_map,
        current_state=current_state, floor_state=floor_state, ceiling_state=ceiling_state,
        wiring_meters=wiring_meters, catalog=catalog,
    )
    computed = await _fill_ai_price_gaps_unless_guest(computed, user)
    use_market = market and not _is_guest(user) and market_prices_available()
    checked = updated = 0
    if use_market:
        computed, checked, updated = await apply_market_prices(
            computed, user_id=str(user.id), cache_only=cache_only,
        )
    rate = await get_usd_rate_info()
    meta = _pricing_meta(rate, market=use_market, checked=checked, updated=updated,
                         summary=market_summary(computed.lines))
    return room, computed, _known_stores(materials_map, catalog), meta


# ---------------------------------------------------------------------------
# POST /rooms/{room_id}/estimate/preview  (live preview, no persistence)
# ---------------------------------------------------------------------------

@router.get(
    "/plumbing-prices",
    status_code=status.HTTP_200_OK,
    summary="The prices the estimate's pipes are made of, for the studio's instant pipe cost",
)
async def plumbing_prices_for_room(room_id: uuid.UUID, current_user: CurrentUser, db: DbSession) -> dict:
    """What the room's estimate would charge per metre of pipe, per fitting, per collector and per metre
    of chase, shop prices included. Guests are users with rooms, so they are served by the same route."""
    from app.services.norm_overrides import refresh
    from app.services.plumbing import load_plumbing_norms
    from app.services.smeta import plumbing_prices

    _, priced_room, _, _ = await _load_room_for_pricing(room_id, current_user.id, db)
    await refresh(db)
    catalog = await load_estimate_catalog(db, priced_room)
    return plumbing_prices(catalog, load_plumbing_norms())


@router.post(
    "/estimate/preview",
    response_model=EstimateResponse,
    status_code=status.HTTP_200_OK,
    summary="Compute live smeta preview without persisting",
)
async def preview_estimate(
    room_id: uuid.UUID,
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
    market: bool = Query(default=False, description="Reprice materials with real shop prices"),
) -> EstimateResponse:
    """Compute a smeta for the room and return it without creating an Estimate row.

    Intended for real-time UI previews where the user is still configuring their
    design.  The returned ``id`` is a transient UUID and ``created_at`` is the
    current UTC time; neither value is stored in the database.
    """
    room, priced_room, materials_map, wiring_meters = await _load_room_for_pricing(
        room_id, current_user.id, db
    )
    norms_map = await _load_norms(db)
    current_state, floor_state, ceiling_state = await _load_stage(room_id, db)
    catalog = await load_estimate_catalog(db, priced_room)

    computed: ComputedEstimate = compute_estimate(
        priced_room, materials_map, norms_map,
        current_state=current_state, floor_state=floor_state, ceiling_state=ceiling_state,
        wiring_meters=wiring_meters, catalog=catalog,
    )
    computed = await _fill_ai_price_gaps_unless_guest(computed, current_user)
    # Market prices are a paid lookup too: ignored for a guest (market_checked=0).
    use_market = market and not _is_guest(current_user)
    computed, market_checked, market_updated = await _with_market_prices(
        computed, use_market, str(current_user.id)
    )
    rate = await get_usd_rate_info()
    usd_rate = rate.rate
    meta = _pricing_meta(rate, market=use_market, checked=market_checked, updated=market_updated,
                         summary=market_summary(computed.lines))
    calculation_id = uuid.uuid4()
    await _remember_calculation(current_user.id, calculation_id, room.id, computed, meta)
    lines = _computed_to_schema_lines(computed.lines)
    stores = await _attach_stores(lines, db, request, _known_stores(materials_map, catalog))

    return EstimateResponse(
        id=calculation_id,
        calculation_id=calculation_id,
        **_meta_fields(meta),
        room_id=room.id,
        lines=lines,
        stores=stores,
        total_uzs=computed.total_uzs,
        total_exact_uzs=computed.total_exact_uzs,
        total_approx_uzs=computed.total_approx_uzs,
        total_min=computed.total_min,
        total_max=computed.total_max,
        currency=_DEFAULT_CURRENCY,
        status="draft",
        created_at=datetime.now(timezone.utc),
        has_electrical=computed.has_electrical,
        electrical_confirmed=computed.electrical_confirmed,
        usd_rate=usd_rate,
        total_usd=round(uzs_to_usd(computed.total_uzs, usd_rate)),
        market_prices_available=market_prices_available(),
        market_checked=market_checked,
        market_updated=market_updated,
        prices_approximate_for_guest=_is_guest(current_user),
    )


# ---------------------------------------------------------------------------
# POST /rooms/{room_id}/estimate
# ---------------------------------------------------------------------------

@router.post(
    "/estimate",
    response_model=EstimateResponse,
    status_code=status.HTTP_200_OK,
    summary="Compute and persist a smeta snapshot for a room",
)
async def create_estimate(
    room_id: uuid.UUID,
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
    calculation_id: uuid.UUID | None = Query(
        default=None, description="Save this preview exactly as it was shown (its calculation_id)"
    ),
    market: bool = Query(
        default=False,
        description="Without a (still cached) calculation_id: use the market prices already looked up",
    ),
) -> EstimateResponse:
    """Persist the estimate the user is looking at.

    With *calculation_id* (the preview's), the saved lines are that preview's, market prices
    included: nothing is priced again. When that preview is gone (expired after _CALC_TTL),
    the room is priced again, and with *market* the market prices come from the cache only:
    saving never searches the web or spends the daily limit.
    """
    known: dict[str, Any] = {}
    recalled = None
    if calculation_id is not None:
        room = await _load_room_for_user(room_id, current_user.id, db)
        recalled = await _recall_calculation(current_user.id, calculation_id, room.id)
    if recalled is not None:
        computed, meta = recalled
    else:
        room, computed, known, meta = await _price_room(
            room_id, current_user, db, market=market, cache_only=True,
        )

    # Persist immutable snapshot
    estimate = Estimate(
        room_id=room.id,
        lines=_lines_to_jsonb(computed.lines),
        total_uzs=computed.total_uzs,
        currency=_DEFAULT_CURRENCY,
        status="final",
        meta=meta,
    )
    db.add(estimate)
    await db.flush()
    await db.refresh(estimate)
    usd_rate = float(meta.get("usd_rate") or await get_usd_rate())
    lines = _computed_to_schema_lines(computed.lines)
    stores = await _attach_stores(lines, db, request, known)

    return EstimateResponse(
        id=estimate.id,
        **_meta_fields(meta),
        market_checked=int(meta.get("market_checked") or 0),
        market_updated=int(meta.get("market_updated") or 0),
        room_id=room.id,
        lines=lines,
        stores=stores,
        total_uzs=computed.total_uzs,
        total_exact_uzs=computed.total_exact_uzs,
        total_approx_uzs=computed.total_approx_uzs,
        total_min=computed.total_min,
        total_max=computed.total_max,
        currency=estimate.currency,
        status=estimate.status,
        created_at=estimate.created_at,
        has_electrical=computed.has_electrical,
        electrical_confirmed=computed.electrical_confirmed,
        usd_rate=usd_rate,
        total_usd=round(uzs_to_usd(computed.total_uzs, usd_rate)),
        market_prices_available=market_prices_available(),
        prices_approximate_for_guest=_is_guest(current_user),
    )


# ---------------------------------------------------------------------------
# GET /rooms/{room_id}/estimates?limit=&offset=  (paginated history)
# ---------------------------------------------------------------------------

@router.get(
    "/estimates",
    response_model=PaginatedEstimates,
    summary="Paginated estimate history for a room, newest first",
)
async def list_estimates(
    room_id: uuid.UUID,
    current_user: CurrentUser,
    db: DbSession,
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> PaginatedEstimates:
    # Ownership check — 404s if the room doesn't exist or isn't owned by the user.
    await _load_room_for_user(room_id, current_user.id, db)

    count_result = await db.execute(
        select(func.count()).select_from(Estimate).where(Estimate.room_id == room_id)
    )
    total = count_result.scalar_one()

    result = await db.execute(
        select(Estimate)
        .where(Estimate.room_id == room_id)
        .order_by(Estimate.created_at.desc())
        .offset(offset)
        .limit(limit)
    )
    estimates = result.scalars().all()

    return PaginatedEstimates(
        items=[EstimateSummary.model_validate(e) for e in estimates],
        total=total,
        limit=limit,
        offset=offset,
    )


# ---------------------------------------------------------------------------
# GET /rooms/{room_id}/estimate.pdf  +  GET /rooms/{room_id}/estimate/pdf
# ---------------------------------------------------------------------------


def _pdf_content_disposition(room_name: str, day: date) -> str:
    """`Content-Disposition` for the estimate PDF. HTTP headers are latin-1, so a Cyrillic room
    name ("Ванная", the app's ru default) used to make the response a 500. The plain `filename`
    keeps only the name's ASCII letters; `filename*` (RFC 5987) carries the whole name."""
    words = re.sub(r"\s+", "_", (room_name or "").strip())
    ascii_name = re.sub(r"_+", "_", re.sub(r"[^A-Za-z0-9_-]", "", words)).strip("_")
    plain = f"smeta_{ascii_name}_{day}.pdf" if ascii_name else f"smeta_{day}.pdf"
    full = f"smeta_{words}_{day}.pdf" if words else plain
    return f'attachment; filename="{plain}"; filename*=UTF-8\'\'{quote(full, safe="")}'


async def _load_saved_estimate(estimate_id: uuid.UUID, room: Room, db: Any) -> Estimate:
    """A saved estimate of *room* (already checked to be the caller's), else 404."""
    result = await db.execute(
        select(Estimate).where(Estimate.id == estimate_id, Estimate.room_id == room.id)
    )
    estimate = result.scalar_one_or_none()
    if estimate is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Estimate not found")
    return estimate


async def _generate_estimate_pdf(
    room_id: uuid.UUID,
    current_user: CurrentUser,
    db: DbSession,
    market: bool = False,
    lang: str = DEFAULT_LANGUAGE,
    estimate_id: uuid.UUID | None = None,
    calculation_id: uuid.UUID | None = None,
) -> StreamingResponse:
    """The PDF of the estimate the user chose: a saved one (*estimate_id*), the preview on their
    screen (*calculation_id*), or, with neither (or that preview expired), a fresh calculation
    whose market prices, if asked for, come from the cache only. Never a new market search."""
    guest = _is_guest(current_user)
    computed: ComputedEstimate | None = None
    meta: dict | None = None
    if estimate_id is not None or calculation_id is not None:
        room = await _load_room_for_user(room_id, current_user.id, db)
        if estimate_id is not None:
            saved = await _load_saved_estimate(estimate_id, room, db)
            computed = _jsonb_to_computed(saved.lines or [])
            meta = dict(saved.meta or {})
            meta.setdefault("priced_at", saved.created_at.isoformat() if saved.created_at else None)
        else:
            recalled = await _recall_calculation(current_user.id, calculation_id, room.id)
            if recalled is not None:
                computed, meta = recalled
    if computed is None:
        room, computed, _, meta = await _price_room(
            room_id, current_user, db, market=market, cache_only=True,
        )

    pdf_bytes = _build_pdf(room, computed, lang=lang, guest_note=guest, meta=meta)

    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": _pdf_content_disposition(room.name, _priced_day(meta))},
    )


@router.get(
    "/estimate.pdf",
    response_class=StreamingResponse,
    summary="Download the latest smeta as a ReportLab PDF",
)
async def get_estimate_pdf(
    room_id: uuid.UUID,
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
    market: bool = Query(default=False, description="Use the market prices already looked up (cache only)"),
    estimate_id: uuid.UUID | None = Query(default=None, description="PDF of this saved estimate"),
    calculation_id: uuid.UUID | None = Query(default=None, description="PDF of this preview"),
) -> StreamingResponse:
    return await _generate_estimate_pdf(
        room_id, current_user, db, market, lang=_pdf_language(request, current_user),
        estimate_id=estimate_id, calculation_id=calculation_id,
    )


@router.get(
    "/estimate/pdf",
    response_class=StreamingResponse,
    summary="Download the latest smeta as a ReportLab PDF (slash-path alias)",
)
async def get_estimate_pdf_alias(
    room_id: uuid.UUID,
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
    market: bool = Query(default=False, description="Use the market prices already looked up (cache only)"),
    estimate_id: uuid.UUID | None = Query(default=None, description="PDF of this saved estimate"),
    calculation_id: uuid.UUID | None = Query(default=None, description="PDF of this preview"),
) -> StreamingResponse:
    return await _generate_estimate_pdf(
        room_id, current_user, db, market, lang=_pdf_language(request, current_user),
        estimate_id=estimate_id, calculation_id=calculation_id,
    )


# ---------------------------------------------------------------------------
# GET /estimates/{estimate_id}  (full estimate response, not room-scoped)
# ---------------------------------------------------------------------------

@estimates_router.get(
    "/{estimate_id}",
    response_model=EstimateResponse,
    summary="Get a single persisted estimate by id",
)
async def get_estimate(
    estimate_id: uuid.UUID,
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
) -> EstimateResponse:
    result = await db.execute(
        select(Estimate)
        .join(Room, Estimate.room_id == Room.id)
        .join(Apartment, Room.apartment_id == Apartment.id)
        .where(
            Estimate.id == estimate_id,
            Apartment.user_id == current_user.id,
            Room.deleted == False,
        )
    )
    estimate = result.scalar_one_or_none()
    if estimate is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Estimate not found")

    raw_lines: list[dict] = estimate.lines or []
    totals = _totals_from_raw_lines(raw_lines)
    meta = getattr(estimate, "meta", None)
    # A saved estimate keeps the rate it was converted at; one saved before that, today's.
    usd_rate = float((meta or {}).get("usd_rate") or await get_usd_rate())
    if meta is None:
        meta = _pricing_meta(await get_usd_rate_info(), market=False)
        meta["priced_at"] = estimate.created_at.isoformat() if estimate.created_at else None
        meta["price_mode"] = "market" if any(ln.get("price_source") == "market" for ln in raw_lines) else "catalog"
    lines = _jsonb_lines_to_schema(raw_lines)
    stores = await _attach_stores(lines, db, request)

    return EstimateResponse(
        id=estimate.id,
        **_meta_fields(meta),
        market_checked=int(meta.get("market_checked") or 0),
        market_updated=int(meta.get("market_updated") or 0),
        room_id=estimate.room_id,
        lines=lines,
        stores=stores,
        total_uzs=totals["total_uzs"],
        total_exact_uzs=totals["total_exact_uzs"],
        total_approx_uzs=totals["total_approx_uzs"],
        total_min=totals["total_min"],
        total_max=totals["total_max"],
        currency=estimate.currency,
        status=estimate.status,
        created_at=estimate.created_at,
        has_electrical=_has_electrical(raw_lines),
        electrical_confirmed=_electrical_confirmed(raw_lines),
        usd_rate=usd_rate,
        total_usd=round(uzs_to_usd(totals["total_uzs"], usd_rate)),
        prices_approximate_for_guest=_is_guest(current_user),
    )


# ---------------------------------------------------------------------------
# PDF generation (ReportLab)
# ---------------------------------------------------------------------------

_BRAND_BLUE = colors.HexColor("#2F55D4")
# The andoza.ai horizontal logo (900 x 279 px), trimmed; the PDF header scales it by width.
_LOGO_PATH = Path(__file__).resolve().parent.parent / "assets" / "logo-horizontal.png"
_LOGO_RATIO = 279 / 900
_AMBER = colors.HexColor("#FB8C00")
_LIGHT_GREY = colors.HexColor("#F5F5F5")
_MID_GREY = colors.HexColor("#9E9E9E")

# ReportLab's built-in Helvetica has no Cyrillic glyphs (a Russian PDF would show black boxes), so
# the PDF uses the first TrueType font found here, regular and bold. DejaVu Sans is the Debian
# package fonts-dejavu-core, which the backend Dockerfile installs; Arial is macOS's, for local
# runs. With none of them the PDF keeps Helvetica, which still draws Uzbek and English.
_FONT_CANDIDATES: tuple[tuple[str, str], ...] = (
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    ("/usr/share/fonts/TTF/DejaVuSans.ttf", "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf"),
    ("/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf"),
)
_FALLBACK_FONTS = ("Helvetica", "Helvetica-Bold")


@functools.lru_cache(maxsize=1)
def _pdf_fonts() -> tuple[str, str]:
    """(regular, bold) font names for the PDF, registering the TrueType pair on first use."""
    for regular_path, bold_path in _FONT_CANDIDATES:
        if not (Path(regular_path).is_file() and Path(bold_path).is_file()):
            continue
        try:
            pdfmetrics.registerFont(TTFont("SmetaSans", regular_path))
            pdfmetrics.registerFont(TTFont("SmetaSans-Bold", bold_path))
            pdfmetrics.registerFontFamily("SmetaSans", normal="SmetaSans", bold="SmetaSans-Bold",
                                          italic="SmetaSans", boldItalic="SmetaSans-Bold")
        except Exception as exc:  # a broken font file must not take the PDF down
            logger.warning("estimate_pdf.font_failed", path=regular_path, error=str(exc))
            continue
        return "SmetaSans", "SmetaSans-Bold"
    logger.warning("estimate_pdf.no_cyrillic_font")
    return _FALLBACK_FONTS


def _pdf_language(request: Request, user: Any) -> str:
    """The PDF's language: the app's (Accept-Language, which the web client always sends), else
    the language saved on the account, else Uzbek."""
    if request.headers.get("accept-language"):
        return request_language(request)
    saved = getattr(user, "language", None)
    return saved if saved in SUPPORTED_LANGUAGES else DEFAULT_LANGUAGE


# The lines table: item, working, quantity, unit, unit price, total. They add up to the 17 cm between
# the margins. The unit column holds the longest unit word in any language («комплектов»): narrower,
# it ran over the quantity beside it. Sized for the server's font (DejaVu), wider than a Mac's.
_PDF_COL_WIDTHS = [5.0 * cm, 3.5 * cm, 1.5 * cm, 2.4 * cm, 2.3 * cm, 2.3 * cm]


def _fmt_qty(n: int | float) -> str:
    """A quantity as the estimate has it: up to two decimals, none when it is whole (29.92, 2.9, 13)."""
    whole, _, frac = f"{float(n):,.2f}".partition(".")
    frac = frac.rstrip("0")
    return whole.replace(",", " ") + (f".{frac}" if frac else "")


def _priced_day(meta: dict | None) -> date:
    """The day an estimate's prices are from (its pricing meta), else today."""
    raw = (meta or {}).get("priced_at")
    if raw:
        try:
            return datetime.fromisoformat(str(raw)).date()
        except ValueError:
            pass
    return date.today()


def _build_pdf(
    room: Room, est: ComputedEstimate, lang: str = DEFAULT_LANGUAGE, guest_note: bool = False,
    meta: dict | None = None,
) -> bytes:
    """Render *est* as a PDF in *lang* (uz/ru/en) and return raw bytes. *guest_note*
    adds the "prices are approximate, sign up" line under the totals."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        rightMargin=2 * cm,
        leftMargin=2 * cm,
        topMargin=2.5 * cm,
        bottomMargin=2.5 * cm,
        title=f"andoza.ai {smeta_t('sarlavha', lang)} — {room.name}",
        author="andoza.ai",
    )
    doc.build(_pdf_story(room, est, lang, _pdf_fonts(), guest_note=guest_note, meta=meta))
    return buf.getvalue()


def _pdf_story(
    room: Room, est: ComputedEstimate, lang: str, fonts: tuple[str, str], guest_note: bool = False,
    meta: dict | None = None,
) -> list[Any]:
    """The PDF's flowables. Every fixed text and each line's label, unit, warning and formula are
    in *lang* (app.services.smeta_text, the web page's vocabulary); numbers are as computed."""
    font, font_bold = fonts

    def tx(key: str, **values: object) -> str:
        return pdf_text(key, lang, **values)

    styles = getSampleStyleSheet()
    h1 = ParagraphStyle(
        "SmH1",
        parent=styles["Title"],
        fontName=font_bold,
        fontSize=18,
        textColor=_BRAND_BLUE,
        spaceAfter=4,
    )
    h2 = ParagraphStyle(
        "SmH2",
        parent=styles["Heading2"],
        fontName=font_bold,
        fontSize=11,
        textColor=_BRAND_BLUE,
        spaceBefore=10,
        spaceAfter=4,
    )
    normal = ParagraphStyle("SmNormal", parent=styles["Normal"], fontName=font)
    small = ParagraphStyle(
        "SmSmall",
        parent=normal,
        fontSize=8,
        textColor=_MID_GREY,
    )
    warning_style = ParagraphStyle(
        "SmWarning",
        parent=normal,
        fontSize=8,
        textColor=_AMBER,
    )
    disclaimer = ParagraphStyle(
        "SmDisclaimer",
        parent=normal,
        fontSize=9,
        textColor=_MID_GREY,
        spaceBefore=6,
    )

    story: list[Any] = []

    # ---- Header -------------------------------------------------------
    if _LOGO_PATH.exists():
        logo = Image(str(_LOGO_PATH), width=5 * cm, height=5 * cm * _LOGO_RATIO)
        logo.hAlign = "LEFT"
        story.append(logo)
        story.append(Spacer(1, 0.3 * cm))
    story.append(Paragraph(smeta_t("sarlavha", lang), h1))
    story.append(Paragraph(
        f"{tx('room')}: <b>{xml_escape(room.name)}</b> &nbsp;|&nbsp; {tx('date')}: {_priced_day(meta):%d.%m.%Y}",
        normal,
    ))
    # Where the prices come from: the catalog, or (some lines) shop pages found on the web.
    market_lines = sum(1 for ln in est.lines if ln.price_source == "market")
    source = (tx("price_source_market", count=market_lines) if market_lines
              else tx("price_source_catalog"))
    story.append(Paragraph(f"{tx('price_source')}: {xml_escape(source)}", small))
    story.append(Spacer(1, 0.4 * cm))
    story.append(HRFlowable(width="100%", thickness=1, color=_BRAND_BLUE))
    story.append(Spacer(1, 0.3 * cm))

    # ---- Cost breakdown + lines grouped by category -------------------
    # The same seven groups the web page shows (app.services.smeta_groups); each line keeps its
    # store under its name, since that is what is needed to go and buy it.
    groups = group_lines(est.lines)
    grand = sum(g.subtotal for g in groups)

    def _fmt_num(n: int | float) -> str:
        return f"{int(n):,}".replace(",", " ")

    def _group_label(g: Any) -> str:
        label = smeta_t(f"toifa.{g.key}", lang)
        return g.label if label == f"toifa.{g.key}" else label

    if groups:
        story.append(Paragraph(smeta_t("taqsimot", lang), h2))
        summary = [["", tx("category"), tx("share"), tx("amount_uzs")]]
        for g in groups:
            summary.append(["", _group_label(g), format_share(share(g.subtotal, grand)), _fmt_num(g.subtotal)])
        summary_tbl = Table(summary, colWidths=[0.5 * cm, 9.5 * cm, 2.5 * cm, 4.5 * cm])
        summary_style = [
            ("FONTNAME", (0, 0), (-1, -1), font),
            ("FONTSIZE", (0, 0), (-1, -1), 9),
            ("FONTNAME", (0, 0), (-1, 0), font_bold),
            ("TEXTCOLOR", (0, 0), (-1, 0), _BRAND_BLUE),
            ("LINEBELOW", (0, 0), (-1, 0), 0.5, _BRAND_BLUE),
            ("ALIGN", (2, 0), (-1, -1), "RIGHT"),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]
        for i, g in enumerate(groups, start=1):
            summary_style.append(("BACKGROUND", (0, i), (0, i), colors.HexColor(GROUP_COLOUR[g.key])))
            summary_style.append(("LINEBELOW", (0, i), (-1, i), 0.25, _LIGHT_GREY))
        summary_tbl.setStyle(TableStyle(summary_style))
        story.append(summary_tbl)
        story.append(Spacer(1, 0.2 * cm))

    col_widths = _PDF_COL_WIDTHS

    def _header_row() -> list[str]:
        return [tx("col_item"), tx("col_formula"), tx("col_qty"), tx("col_unit"),
                tx("col_price"), tx("col_total")]

    def _line_row(ln: ComputedLine) -> list[Any]:
        prefix = "≈ " if ln.is_approximate else ""
        label = xml_escape(localize_label(ln.label, lang))
        name = Paragraph(label, normal)
        if ln.price_source == "market" and ln.store_name:
            checked = f", {date.fromisoformat(ln.price_checked_at):%d.%m.%Y}" if ln.price_checked_at else ""
            name = Paragraph(
                f"{label}<br/><font size='7' color='#9E9E9E'>{tx('market_price')}: "
                f"{xml_escape(ln.store_name)}{checked}</font>",
                normal,
            )
        elif ln.store_name:
            name = Paragraph(
                f"{label}<br/><font size='7' color='#9E9E9E'>{smeta_t('dokon', lang)}: "
                f"{xml_escape(ln.store_name)}</font>",
                normal,
            )
        return [
            name,
            Paragraph(f"<font size='7'>{xml_escape(localize_formula(ln.formula, lang))}</font>", normal),
            _fmt_qty(ln.qty),
            localize_unit(ln.unit, ln.qty, lang),
            _fmt_num(ln.unit_price_uzs),
            prefix + _fmt_num(ln.subtotal_uzs),
        ]

    def _table_style() -> TableStyle:
        return TableStyle([
            ("FONTNAME", (0, 0), (-1, -1), font),
            ("BACKGROUND", (0, 0), (-1, 0), _BRAND_BLUE),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), font_bold),
            ("FONTSIZE", (0, 0), (-1, 0), 8),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, _LIGHT_GREY]),
            ("FONTSIZE", (0, 1), (-1, -1), 8),
            ("ALIGN", (2, 0), (-1, -1), "RIGHT"),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("GRID", (0, 0), (-1, -1), 0.25, _MID_GREY),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ])

    for g in groups:
        group_label = _group_label(g)
        story.append(Paragraph(
            f"{group_label} <font size='9' color='#9E9E9E'>({smeta_t('qator', lang, count=len(g.lines))})</font>", h2,
        ))

        table_data: list[list[Any]] = [_header_row()]
        for ln in g.lines:
            table_data.append(_line_row(ln))
            if ln.warning:
                table_data.append([
                    Paragraph(
                        f"⚠ {xml_escape(localize_warning(ln.warning, lang))}",
                        warning_style,
                    ),
                    "", "", "", "", "",
                ])
        table_data.append([tx("group_total", group=group_label), "", "", "", "", _fmt_num(g.subtotal)])

        tbl = Table(table_data, colWidths=col_widths, repeatRows=1)
        tbl.setStyle(_table_style())
        # the group's subtotal: one spanning cell, then the amount
        tbl.setStyle(TableStyle([
            ("SPAN", (0, -1), (4, -1)),
            ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#E3F2FD")),
            ("FONTNAME", (0, -1), (-1, -1), font_bold),
            ("ALIGN", (0, -1), (4, -1), "RIGHT"),
        ]))
        story.append(tbl)
        story.append(Spacer(1, 0.3 * cm))

    # ---- Footer / totals ----------------------------------------------
    story.append(HRFlowable(width="100%", thickness=1, color=_BRAND_BLUE))
    story.append(Spacer(1, 0.2 * cm))

    total_data = [
        [tx("total"), f"{_fmt_num(est.total_uzs)} UZS"],
        [tx("total_min"), f"{_fmt_num(est.total_min)} UZS"],
        [tx("total_max"), f"{_fmt_num(est.total_max)} UZS"],
    ]
    if est.total_approx_uzs > 0:
        total_data.append([tx("total_approx"), f"{_fmt_num(est.total_approx_uzs)} UZS"])
    total_tbl = Table(
        total_data,
        colWidths=[10 * cm, 5 * cm],
    )
    total_tbl.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, -1), font_bold),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("TEXTCOLOR", (0, 0), (-1, 0), _BRAND_BLUE),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    story.append(total_tbl)
    story.append(Spacer(1, 0.3 * cm))

    if guest_note:
        # A guest's estimate skipped the AI gap-fill and market prices.
        story.append(Paragraph(xml_escape(tx("guest_prices_note")), warning_style))

    story.append(Paragraph(xml_escape(tx("disclaimer")), disclaimer))

    # Keyed to electrical_confirmed, not has_electrical (there's always an
    # electrical line) — the warning belongs on the fallback-guess case, not
    # the case where the user already placed real points.
    if not est.electrical_confirmed:
        story.append(Paragraph(f"⚠  {xml_escape(tx('electrical_warning'))}", warning_style))

    story.append(Spacer(1, 0.5 * cm))
    story.append(Paragraph(
        f"{tx('made_by')}: andoza.ai &nbsp;|&nbsp; {datetime.now(tz=timezone.utc):%d.%m.%Y %H:%M} UTC",
        small,
    ))
    return story
