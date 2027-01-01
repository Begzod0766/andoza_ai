from __future__ import annotations

import hashlib
import math
import uuid as uuid_module

import structlog
from fastapi import APIRouter, Form, HTTPException, Request, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select

from app.i18n import translate_detail
from app.api.v1.deps import CurrentUser, DbSession
from app.core.storage import absolute_media_url, delete_file, upload_file
from app.core.glb_extent import glb_extent_units
from app.core.model_files import model_keys, served_key
from app.services.made_furniture import empty_made_row
from app.services.model_optimize_queue import enqueue_optimize_after_commit
from app.models.user_model import UserModel
from app.schemas.user_model import UserModelOut, UserModelUpdate

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/user-models", tags=["user-models"])

# Everything the studio's import pipeline produces is a GLB, but browsers are
# inconsistent about the MIME they attach to one — accept the octet-stream
# fallback and verify the magic bytes instead of trusting the label.
_ALLOWED_CONTENT_TYPES = {"model/gltf-binary", "application/octet-stream"}
_GLB_MAGIC = b"glTF"
_MAX_MODEL_BYTES = 100 * 1024 * 1024  # 100 MB — real furniture scans land in the 60-70 MB range
_MAX_THUMB_BYTES = 2 * 1024 * 1024
# The scale turns the GLB's units into metres. The studio's extractSceneInfo
# never picks one above 1 (mm 0.001, cm 0.01, ft 0.3048, m 1, or less to cap an
# import at 4 m); 10 leaves a user's own choice room and stops nonsense.
_MAX_SCALE = 10.0
# What that scale makes of the model, largest dimension in metres. An import is
# capped at 4 m; the extent is measured by box corners, so a turned node reads
# up to √3 larger — 10 m still keeps out the 900 m wardrobe of phone QA #440.
_MIN_MODEL_M = 0.01
_MAX_MODEL_M = 10.0


def _out(m: UserModel, request: Request) -> UserModelOut:
    return UserModelOut(
        id=m.id,
        name=m.name,
        category=m.category,
        placement=m.placement,
        price_uzs=m.price_uzs,
        scale=m.scale,
        size_w_m=m.size_w_m,
        size_d_m=m.size_d_m,
        size_h_m=m.size_h_m,
        has_textures=m.has_textures,
        url=absolute_media_url(request, served_key(m.storage_key, m.opt_key)) or "",
        thumbnail_url=absolute_media_url(request, m.thumb_key) if m.thumb_key else None,
        content_type=m.content_type,
        size_bytes=m.size_bytes,
        created_at=m.created_at,
        mebel_project_id=m.mebel_project_id,
        mebel_part=m.mebel_part,
        version=m.version or 1,  # this and the flags are unset on a row not yet flushed
        is_empty=bool(m.is_empty),
        price_incomplete=bool(m.price_incomplete),
        has_base=bool(m.has_base),
    )


async def refuse_impossible_size(glb: bytes, scale: float) -> None:
    """422 when *scale* makes the model's longest side less than 1 cm or more than 10 m.

    A scale in range can still be wrong for this file: a GLB authored in mm
    saved with 0.33 stood ~900 m tall (phone QA #440). A file whose size the
    JSON does not tell is held to the scale's range alone.
    """
    extent = await run_in_threadpool(glb_extent_units, glb)
    if extent is not None and extent > 0:
        size_m = extent * scale
        if not _MIN_MODEL_M <= size_m <= _MAX_MODEL_M:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=translate_detail(
                    "Bu masshtabda model {size} m bo'lib chiqadi — {lo}–{hi} m oralig'ida bo'lishi kerak",
                    size=f"{size_m:.3g}", lo=f"{_MIN_MODEL_M:g}", hi=f"{_MAX_MODEL_M:g}",
                ),
            )


async def read_thumbnail(thumbnail: UploadFile | None) -> bytes | None:
    """The preview's bytes, or None for a missing or unusable one: the preview is a
    convenience; a broken one must not sink the model."""
    if thumbnail is None:
        return None
    data = await thumbnail.read()
    if not data or len(data) > _MAX_THUMB_BYTES or not (thumbnail.content_type or "").startswith("image/"):
        return None
    return data


@router.get(
    "",
    response_model=list[UserModelOut],
    summary="List the current user's imported 3D models",
)
async def list_user_models(
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
) -> list[UserModelOut]:
    result = await db.execute(
        select(UserModel)
        .where(UserModel.user_id == current_user.id)
        .order_by(UserModel.created_at.desc())
    )
    return [_out(m, request) for m in result.scalars().all()]


