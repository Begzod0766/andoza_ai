"""Running one «3 variantli dizayn» (spec 2026-12-18 «AI o'zi chizgan ilhom»), in the Celery worker.

1. One text call writes three concepts (``generate_concepts``).
2. For each concept, at the same time: draw the inspiration picture, keep it in storage under
   ``ai-inspiration/<room_id>/<set_id>/``, and run it through the image-design pipeline
   (``design_room(..., image=...)``) with the concept's words as the request.
3. Each variant is written to the row the moment it is ready, so the studio fills its cards one by
   one. Before it is written it is kept apart from the variants already shown (``diversify``): the
   first one shown never changes afterwards.

A variant that fails is marked failed (its card offers a free retry, ``run_retry``). When no picture
at all could be drawn, the user's try is given back and the plain single design is made instead
(``fallback_plan``), counted in the text designer's pool as it always was.

Everything outside is passed in (``Deps``) so the tests run it without a database, a provider or
storage. The database session is used by one coroutine at a time (``lock``).
"""
from __future__ import annotations

import asyncio
import dataclasses
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

import structlog

from app.services.ai_concept_fidelity import align_floor, align_furniture, card_copy, image_brief
from app.services.ai_concept_lighting import lighting_brief, refine_lighting
from app.services.ai_concepts import (
    KINDS, Concept, approx_price, concept_wants, diversify, fit_concept_walls, generate_concepts,
)
from app.services.product_description import PATTERN_WORDS_UZ, color_words_uz
from app.services.design_image import prepare_design_image
from app.services.image_gen import ImageGenError, ImageRefused, generate_image, inspiration_prompt

log = structlog.get_logger(__name__)

ERR_IMAGE = "Rasm chizilmadi"
ERR_PLAN = "Dizayn tayyorlanmadi"
ERR_STALE = "Vaqt tugadi"


def avoid_of(plan: dict) -> dict:
    """What of *plan* the next design is to differ from, in the shape ``design_room(avoid=…)`` reads
    (the same as the studio's «Boshqa variant» sends)."""
    main = (plan.get("walls") or {}).get("main") or {}
    accent = (plan.get("walls") or {}).get("accent") or {}
    floor = plan.get("floor") or {}
    return {
        "wall_color": main.get("color") if main.get("type") == "paint" else None,
        "paint_id": main.get("material_id") if main.get("type") == "paint" else None,
        "wallpaper_id": main.get("id") if main.get("type") == "shop_oboy" else None,
        "accent_wall": accent.get("wall"),
        "accent_color": accent.get("color"),
        "floor_id": floor.get("id") if floor.get("type") == "shop_floor" else None,
        "floor_type": floor.get("type"),
        "lights": [l.get("type") for l in plan.get("lights") or [] if isinstance(l, dict)][:8],
    }


_FLOOR_WORDS = {"laminat": "laminat", "parket": "parket", "plitka": "kafel"}


def concept_request(concept: Concept, prompt: str) -> str:
    """What the image designer is asked, beside the picture: the concept in the user's language, what it
    wants of the walls and floor (the picture was drawn from these), its palette, and the user's own words."""
    wall = concept.wall or {}
    if wall.get("kind") == "wallpaper":
        pattern = PATTERN_WORDS_UZ.get(wall.get("pattern") or "", "")
        wall_said = f"{pattern + ' ' if pattern else ''}oboy, {color_words_uz([wall['color']])} ({wall['color']})"
    else:
        wall_said = f"bo'yoq, {color_words_uz([wall['color']])} ({wall['color']})"
    floor = concept.floor or {}
    floor_said = _FLOOR_WORDS.get(floor.get("category") or "", "pol")
    if floor.get("color"):
        floor_said += f", {color_words_uz([floor['color']])} ({floor['color']})"
    palette = ", ".join(concept.palette[:5])
    prefix = (
        f"{concept.name}. {concept.idea} Devor: {wall_said}. Pol: {floor_said}. Palitra: {palette}. "
    )
    request = f"So'rov: {prompt}"
    return prefix[:max(0, 700 - len(request))] + request


