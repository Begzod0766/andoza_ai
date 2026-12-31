"""The /mebel mini-app's storage: a workshop's cabinet projects and its price
book. The calculation itself runs in the browser (the engine is pure
TypeScript); the server only keeps what the user typed, scoped to them."""
from __future__ import annotations

from typing import Annotated

import secrets
import uuid as uuid_module
from datetime import datetime, timezone

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import Text, case, cast, func, select, update
from sqlalchemy.orm.attributes import flag_modified, set_committed_value
from sqlalchemy.dialects.postgresql import JSONB, insert as pg_insert

from app.api.v1.deps import CurrentUser, DbSession, registered_user
from app.models.user import User
from app.models.furniture_project import FurnitureProject
from app.models.price_book import PriceBook
from app.models.mebel_offcut import MebelOffcut
from app.config import settings
from app.core.cache import get_redis
from app.routers.auth import _enforce_rate_limit, _get_client_ip
from app.routers.room_share import _PUBLIC_ROOM_IP_LIMIT, _PUBLIC_ROOM_IP_WINDOW
from app.schemas.mebel import (
    BAND_PRICES, CUT_LAYOUT, CUT_RULES, MAX_OFFCUTS, CutIn, OffcutIn, OffcutOut, PriceBookIn, ProjectIn, ProjectOut,
    ProjectSummary, PublicMebelProjectOut, SuggestIn, WorkshopLinkOut, split_cut,
)

log = structlog.get_logger(__name__)
router = APIRouter(prefix="/mebel", tags=["mebel"])
# No auth: a part label's QR opens the project read-only by its workshop token
public_router = APIRouter(prefix="/public/mebel", tags=["mebel"])


def _stored(data) -> dict:
    """The project JSON as saved. A cabinet on "auto" doors keeps no `doors` key: the
    frontend reads a stored null as a door count, not as auto. Nor is a hinge side or a sheet
    size that was not sent stored as null: the editor cannot open on one. The rules and the
    layout a job was cut by are not the page's to send."""
    out, _ = split_cut(data.model_dump(mode="json"))
    if out["defaults"].get("sheet") is None:
        out["defaults"].pop("sheet", None)
    for cab in out.get("cabinets", []):
        for key in ("doors", "drawers", "hinge"):
            if cab.get(key) is None:
                cab.pop(key, None)
    return out


def _utc(stamp: datetime) -> datetime:
    return stamp if stamp.tzinfo is not None else stamp.replace(tzinfo=timezone.utc)


async def _own_project(db, user, project_id: uuid_module.UUID, *, for_update: bool = False) -> FurnitureProject:
    query = select(FurnitureProject).where(FurnitureProject.id == project_id)
    if for_update:
        # A save that waited for another one must compare its stamp with the row as that one left it.
        query = query.with_for_update().execution_options(populate_existing=True)
    row = (await db.execute(query)).scalar_one_or_none()
    # Someone else's project is "not found", so ids cannot be probed.
    if row is None or row.user_id != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loyiha topilmadi")
    return row


@router.get("/projects", response_model=list[ProjectSummary], summary="The caller's furniture projects, newest first")
async def list_projects(current_user: CurrentUser, db: DbSession) -> list:
    # `data` is only counted here: a cut job's layout, larger than all the rest of it, stays in the database
    p = FurnitureProject
    counted = p.data.op("-", return_type=JSONB)(cast(CUT_LAYOUT, Text)).label("data")
    rows = await db.execute(
        select(p.id, p.name, p.updated_at, p.cut_at, counted).where(p.user_id == current_user.id).order_by(p.updated_at.desc())
    )
    return list(rows.all())


@router.post("/projects", response_model=ProjectOut, status_code=status.HTTP_201_CREATED, summary="Create a project")
async def create_project(body: ProjectIn, current_user: CurrentUser, db: DbSession) -> FurnitureProject:
    now = datetime.now(timezone.utc)
    row = FurnitureProject(
        id=uuid_module.uuid4(), user_id=current_user.id, name=body.name,
        data=_stored(body.data), schema_version=body.data.schemaVersion,
        created_at=now, updated_at=now,
    )
    db.add(row)
    await db.flush()
    await db.refresh(row)
    return row