@router.post(
    "",
    response_model=UserModelOut,
    status_code=status.HTTP_201_CREATED,
    summary="Save an imported 3D model so it survives the browser",
)
async def upload_user_model(
    request: Request,
    file: UploadFile,
    current_user: CurrentUser,
    db: DbSession,
    name: str = Form(...),
    scale: float = Form(1.0),
    size_w_m: float = Form(1.0),
    size_d_m: float = Form(1.0),
    size_h_m: float = Form(1.0),
    has_textures: bool = Form(False),
    category: str | None = Form(default=None),
    placement: str | None = Form(default=None),
    price_uzs: int | None = Form(default=None),
    thumbnail: UploadFile | None = None,
) -> UserModelOut:
    """Store the converted GLB (plus its rendered preview) under the account.

    The browser keeps its IndexedDB copy for instant loads; this copy is what
    brings the model back after cleared site data or on another device.
    """
    if file.content_type not in _ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Faqat GLB model yuklash mumkin",
        )
    if price_uzs is not None and price_uzs < 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="price_uzs manfiy bo'lishi mumkin emas",
        )
    if not (math.isfinite(scale) and 0 < scale <= _MAX_SCALE):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=translate_detail("Model masshtabi 0 dan katta va {max} dan oshmasligi kerak", max=f"{_MAX_SCALE:g}"),
        )

    file_bytes = await file.read()
    if len(file_bytes) < 12 or file_bytes[:4] != _GLB_MAGIC:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Fayl GLB formatida emas",
        )
    if len(file_bytes) > _MAX_MODEL_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=translate_detail("Model hajmi {mb} MB dan oshmasligi kerak", mb=_MAX_MODEL_BYTES // (1024 * 1024)),
        )
    await refuse_impossible_size(file_bytes, scale)
    thumb_bytes = await read_thumbnail(thumbnail)

    # Same file re-imported → same entry (per user), refreshed metadata. The
    # hash is per-user on purpose: another user's identical chair is not ours. Nor is a
    # piece made in /mebel: it is its project's, whatever file it happens to equal.
    digest = hashlib.sha256(file_bytes).hexdigest()
    existing = await db.execute(
        select(UserModel).where(
            UserModel.user_id == current_user.id, UserModel.sha256 == digest, UserModel.mebel_part.is_(None),
        )
    )
    found = existing.scalar_one_or_none()
    if found is not None:
        found.name = name[:120]
        found.scale = scale
        found.size_w_m = size_w_m
        found.size_d_m = size_d_m
        found.size_h_m = size_h_m
        found.has_textures = has_textures
        if category is not None:
            found.category = category
        if placement is not None:
            found.placement = placement
        if price_uzs is not None:
            found.price_uzs = price_uzs
        await db.flush()
        return _out(found, request)

    key = f"models/{current_user.id}/{uuid_module.uuid4()}.glb"
    try:
        stored_url = await upload_file(file_bytes, key, content_type="model/gltf-binary")
    except Exception as exc:
        logger.error("user_model_upload_failed", key=key, error=str(exc))
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Modelni saqlab bo'lmadi",
        ) from exc

    thumb_key: str | None = None
    if thumb_bytes is not None:
        candidate = f"models/{current_user.id}/{uuid_module.uuid4()}.jpg"
        try:
            thumb_url = await upload_file(
                thumb_bytes, candidate, content_type=thumbnail.content_type or "image/jpeg"
            )
            thumb_key = thumb_url if thumb_url.startswith("http") else candidate
        except Exception as exc:
            logger.warning("user_model_thumb_upload_failed", key=candidate, error=str(exc))

    model = UserModel(
        user_id=current_user.id,
        name=name[:120],
        category=category,
        placement=placement,
        price_uzs=price_uzs,
        scale=scale,
        size_w_m=size_w_m,
        size_d_m=size_d_m,
        size_h_m=size_h_m,
        has_textures=has_textures,
        # S3 hands back an absolute URL; local storage a key under MEDIA_ROOT
        storage_key=stored_url if stored_url.startswith("http") else key,
        thumb_key=thumb_key,
        content_type="model/gltf-binary",
        size_bytes=len(file_bytes),
        sha256=digest,
    )
    db.add(model)
    await db.flush()
    await db.refresh(model, attribute_names=["created_at"])
    enqueue_optimize_after_commit(db, "user_model", str(model.id))

    logger.info("user_model_uploaded", id=str(model.id), user_id=str(current_user.id))
    return _out(model, request)


@router.patch(
    "/{model_id}",
    response_model=UserModelOut,
    summary="Update an imported model's metadata (name, category, placement, price)",
)
async def update_user_model(
    model_id: uuid_module.UUID,
    payload: UserModelUpdate,
    request: Request,
    current_user: CurrentUser,
    db: DbSession,
) -> UserModelOut:
    result = await db.execute(
        select(UserModel).where(
            UserModel.id == model_id, UserModel.user_id == current_user.id
        )
    )
    model = result.scalar_one_or_none()
    if model is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model topilmadi")

    if model.mebel_part is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Yasalgan mebel faqat mebel sahifasida o'zgaradi")

    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(model, field, value)
    await db.flush()
    return _out(model, request)


@router.delete(
    "/{model_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    # 204 carries no body, so the default JSON response class must be replaced
    response_class=Response,
    summary="Delete one of your imported models",
)
async def delete_user_model(
    model_id: uuid_module.UUID,
    current_user: CurrentUser,
    db: DbSession,
):
    # No `-> None` return annotation on purpose — same FastAPI 204 rule as the
    # wallpapers router.
    # Locked and read as it is now: a made piece being refreshed at this moment has new files.
    result = await db.execute(
        select(UserModel)
        .where(UserModel.id == model_id, UserModel.user_id == current_user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    model = result.scalar_one_or_none()
    if model is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model topilmadi")
    if model.mebel_part is not None:
        # Rooms keep its id, and its project can send it again.
        empty_made_row(db, model)
        await db.flush()
        return

    keys = model_keys(model.storage_key, model.opt_key) + ([model.thumb_key] if model.thumb_key else [])
    await db.delete(model)
    await db.flush()
    for key in keys:
        try:
            await delete_file(key)
        except Exception as exc:  # the row is gone; a stray file is not worth a 500
            logger.warning("user_model_file_delete_failed", key=key, error=str(exc))