def image_key(room_id: Any, set_id: Any, kind: str, attempt: int = 0) -> str:
    suffix = f"-r{attempt}" if attempt else ""
    return f"ai-inspiration/{room_id}/{set_id}/{kind}{suffix}.jpg"


@dataclass
class Deps:
    """What the runner reaches outside with."""
    # (room, prompt, room_type, db) -> (summary, furniture, shop)
    inputs: Callable[..., Awaitable[tuple[dict, list[dict], Any]]]
    # (furniture ids, db) -> {id: price}
    furniture_prices: Callable[..., Awaitable[dict[str, int]]]
    upload: Callable[..., Awaitable[str]]
    refund: Callable[..., Awaitable[None]]
    draw: Callable[..., Awaitable[bytes]] = generate_image
    concepts: Callable[..., Awaitable[list[Concept]]] = generate_concepts
    design: Callable[..., Awaitable[Any]] = None  # type: ignore[assignment]
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    def __post_init__(self) -> None:
        if self.design is None:
            from app.services.ai_designer import design_room

            self.design = design_room


def _set_variant(row, kind: str, **changes) -> None:
    """Change one variant; the list is replaced so the JSONB column is written."""
    row.variants = [({**v, **changes} if v["kind"] == kind else v) for v in row.variants]


def _variant(row, kind: str) -> dict:
    return next(v for v in row.variants if v["kind"] == kind)


def _plan_dict(plan: Any) -> dict:
    return dataclasses.asdict(plan) if dataclasses.is_dataclass(plan) else dict(plan)


def new_variant(concept: Concept) -> dict:
    return {
        "kind": concept.kind, "status": "pending", "name": concept.name, "idea": concept.idea,
        "palette": concept.palette, "image_key": None, "plan": None, "price_uzs": None, "error": None,
        "concept": concept.to_dict(),
    }


async def _commit(db, deps: Deps) -> None:
    await db.commit()


async def _run_variant(
    db, row, room, kind: str, summary: dict, furniture: list[dict], shop, deps: Deps, attempt: int = 0,
) -> str:
    """Draw and design one variant; returns "ready", "image_failed" or "plan_failed"."""
    concept = Concept.from_dict(_variant(row, kind)["concept"])
    async with deps.lock:
        _set_variant(row, kind, status="drawing", error=None)
        await _commit(db, deps)
    try:
        brief = " ".join((concept.image_prompt, image_brief(row.prompt, summary),
                          lighting_brief(concept.kind, row.prompt, summary.get("room_type"))))
        picture = await deps.draw(inspiration_prompt(brief, summary))
        key = image_key(row.room_id, row.id, kind, attempt)
        async with deps.lock:
            await deps.upload(picture, key, content_type="image/jpeg")
            _set_variant(row, kind, status="planning", image_key=key)
            await _commit(db, deps)
    except (ImageRefused, ImageGenError) as exc:
        log.warning("ai_concepts.image_failed", kind=kind, error=str(exc))
        async with deps.lock:
            _set_variant(row, kind, status="failed", error=ERR_IMAGE)
            await _commit(db, deps)
        return "image_failed"
    except Exception as exc:  # noqa: BLE001 — storage down: this card fails, the others go on
        log.warning("ai_concepts.image_store_failed", kind=kind, error=str(exc))
        async with deps.lock:
            _set_variant(row, kind, status="failed", error=ERR_IMAGE)
            await _commit(db, deps)
        return "image_failed"

    try:
        prepared = await asyncio.to_thread(prepare_design_image, picture, "image/jpeg")
        taken_now = [v["plan"] for v in row.variants if v["status"] == "ready" and v["kind"] != kind and v.get("plan")]
        plan = _plan_dict(await deps.design(
            concept_request(concept, row.prompt), summary, furniture, user_id=str(row.user_id),
            image=prepared, shop=shop, avoid=[avoid_of(p) for p in taken_now] or None, wants=concept_wants(concept),
        ))
    except Exception as exc:  # noqa: BLE001 — the model failed for this one picture
        log.warning("ai_concepts.plan_failed", kind=kind, error=str(exc))
        async with deps.lock:
            _set_variant(row, kind, status="failed", error=ERR_PLAN)
            await _commit(db, deps)
        return "plan_failed"

    async with deps.lock:
        # Kept apart from what is on screen by now (another variant may have finished meanwhile).
        taken = [v["plan"] for v in row.variants if v["status"] == "ready" and v["kind"] != kind and v.get("plan")]
        fit_concept_walls(plan, concept, taken, shop)
        diversify(plan, concept, taken, shop, furniture, summary.get("room_type"))
        align_floor(plan, concept, row.prompt, shop, taken)
        align_furniture(plan, row.prompt, summary, furniture)
        refine_lighting(plan, concept.kind, row.prompt, summary.get("room_type"))
        name, idea = card_copy(plan, concept)
        plan["title"] = name
        ids = [str(f.get("id")) for f in plan.get("furniture") or [] if f.get("id")]
        try:
            prices = await deps.furniture_prices(ids, db) if ids else {}
        except Exception:  # noqa: BLE001 — a price is a bonus
            prices = {}
        _set_variant(row, kind, status="ready", plan=plan, name=name, idea=idea, price_uzs=approx_price(plan, summary, prices))
        await _commit(db, deps)
    return "ready"


