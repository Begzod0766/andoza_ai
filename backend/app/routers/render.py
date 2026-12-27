"""Photorealistic renders of a studio screenshot, via MyArchitectAI.

POST /render takes the captured canvas, checks the caller's daily allowance,
stores the source and enqueues ``render_room_image``. The result is polled at
the existing ``GET /jobs/{job_id}`` — ownership is the same ``media_jobs`` row
photo processing already uses.
"""
from __future__ import annotations

import json
import secrets
import uuid as uuid_module
from datetime import datetime
from typing import Annotated

import structlog
from fastapi import APIRouter, Depends, Form, HTTPException, Response, UploadFile, status
from pydantic import BaseModel
from sqlalchemy import select

from app.i18n import translate_detail
from app.api.v1.deps import CurrentUser, DbSession, registered_user
from app.models.user import User
from app.config import settings
from app.core.storage import delete_file, upload_file
from app.models.media_job import MediaJob
from app.models.draft_room import DraftRoom
from app.models.room import Room
from app.models.room_render import RenderSource, RoomRender
from app.services.llm import BudgetExceededError
from app.services.myarchitect import INTERIOR_LIGHTING
from app.services.render_allowance import COUNTER_HEADER, RenderPending, reserve_render
from app.services.room_daylight import lighting_for
from app.tasks.media import relight_render, render_room_image, upscale_render

logger = structlog.get_logger(__name__)

router = APIRouter(tags=["render"])

_ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp"}
# The API caps a request at 10 MB and base64 adds a third — 7 MB keeps the
# encoded body under it.
_MAX_FILE_SIZE_BYTES = 7 * 1024 * 1024
# Room for an auto-prompt ("a detailed, comma-separated description of every aspect")
# that the user edits and sends back.
_MAX_PROMPT_CHARS = 2000
_EXT = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}


async def _submit_render(
    db: DbSession, user_id: uuid_module.UUID, task, *args,
    source: tuple[bytes, str, str] | None = None, **kwargs,
) -> dict:
    try:
        slot = await reserve_render(str(user_id), settings.RENDER_DAILY_LIMIT)
    except RenderPending as exc:
        raise HTTPException(status_code=429, detail="Avvalgi render tugashini kuting.") from exc
    except BudgetExceededError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("render_allowance_unavailable")
        raise HTTPException(status_code=503, detail="Render xizmati vaqtincha mavjud emas") from exc

    submitted = False
    uploaded_key = None
    try:
        db.add(MediaJob(id=slot.job_id, user_id=user_id))
        await db.flush()
        if source is not None:
            data, key, content_type = source
            try:
                await upload_file(data, key, content_type=content_type)
                uploaded_key = key
            except Exception as exc:
                logger.exception("render_source_upload_failed", task_id=slot.job_id)
                raise HTTPException(status_code=502, detail="Failed to store the image") from exc

        try:
            task.apply_async(
                args=(str(user_id), *args), kwargs=kwargs, task_id=slot.job_id,
                headers={COUNTER_HEADER: slot.counter},
            )
        except Exception as exc:
            logger.exception("render_publish_failed", task_id=slot.job_id)
            raise HTTPException(status_code=503, detail="Render navbatga qo‘shilmadi") from exc
        submitted = True
        logger.info("render_enqueued", task_id=slot.job_id, user_id=str(user_id), operation=task.name)
        return {"job_id": slot.job_id}
    finally:
        if not submitted:
            try:
                # A worker may already own the source if the broker's reply was lost.
                if await slot.cancel() and uploaded_key is not None:
                    await delete_file(uploaded_key)
            except Exception:
                logger.exception("render_submission_cleanup_failed", task_id=slot.job_id)


