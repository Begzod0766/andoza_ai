"""A furniture project's model in the 3D Studio: the /mebel page draws it, the server keeps it as
one or two private ``user_models`` rows (the floor cabinets, the wall cabinets).

Adding and refreshing are one operation. A row is replaced in place, under the id rooms hold.
"""
from __future__ import annotations

import hashlib
import uuid
from datetime import datetime
from typing import Annotated

import structlog
from fastapi import APIRouter, Form, HTTPException, UploadFile, status
from pydantic import ValidationError
from sqlalchemy import select

from app.api.v1.deps import CurrentUser, DbSession
from app.core.cache import get_redis
from app.core.model_files import is_glb_with_meshes
from app.core.storage import upload_file
from app.i18n import translate_detail
from app.models.user import User
from app.models.user_model import UserModel
from app.routers.admin_catalog import _delete_files
from app.routers.auth import _enforce_rate_limit
from app.routers.mebel import _own_project, _refuse_older_copy
from app.routers.user_models import read_thumbnail, refuse_impossible_size
from app.schemas.mebel_studio import PIECES, StudioModelOut, StudioPieceIn, StudioPieceOut
from app.services.made_furniture import drop_files_after_commit, empty_made_row

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/mebel/projects/{project_id}/studio-model", tags=["mebel"])

_MAX_GLB_BYTES = 5 * 1024 * 1024  # the page's own models are 3–22 KB
_SENDS_A_MINUTE = 30
_PLACEMENT = {"floor": "pol", "wall": "devor"}


def _read_pieces(text: str) -> dict[str, StudioPieceIn]:
    """The ``pieces`` field by half; 422 when it is not a list of them or names a half twice."""
    try:
        pieces = PIECES.validate_json(text)
    except ValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="pieces noto'g'ri") from exc
    if not pieces:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Studioga qo'yadigan shkaf yo'q")
    by_part = {piece.part: piece for piece in pieces}
    if len(by_part) != len(pieces):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="pieces noto'g'ri")
    return by_part