async def _fallback(db, row, summary: dict, furniture: list[dict], shop, deps: Deps) -> None:
    """No picture could be drawn: the try goes back to the user, the single design is made instead."""
    try:
        await deps.refund(str(row.user_id), "ai_concept")
    except Exception as exc:  # noqa: BLE001
        log.warning("ai_concepts.refund_failed", error=str(exc))
    try:
        plan = await deps.design(row.prompt, summary, furniture, user_id=str(row.user_id), shop=shop)
        row.fallback_plan = _plan_dict(plan)
        row.status = "fallback"
    except Exception as exc:  # noqa: BLE001 — budget, provider, an unusable answer
        log.warning("ai_concepts.fallback_failed", error=str(exc))
        row.status = "failed"
    await _commit(db, deps)


async def run_set(db, row, room, deps: Deps) -> None:
    """The whole set: concepts, then the three variants at once, then the set's status."""
    summary, furniture, shop = await deps.inputs(room, row.prompt, row.room_type, db)
    try:
        style = getattr(row, "style", None)
        concepts = await (deps.concepts(row.prompt, summary, shop, row.avoid or [], style=style) if style
                          else deps.concepts(row.prompt, summary, shop, row.avoid or []))
    except Exception as exc:  # noqa: BLE001 — no concepts: the single design, the try given back
        log.warning("ai_concepts.concepts_failed", error=str(exc))
        await _fallback(db, row, summary, furniture, shop, deps)
        return
    row.variants = [new_variant(c) for c in concepts]
    await _commit(db, deps)

    outcomes = await asyncio.gather(
        *(_run_variant(db, row, room, k, summary, furniture, shop, deps) for k in KINDS),
        return_exceptions=True,
    )
    for kind, outcome in zip(KINDS, outcomes):
        if isinstance(outcome, BaseException):
            log.error("ai_concepts.variant_crashed", kind=kind, error=repr(outcome))
            async with deps.lock:
                _set_variant(row, kind, status="failed", error=ERR_PLAN)
    if all(o == "image_failed" for o in outcomes):
        await _fallback(db, row, summary, furniture, shop, deps)
        return
    row.status = "done"
    await _commit(db, deps)
    log.info("ai_concepts.done", set_id=str(row.id), outcomes=[o if isinstance(o, str) else "crashed" for o in outcomes])


async def run_retry(db, row, room, kind: str, deps: Deps) -> None:
    """One failed card again: its picture and plan only, the others untouched. Free."""
    summary, furniture, shop = await deps.inputs(room, row.prompt, row.room_type, db)
    attempt = int((row.retries or {}).get(kind, 0))
    await _run_variant(db, row, room, kind, summary, furniture, shop, deps, attempt=attempt)
    if row.status in ("running", "failed"):
        row.status = "done"
    await _commit(db, deps)

