"""The AI design's three variants with the pictures the AI drew (spec 2026-12-18 «AI o'zi chizgan ilhom»).

POST /rooms/{room_id}/ai-concepts                     start a set (charges the ai_concept pool once)
GET  /ai-concepts/{set_id}                            the set as it fills (the studio polls this)
GET  /rooms/{room_id}/ai-concepts/latest              the room's newest set, to show it again for free
POST /ai-concepts/{set_id}/variants/{kind}/retry      one failed card again (free, twice at most)

The work runs in the Celery worker (app.tasks.ai_concepts). Refusals the studio acts on carry a
code in their detail (``{"code", "message"}``): ``ai_concepts_off`` (the panel quietly gives the single design) and
``ai_concepts_limit`` (the same, with a short line saying today's are used up).
"""
from __future__ import annotations

import datetime
import uuid
from typing import Annotated, Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.v1.deps import DbSession, registered_user
from app.config import settings
from app.core.storage import absolute_media_url
from app.i18n import localized
from app.models.ai_concept import AiConceptSet
from app.models.user import User
from app.routers.ai import _get_owned_room, _require_ai
from app.services.ai_concepts import KINDS
from app.services.image_gen import image_key_set
from app.services.llm import BudgetExceededError, check_and_increment_budget_for

log = structlog.get_logger(__name__)
router = APIRouter(tags=["ai"])

POOL = "ai_concept"
STALE_AFTER = datetime.timedelta(minutes=5)
MAX_RETRIES = 2
_UNFINISHED = ("pending", "drawing", "planning")


class ConceptStart(BaseModel):
    prompt: str = Field(min_length=3, max_length=500)
    room_type: str | None = Field(default=None, max_length=20)
    # «Boshqa variant»: the set the user saw; the new concepts are told to differ from it.
    previous_set_id: uuid.UUID | None = None
    # Asked from a ready-made style card: the preset's id and the card's description, so the concepts
    # get the style's palette and words, not only its name (prod test 2026-12-19).
    style_id: str | None = Field(default=None, max_length=40)
    style_note: str | None = Field(default=None, max_length=400)


def _style_of(body: ConceptStart) -> dict | None:
    """The style card the set is asked from, when it names a known preset."""
    from app.services.design_presets import load_presets

    if not body.style_id or body.style_id not in load_presets():
        return None
    return {"id": body.style_id, "note": (body.style_note or "").strip()[:400]}


def _now() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def enabled() -> bool:
    return settings.AI_CONCEPT_DAILY_LIMIT > 0 and image_key_set()