@router.get("/projects/{project_id}", response_model=ProjectOut, summary="One project")
async def get_project(project_id: uuid_module.UUID, current_user: CurrentUser, db: DbSession) -> FurnitureProject:
    return await _own_project(db, current_user, project_id)


def _refuse_older_copy(row: FurnitureProject, expected: datetime | None) -> None:
    """409 when the project was saved on another device or in another tab since the page read it (as
    PATCH /rooms/{id}). A page that names no version is not checked."""
    if expected is not None and _utc(expected) != _utc(row.updated_at):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Loyiha boshqa joyda o'zgartirilgan. Saqlashdan oldin qayta yuklang.",
        )


@router.put("/projects/{project_id}", response_model=ProjectOut, summary="Replace a project's name and data")
async def update_project(
    project_id: uuid_module.UUID, body: ProjectIn, current_user: CurrentUser, db: DbSession,
) -> FurnitureProject:
    # Locked whether or not a version is named: a "Kesildi" landing in between would lose what it kept.
    row = await _own_project(db, current_user, project_id, for_update=True)
    _refuse_older_copy(row, body.expected_updated_at)
    row.name = body.name
    _, kept = split_cut(row.data)
    row.data = _stored(body.data) | kept
    row.schema_version = body.data.schemaVersion
    row.updated_at = datetime.now(timezone.utc)
    await db.flush()
    return row


@router.delete("/projects/{project_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a project")
async def delete_project(project_id: uuid_module.UUID, current_user: CurrentUser, db: DbSession) -> Response:
    row = await _own_project(db, current_user, project_id)
    await db.delete(row)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


_WORKSHOP_TOKEN_BYTES = 24  # ~192 bits, as room share links
_MAX_TOKEN_ATTEMPTS = 5


async def _new_workshop_token(db) -> str:
    for _ in range(_MAX_TOKEN_ATTEMPTS):
        candidate = secrets.token_urlsafe(_WORKSHOP_TOKEN_BYTES)
        taken = await db.execute(select(FurnitureProject.id).where(FurnitureProject.workshop_token == candidate))
        if taken.scalar_one_or_none() is None:
            return candidate
    raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Havolani yaratib bo'lmadi")


@router.post("/projects/{project_id}/workshop-link", response_model=WorkshopLinkOut,
             summary="The project's workshop token for label QR codes (created on first call)")
async def create_workshop_link(project_id: uuid_module.UUID, current_user: Annotated[User, Depends(registered_user("workshop_link"))], db: DbSession) -> WorkshopLinkOut:
    row = await _own_project(db, current_user, project_id)
    if row.workshop_token:
        return WorkshopLinkOut(token=row.workshop_token)
    token = await _new_workshop_token(db)
    # Written only while still unset: two first prints at once must share one token,
    # or the labels printed with the overwritten one would be dead from the start.
    written = await db.execute(
        update(FurnitureProject)
        .where(FurnitureProject.id == row.id, FurnitureProject.workshop_token.is_(None))
        # updated_at is written back as it was (onupdate would move it): a link is not an edit, and
        # the editor's next save names the stamp it read.
        .values(workshop_token=token, updated_at=FurnitureProject.updated_at)
        .execution_options(synchronize_session=False)
    )
    if written.rowcount == 0:
        token = (await db.execute(
            select(FurnitureProject.workshop_token).where(FurnitureProject.id == row.id)
        )).scalar_one_or_none()
        if not token:
            raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Havolani yaratib bo'lmadi")
    else:
        log.info("mebel_workshop_link_created", project_id=str(project_id))
    set_committed_value(row, "workshop_token", token)
    return WorkshopLinkOut(token=token)


@router.delete("/projects/{project_id}/workshop-link", status_code=status.HTTP_204_NO_CONTENT,
               summary="Revoke the workshop token: printed labels stop opening the project")