@router.post(
    "/render",
    status_code=status.HTTP_202_ACCEPTED,
    summary="Render a studio screenshot as a photorealistic interior",
)
async def create_render(
    file: UploadFile,
    current_user: Annotated[User, Depends(registered_user("render"))],
    db: DbSession,
    prompt: Annotated[str | None, Form(max_length=_MAX_PROMPT_CHARS)] = None,
    room_id: Annotated[uuid_module.UUID | None, Form()] = None,
    room_snapshot: Annotated[str | None, Form()] = None,
) -> dict:
    if not settings.MYARCHITECT_API_KEY or settings.RENDER_DAILY_LIMIT <= 0:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Render xizmati mavjud emas")

    if file.content_type not in _ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=translate_detail("Unsupported file type {content_type}. Accepted: {allowed}", content_type=repr(file.content_type), allowed=', '.join(sorted(_ALLOWED_CONTENT_TYPES))),
        )
    data = await file.read()
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Empty file received")
    if len(data) > _MAX_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=translate_detail("File exceeds maximum allowed size of {mb} MB", mb=_MAX_FILE_SIZE_BYTES // (1024 * 1024)),
        )

    snapshot = None
    if room_snapshot is not None:
        if len(room_snapshot.encode()) > 512 * 1024:
            raise HTTPException(413, "Room snapshot too large")
        try:
            snapshot = json.loads(room_snapshot)
            if not isinstance(snapshot, dict):
                raise ValueError
            json.dumps(snapshot, allow_nan=False, ensure_ascii=False).encode()
        except (ValueError, RecursionError) as exc:
            raise HTTPException(422, "Invalid room snapshot") from exc

    source_key = f"render-sources/{current_user.id}/{uuid_module.uuid4()}.{_EXT[file.content_type]}"
    return await _submit_render(
        db, current_user.id, render_room_image, source_key, file.content_type,
        (prompt or "").strip() or None, str(room_id) if room_id else None, snapshot,
        source=(data, source_key, file.content_type),
    )


def _require_own_render(user, render_key: str) -> None:
    """Only the caller's own renders — the key is a storage path, so it must stay
    inside their folder and must not climb out of it. Anyone else's, or a made-up
    one, is the same 404."""
    if not render_key.startswith(f"renders/{user.id}/") or ".." in render_key:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Render not found")


async def _render_room_geometry(db, user_id, render_key: str) -> dict | None:
    """The geometry of the room a render was made of — a saved room or a wizard draft — or None
    when the render has no room (or its room is gone). Best-effort: a failed lookup only means
    the mood is sent as asked."""
    try:
        room_id = (await db.execute(
            select(RoomRender.room_id).where(RoomRender.key == render_key, RoomRender.user_id == user_id)
        )).scalar_one_or_none()
        if room_id is None:
            return None
        geometry = (await db.execute(select(Room.geometry).where(Room.id == room_id))).scalar_one_or_none()
        if geometry is not None:
            return geometry
        state = (await db.execute(
            select(DraftRoom.state).where(DraftRoom.id == room_id, DraftRoom.user_id == user_id)
        )).scalar_one_or_none()
        return state.get("geometry") if isinstance(state, dict) else None
    except Exception as exc:
        logger.warning("relight_room_lookup_failed", error=str(exc))
        return None


async def _preserve_scene(db: DbSession, user_id: uuid_module.UUID, key: str) -> bool:
    snapshot = await db.scalar(
        select(RenderSource.room_snapshot).join(RoomRender).where(
            RoomRender.user_id == user_id, RoomRender.key == key, RenderSource.user_id == user_id,
        )
    )
    return isinstance(snapshot, dict) and snapshot.get("preserveScene") is True


class RelightIn(BaseModel):
    render_key: str
    lighting: str


@router.post(
    "/render/relight",
    status_code=status.HTTP_202_ACCEPTED,
    summary="Relight a finished render with an interior lighting mood",
)
async def create_relight(body: RelightIn, current_user: Annotated[User, Depends(registered_user("render"))], db: DbSession) -> dict:
    if not settings.MYARCHITECT_API_KEY or settings.RENDER_DAILY_LIMIT <= 0:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Render xizmati mavjud emas")
    if body.lighting not in INTERIOR_LIGHTING:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Unknown lighting mood")
    _require_own_render(current_user, body.render_key)
    preserve = await _preserve_scene(db, current_user.id, body.render_key)

    # A room with no window or balcony door gets a lamp-lit mood for a sun mood: relit with
    # golden_light it came back with window-shaped sun patches on its walls (prod 2026-12-21).
    # The Studio no longer offers those moods there; older apps still send them.
    lighting = lighting_for(body.lighting, await _render_room_geometry(db, current_user.id, body.render_key))
    if lighting != body.lighting:
        logger.info("relight_no_daylight", asked=body.lighting, lighting=lighting)

    return await _submit_render(db, current_user.id, relight_render, body.render_key, lighting, preserve_scene=preserve)