async def _read_glb(part: str, file: UploadFile | None) -> bytes:
    if file is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail=translate_detail("{field} fayli yuborilmadi", field=f"{part}_glb"))
    glb = await file.read(_MAX_GLB_BYTES + 1)
    if len(glb) > _MAX_GLB_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                            detail=translate_detail("Model hajmi {mb} MB dan oshmasligi kerak", mb=_MAX_GLB_BYTES // (1024 * 1024)))
    if not is_glb_with_meshes(glb):
        raise HTTPException(status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail="Fayl haqiqiy .glb emas")
    await refuse_impossible_size(glb, scale=1.0)
    return glb


async def _store(data: bytes, key: str, content_type: str, stored: list[str]) -> str:
    """Store one file and answer what its row keeps (S3 hands back an absolute URL). Its key goes to
    *stored* first: a write that failed half way is cleaned up too."""
    stored.append(key)
    try:
        url = await upload_file(data, key, content_type=content_type)
    except Exception as exc:
        log.error("mebel_studio_upload_failed", key=key, error=str(exc))
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Modelni saqlab bo'lmadi") from exc
    return url if url.startswith("http") else key


async def _project_rows(db, project_id: uuid.UUID, *, for_update: bool = False) -> list[UserModel]:
    query = select(UserModel).where(UserModel.mebel_project_id == project_id)
    if for_update:
        # The studio's own "delete" empties a row without the project's lock.
        query = query.with_for_update().execution_options(populate_existing=True)
    return list((await db.execute(query)).scalars().all())


def _answer(rows: list[UserModel]) -> StudioModelOut:
    return StudioModelOut(pieces=[
        StudioPieceOut(model_id=row.id, part=row.mebel_part, state_key=row.mebel_state_key, version=row.version,
                       is_empty=row.is_empty)
        for row in sorted(rows, key=lambda row: row.mebel_part)
    ])


@router.get("", response_model=StudioModelOut, summary="What of the project is in the 3D Studio, and as of which state")
async def get_studio_model(project_id: uuid.UUID, current_user: CurrentUser, db: DbSession) -> StudioModelOut:
    project = await _own_project(db, current_user, project_id)
    return _answer(await _project_rows(db, project.id))


@router.put("", response_model=StudioModelOut, summary="Put the project in the 3D Studio, or refresh it there")
async def put_studio_model(
    project_id: uuid.UUID,
    current_user: CurrentUser,
    db: DbSession,
    expected_updated_at: Annotated[datetime, Form()],
    state_key: Annotated[str, Form(min_length=1, max_length=64)],
    pieces: Annotated[str, Form()],
    floor_glb: UploadFile | None = None,
    floor_thumb: UploadFile | None = None,
    wall_glb: UploadFile | None = None,
    wall_thumb: UploadFile | None = None,
) -> StudioModelOut:
    """Both halves together or nothing. A half named in ``pieces`` is created or replaced in its own
    row; one that has a row but is not named is emptied. ``expected_updated_at`` is the saved project
    the page drew the model from: 409 when it has been saved since."""
    await _enforce_rate_limit(
        get_redis(), f"mebel_studio:{current_user.id}", _SENDS_A_MINUTE, 60,
        "Juda ko'p so'rov yuborildi. Birozdan so'ng qayta urinib ko'ring.",
    )
    named = _read_pieces(pieces)
    sent = {"floor": (floor_glb, floor_thumb), "wall": (wall_glb, wall_thumb)}
    files = {part: (await _read_glb(part, sent[part][0]), await read_thumbnail(sent[part][1])) for part in named}

    # Guest merge and account deletion take the owner before projects. Pin the
    # same FK target first so a later INSERT cannot wait on a user whose
    # deletion is waiting on us. Independent projects can still send together.
    owner = await db.scalar(select(User.id).where(User.id == current_user.id)
                            .with_for_update(read=True, key_share=True))
    if owner is None:
        raise HTTPException(status_code=404, detail="Loyiha topilmadi")
    # Locked to the end: a second press waits here, and then replaces the rows this one made.
    project = await _own_project(db, current_user, project_id, for_update=True)
    _refuse_older_copy(project, expected_updated_at)

    stored: list[str] = []
    try:
        new_files = {}
        for part, (glb, thumb) in files.items():
            base = f"models/{current_user.id}"
            new_files[part] = (
                await _store(glb, f"{base}/{uuid.uuid4()}.glb", "model/gltf-binary", stored),
                await _store(thumb, f"{base}/{uuid.uuid4()}.jpg", sent[part][1].content_type, stored) if thumb else None,
            )

        rows = {row.mebel_part: row for row in await _project_rows(db, project.id, for_update=True)}
        for part, piece in named.items():
            row = rows.get(part)
            if row is None:
                row = rows[part] = UserModel(
                    id=uuid.uuid4(), user_id=project.user_id, mebel_project_id=project.id, mebel_part=part, version=1)
                db.add(row)
            else:
                drop_files_after_commit(db, row)
                row.version += 1
            row.storage_key, row.thumb_key = new_files[part]
            row.opt_key = None
            row.content_type = "model/gltf-binary"
            row.size_bytes = len(files[part][0])
            row.sha256 = hashlib.sha256(files[part][0]).hexdigest()
            row.category = "shkaf"
            row.placement = _PLACEMENT[part]
            row.scale = 1.0
            row.has_textures = False
            row.mebel_state_key = state_key
            row.is_empty = False
            for field in ("name", "price_uzs", "price_incomplete", "size_w_m", "size_d_m", "size_h_m", "has_base"):
                setattr(row, field, getattr(piece, field))
        for part, row in rows.items():
            if part not in named:
                empty_made_row(db, row)
        await db.flush()
    except Exception:
        # At once, not after the commit: a refused request has none.
        await _delete_files(stored, "mebel_studio_stray_file")
        raise

    log.info("mebel_studio_model_sent", project_id=str(project.id), parts=sorted(named))
    return _answer(list(rows.values()))