async def revoke_workshop_link(project_id: uuid_module.UUID, current_user: CurrentUser, db: DbSession) -> Response:
    row = await _own_project(db, current_user, project_id, for_update=True)
    if row.workshop_token:
        row.workshop_token = None
        flag_modified(row, "updated_at")  # kept as it was, as in create_workshop_link; the lock above
        # keeps a save from landing in between, whose stamp this would turn back
        await db.flush()
        log.info("mebel_workshop_link_revoked", project_id=str(project_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/offcuts", response_model=list[OffcutOut], summary="The caller's offcut stock, newest first")
async def list_offcuts(current_user: CurrentUser, db: DbSession) -> list[MebelOffcut]:
    rows = await db.execute(
        select(MebelOffcut).where(MebelOffcut.user_id == current_user.id).order_by(MebelOffcut.created_at.desc())
    )
    return list(rows.scalars().all())


def _offcut(user_id, body: OffcutIn, source=None) -> MebelOffcut:
    return MebelOffcut(user_id=user_id, material=body.material, material_id=body.material_id, thickness=body.thickness,
                       length=body.length, width=body.width, source_project_id=source)


@router.post("/offcuts", response_model=OffcutOut, status_code=status.HTTP_201_CREATED, summary="Add an offcut by hand")
async def add_offcut(body: OffcutIn, current_user: CurrentUser, db: DbSession) -> MebelOffcut:
    held = (await db.execute(
        select(func.count()).select_from(MebelOffcut).where(MebelOffcut.user_id == current_user.id)
    )).scalar_one_or_none() or 0
    if held >= MAX_OFFCUTS:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Omborda ko'pi bilan 500 ta qoldiq")
    row = _offcut(current_user.id, body)
    db.add(row)
    await db.flush()
    await db.refresh(row)
    return row


@router.delete("/offcuts/{offcut_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Remove an offcut")
async def delete_offcut(offcut_id: uuid_module.UUID, current_user: CurrentUser, db: DbSession) -> Response:
    row = (await db.execute(
        select(MebelOffcut).where(MebelOffcut.id == offcut_id, MebelOffcut.user_id == current_user.id)
    )).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Qoldiq topilmadi")
    await db.delete(row)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _cut_by(data: dict, rules: int | None, layout: list[dict] | None) -> dict:
    """The project JSON of a job cut by these rules and this layout. A page that names no rules knew
    neither the grain of a drawer front nor the side of a single door: what is stored of them goes,
    so that the job goes on reading as that page drew it."""
    if layout is not None:
        data = {**data, CUT_LAYOUT: layout}
    if rules is not None:
        return {**data, CUT_RULES: rules}

    def known(settings: dict) -> dict:
        return {k: v for k, v in settings.items() if k != "drawerGrain"}

    cabinets = []
    for cab in data.get("cabinets") or []:
        cab = {k: v for k, v in cab.items() if k != "hinge"}
        if isinstance(cab.get("overrides"), dict):
            cab["overrides"] = known(cab["overrides"])
        cabinets.append(cab)
    return {**data, "defaults": known(data.get("defaults") or {}), "cabinets": cabinets}


@router.post("/projects/{project_id}/cut", response_model=ProjectOut, summary="Kesildi: move the job's offcuts through the store")
async def cut_project(project_id: uuid_module.UUID, body: CutIn, current_user: CurrentUser, db: DbSession) -> FurnitureProject:
    """All or nothing: the offcuts the layout cut from must all still be the caller's
    (another job may have used one since the layout was drawn), else 409 and nothing
    changes. Then they leave, the layout's offcuts arrive, and the job is marked cut, by the
    rules and the layout it was drawn by."""
    # the project row is locked too, so two "Kesildi" at once cannot both pass the check
    project = (await db.execute(
        select(FurnitureProject)
        .where(FurnitureProject.id == project_id, FurnitureProject.user_id == current_user.id)
        .with_for_update()
    )).scalar_one_or_none()
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Loyiha topilmadi")
    if project.cut_at is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Loyiha allaqachon kesilgan")
    # the layout on screen is of the version the page read: another one must not be marked cut by it
    _refuse_older_copy(project, body.expected_updated_at)
    wanted = set(body.used)
    used: list[MebelOffcut] = []
    if wanted:
        used = list((await db.execute(
            select(MebelOffcut)
            .where(MebelOffcut.id.in_(wanted), MebelOffcut.user_id == current_user.id)
            .with_for_update()
        )).scalars().all())
        if len(used) != len(wanted):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Qoldiqlar o'zgargan — raskroyni yangilang")
    held = (await db.execute(
        select(func.count()).select_from(MebelOffcut).where(MebelOffcut.user_id == current_user.id)
    )).scalar_one_or_none() or 0
    # the store stays within its cap: past it, the smallest new pieces are not kept
    room = max(0, MAX_OFFCUTS - (held - len(used)))
    kept = sorted(body.produced, key=lambda p: p.length * p.width, reverse=True)[:room]
    for row in used:
        await db.delete(row)
    for piece in kept:
        db.add(_offcut(current_user.id, piece, source=project.id))
    project.cut_at = datetime.now(timezone.utc)
    project.data = _cut_by(project.data, body.rules, body.layout)
    await db.flush()
    # onupdate=now() expires updated_at. Load it before response serialization.
    await db.refresh(project, attribute_names=["updated_at"])
    return project


@router.get("/price-book", response_model=dict, summary="The caller's price book ({} when none yet)")
async def get_price_book(current_user: CurrentUser, db: DbSession) -> dict:
    row = (await db.execute(select(PriceBook).where(PriceBook.user_id == current_user.id))).scalar_one_or_none()
    return row.data if row is not None else {}


@router.put("/price-book", response_model=dict, summary="Replace the caller's price book")
async def put_price_book(body: PriceBookIn, current_user: CurrentUser, db: DbSession) -> dict:
    data = body.data.model_dump(mode="json")
    # One statement, so two first saves at once cannot both try to insert.
    stmt = pg_insert(PriceBook).values(user_id=current_user.id, data=data)
    new = stmt.excluded.data
    if BAND_PRICES not in data:
        # a page opened before the band had a price of its own knows of none: what is stored stays
        held = func.jsonb_build_object(cast(BAND_PRICES, Text), PriceBook.data[BAND_PRICES])
        new = case((PriceBook.data.has_key(BAND_PRICES), new.concat(held)), else_=new)
    stmt = stmt.on_conflict_do_update(index_elements=[PriceBook.user_id], set_={"data": new, "updated_at": func.now()})
    return (await db.execute(stmt.returning(PriceBook.data))).scalar_one()


@router.post("/ai/suggest", response_model=dict, summary="Cabinets proposed from the user's description")
async def ai_suggest(body: SuggestIn, current_user: Annotated[User, Depends(registered_user("mebel_ai"))]) -> dict:
    """The model proposes; nothing is saved. The user accepts it in the page."""
    from app.services.llm import BudgetExceededError
    from app.services.mebel_ai import suggest_cabinets

    if not settings.AI_FEATURES_ENABLED:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="AI xususiyatlari hozircha yoqilmagan.")
    try:
        return await suggest_cabinets(body.text, str(current_user.id))
    except BudgetExceededError:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Bugungi AI limiti tugadi")
    except Exception as exc:
        log.warning("mebel_ai.failed", error=str(exc), error_type=type(exc).__name__)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="AI javob bermadi, qayta urinib ko'ring")


@public_router.get("/{token}", response_model=PublicMebelProjectOut,
                   summary="Read-only project by workshop token -- no authentication")
async def get_public_project(token: str, request: Request, db: DbSession) -> PublicMebelProjectOut:
    await _enforce_rate_limit(
        get_redis(),
        f"public_mebel_ip:{_get_client_ip(request)}",
        _PUBLIC_ROOM_IP_LIMIT,
        _PUBLIC_ROOM_IP_WINDOW,
        "Juda ko'p so'rov yuborildi. Birozdan so'ng qayta urinib ko'ring.",
    )
    # Wrong, revoked, blank and never-issued tokens all get this one 404.
    not_found = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Havola topilmadi")
    if not token.strip():
        raise not_found
    row = (await db.execute(select(FurnitureProject).where(FurnitureProject.workshop_token == token))).scalar_one_or_none()
    if row is None:
        raise not_found
    data, kept = split_cut(row.data)
    return PublicMebelProjectOut(name=row.name, data=data, cut=row.cut_at is not None, cut_rules=kept.get(CUT_RULES))