class UpscaleIn(BaseModel):
    render_key: str


@router.post(
    "/render/upscale",
    status_code=status.HTTP_202_ACCEPTED,
    summary="Upscale a finished render to 4K",
)
async def create_upscale(body: UpscaleIn, current_user: Annotated[User, Depends(registered_user("render"))], db: DbSession) -> dict:
    if not settings.MYARCHITECT_API_KEY or settings.RENDER_DAILY_LIMIT <= 0:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Render xizmati mavjud emas")
    _require_own_render(current_user, body.render_key)
    preserve = await _preserve_scene(db, current_user.id, body.render_key)

    return await _submit_render(db, current_user.id, upscale_render, body.render_key, preserve_scene=preserve)


class RenderOut(BaseModel):
    has_source: bool = False
    id: uuid_module.UUID
    key: str
    url: str
    kind: str
    lighting: str | None
    prompt: str | None
    panorama: bool
    parent_key: str | None
    room_id: uuid_module.UUID | None
    created_at: datetime

    model_config = {"from_attributes": True}


@router.get("/renders", response_model=list[RenderOut], summary="The caller's saved renders, newest first")
async def list_renders(
    current_user: CurrentUser, db: DbSession, room_id: uuid_module.UUID | None = None, limit: int = 50,
) -> list[RoomRender]:
    query = select(RoomRender).where(RoomRender.user_id == current_user.id)
    if room_id is not None:
        query = query.where(RoomRender.room_id == room_id)
    rows = await db.execute(query.order_by(RoomRender.created_at.desc()).limit(max(1, min(limit, 100))))
    return list(rows.scalars())


class RenderWithRoomOut(RenderOut):
    # None for a render of a draft or a room since deleted (a render outlives its room).
    room_name: str | None = None


class RenderPageOut(BaseModel):
    items: list[RenderWithRoomOut]
    has_more: bool


@router.get("/renders/all", response_model=RenderPageOut, summary="Every room's saved renders, a page at a time")
async def list_all_renders(
    current_user: CurrentUser, db: DbSession, limit: int = 24, offset: int = 0,
) -> RenderPageOut:
    """The "Renderlarim" page: the caller's renders across rooms, newest first, each with its room's
    name. One row more than asked for is read to tell whether another page follows."""
    limit = max(1, min(limit, 60))
    query = (
        select(RoomRender, Room.name)
        .outerjoin(Room, Room.id == RoomRender.room_id)
        .where(RoomRender.user_id == current_user.id)
        .order_by(RoomRender.created_at.desc())
        .offset(max(0, offset))
        .limit(limit + 1)
    )
    rows = list((await db.execute(query)).all())
    items = [
        RenderWithRoomOut(**RenderOut.model_validate(render).model_dump(), room_name=name)
        for render, name in rows[:limit]
    ]
    return RenderPageOut(items=items, has_more=len(rows) > limit)


def _owned_source(render_id: uuid_module.UUID, user_id: uuid_module.UUID):
    return select(RenderSource).join(RoomRender).where(
        RoomRender.id == render_id, RoomRender.user_id == user_id, RenderSource.user_id == user_id,
    )