def set_out(row: AiConceptSet, request: Request | None) -> dict[str, Any]:
    """The set as the studio gets it: never the concept's server-only part (the image prompt)."""
    def url(key: str | None) -> str | None:
        return absolute_media_url(request, key) if (key and request is not None) else None

    return {
        "id": str(row.id),
        "status": row.status,
        "prompt": row.prompt,
        "variants": [
            {
                "kind": v.get("kind"), "status": v.get("status"), "name": v.get("name") or "",
                "idea": v.get("idea") or "", "palette": v.get("palette") or [], "image_url": url(v.get("image_key")),
                "plan": v.get("plan"), "price_uzs": v.get("price_uzs"), "error": v.get("error"),
            }
            for v in row.variants or []
        ],
        "fallback_plan": row.fallback_plan,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def settle_stale(row: AiConceptSet, now: datetime.datetime | None = None) -> bool:
    """A set left running for STALE_AFTER (its worker died, a deploy) becomes failed cards the user
    can retry. True when the row was changed."""
    now = now or _now()
    if row.status != "running" or row.created_at is None or now - row.created_at < STALE_AFTER:
        return False
    if row.updated_at is not None and now - row.updated_at < STALE_AFTER:
        return False
    row.variants = [({**v, "status": "failed", "error": "Vaqt tugadi"} if v.get("status") in _UNFINISHED else v)
                    for v in row.variants or []]
    row.status = "done" if row.variants else "failed"
    return True


async def _own_set(set_id: uuid.UUID, user: User, db: DbSession) -> AiConceptSet:
    row = await db.get(AiConceptSet, set_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dizayn topilmadi")
    return row


def _enqueue_set(set_id: str) -> None:
    from app.tasks.ai_concepts import run_concept_set

    run_concept_set.delay(set_id)


def _enqueue_retry(set_id: str, kind: str) -> None:
    from app.tasks.ai_concepts import retry_concept_variant

    retry_concept_variant.delay(set_id, kind)


@router.post(
    "/rooms/{room_id}/ai-concepts",
    status_code=status.HTTP_202_ACCEPTED,
    summary="AI chizgan ilhom bilan 3 ta dizayn varianti (xavfsiz, jasur, kutilmagan)",
)
async def start_concepts(
    room_id: uuid.UUID,
    body: ConceptStart,
    request: Request,
    current_user: Annotated[User, Depends(registered_user("ai_design"))],
    db: DbSession,
) -> dict:
    """Checked in this order so that nothing refused costs a try: AI on, the caller's room, the
    feature on, then the daily pool (admins have none)."""
    _require_ai()
    room = await _get_owned_room(room_id, current_user.id, db)
    if not enabled():
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail={
            "code": "ai_concepts_off", "message": localized(request, "3 variantli dizayn hozircha yoqilmagan"),
        })
    avoid: list[dict] = []
    if body.previous_set_id is not None:
        previous = await db.get(AiConceptSet, body.previous_set_id)
        if previous is not None and previous.user_id == current_user.id:
            seen = [{"name": v.get("name"), "palette": v.get("palette")} for v in previous.variants or []]
            avoid = (seen + list(previous.avoid or []))[:6]
    if not current_user.is_admin:
        try:
            await check_and_increment_budget_for(str(current_user.id), POOL, settings.AI_CONCEPT_DAILY_LIMIT)
        except BudgetExceededError:
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail={
                "code": "ai_concepts_limit", "message": localized(request, "Bugungi 3 variantli dizaynlar tugadi"),
            })
    row = AiConceptSet(
        id=uuid.uuid4(), user_id=current_user.id, room_id=room.id, prompt=body.prompt.strip(),
        room_type=body.room_type, avoid=avoid, style=_style_of(body),
    )
    db.add(row)
    await db.commit()
    _enqueue_set(str(row.id))
    log.info("ai_concepts.started", set_id=str(row.id), room_id=str(room.id), again=body.previous_set_id is not None)
    return set_out(row, request)


@router.get("/ai-concepts/{set_id}", summary="3 variantli dizayn holati")
async def get_concepts(
    set_id: uuid.UUID,
    request: Request,
    current_user: Annotated[User, Depends(registered_user("ai_design"))],
    db: DbSession,
) -> dict:
    row = await _own_set(set_id, current_user, db)
    if settle_stale(row):
        await db.commit()
    return set_out(row, request)


@router.get("/rooms/{room_id}/ai-concepts/latest", summary="Xonaning oxirgi 3 variantli dizayni", response_model=None)
async def latest_concepts(
    room_id: uuid.UUID,
    request: Request,
    current_user: Annotated[User, Depends(registered_user("ai_design"))],
    db: DbSession,
) -> dict | Response:
    await _get_owned_room(room_id, current_user.id, db)
    since = _now() - datetime.timedelta(days=settings.AI_INSPIRATION_RETENTION_DAYS)
    row = (await db.execute(
        select(AiConceptSet)
        .where(AiConceptSet.room_id == room_id, AiConceptSet.user_id == current_user.id, AiConceptSet.created_at >= since)
        .order_by(AiConceptSet.created_at.desc())
        .limit(1)
    )).scalar_one_or_none()
    if row is None:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    if settle_stale(row):
        await db.commit()
    return set_out(row, request)


@router.post(
    "/ai-concepts/{set_id}/variants/{kind}/retry",
    status_code=status.HTTP_202_ACCEPTED,
    summary="Yiqilgan bitta variantni qayta urinish (bepul)",
)
async def retry_concept(
    set_id: uuid.UUID,
    kind: str,
    request: Request,
    current_user: Annotated[User, Depends(registered_user("ai_design"))],
    db: DbSession,
) -> dict:
    _require_ai()
    if kind not in KINDS:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dizayn topilmadi")
    row = await _own_set(set_id, current_user, db)
    settle_stale(row)
    variant = next((v for v in row.variants or [] if v.get("kind") == kind), None)
    if variant is None or variant.get("status") != "failed":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Bu variant qayta urinishga muhtoj emas")
    used = int((row.retries or {}).get(kind, 0))
    if used >= MAX_RETRIES:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Qayta urinishlar tugadi")
    row.retries = {**(row.retries or {}), kind: used + 1}
    row.variants = [({**v, "status": "pending", "error": None} if v.get("kind") == kind else v) for v in row.variants]
    row.status = "running"
    await db.commit()
    _enqueue_retry(str(row.id), kind)
    return set_out(row, request)