@router.get("/renders/{render_id}/source", response_class=Response)
async def render_source(render_id: uuid_module.UUID, current_user: Annotated[User, Depends(registered_user("render"))], db: DbSession) -> Response:
    source = await db.scalar(_owned_source(render_id, current_user.id))
    if source is None:
        raise HTTPException(404, "Render source not found")
    return Response(source.image, media_type=source.content_type, headers={
        "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    })


@router.get("/renders/{render_id}/snapshot")
async def render_snapshot(render_id: uuid_module.UUID, current_user: Annotated[User, Depends(registered_user("render"))], db: DbSession, response: Response) -> dict:
    snapshot = await db.scalar(_owned_source(render_id, current_user.id).with_only_columns(RenderSource.room_snapshot))
    if snapshot is None:
        raise HTTPException(404, "Render snapshot not found")
    response.headers["Cache-Control"] = "private, no-store"
    return snapshot


@router.delete("/renders/{render_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a saved render")
async def delete_render(render_id: uuid_module.UUID, current_user: CurrentUser, db: DbSession) -> None:
    row = (await db.execute(select(RoomRender).where(RoomRender.id == render_id).with_for_update())).scalar_one_or_none()
    if row is None or row.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Render not found")
    await db.delete(row)
    if row.source_id is not None:
        # Serialize concurrent deletion of variants sharing one source.
        source_id = await db.scalar(select(RenderSource.id).where(
            RenderSource.id == row.source_id, RenderSource.user_id == current_user.id,
        ).with_for_update(key_share=True))
        if source_id:
            await db.flush()
            if not await db.scalar(select(RoomRender.id).where(RoomRender.source_id == source_id).limit(1)):
                await db.execute(RenderSource.__table__.delete().where(RenderSource.id == source_id))
    try:
        await delete_file(row.key)
    except Exception:  # the row is what the user sees; a leftover file is harmless
        logger.warning("render_file_delete_failed", key=row.key)


class RenderShareIn(BaseModel):
    key: str
    include_total: bool = False


class PublicRender(BaseModel):
    url: str
    panorama: bool
    total_uzs: int | None


async def _owned_render(key: str, user_id: uuid_module.UUID, db: DbSession) -> RoomRender:
    row = (await db.execute(select(RoomRender).where(
        RoomRender.key == key, RoomRender.user_id == user_id,
    ).with_for_update())).scalar_one_or_none()
    if row is None:
        raise HTTPException(404, "Render not found")
    return row


@router.post("/render/share")
async def share_render(
    body: RenderShareIn, current_user: Annotated[User, Depends(registered_user("render"))], db: DbSession,
) -> dict:
    from app.models.estimate import Estimate
    from app.services.room_access import get_owned_room

    row = await _owned_render(body.key, current_user.id, db)
    total = None
    if body.include_total:
        # room_id on an uploaded render is only a hint. Verify room ownership
        # independently before reading any financial data.
        if not row.room_id:
            raise HTTPException(404, "Estimate not found")
        await get_owned_room(row.room_id, current_user.id, db)
        total = (await db.execute(select(Estimate.total_uzs).where(
            Estimate.room_id == row.room_id, Estimate.status != "draft",
        ).order_by(Estimate.created_at.desc()).limit(1))).scalar_one_or_none()
        if total is None:
            raise HTTPException(404, "Estimate not found")
    # Rotate on every publication. Old recipients never gain access to a new total.
    row.share_token = secrets.token_urlsafe(32)
    row.shared_total = total
    await db.flush()
    return {"token": row.share_token, "total_uzs": total}


@router.post("/render/unshare", status_code=204)
async def unshare_render(
    body: RenderShareIn, current_user: Annotated[User, Depends(registered_user("render"))], db: DbSession,
) -> None:
    row = await _owned_render(body.key, current_user.id, db)
    row.share_token = None
    row.shared_total = None
    await db.flush()


@router.get("/public/renders/{token}", response_model=PublicRender)
async def public_render(token: str, db: DbSession, response: Response) -> PublicRender:
    response.headers["Cache-Control"] = "private, no-store"
    if len(token) != 43:
        raise HTTPException(404, "Render not found")
    row = (await db.execute(select(RoomRender).where(RoomRender.share_token == token))).scalar_one_or_none()
    if row is None:
        raise HTTPException(404, "Render not found")
    return PublicRender(url=row.url, panorama=row.panorama, total_uzs=row.shared_total)
