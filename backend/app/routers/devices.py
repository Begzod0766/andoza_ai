"""A phone registers (or drops) its push-notification token."""
from __future__ import annotations

from fastapi import APIRouter, Response, status
from sqlalchemy import delete, func
from sqlalchemy.dialects.postgresql import insert

from app.api.v1.deps import CurrentUser, DbSession
from app.models.device_token import DeviceToken
from app.schemas.device import DeviceRegister, DeviceUnregister

router = APIRouter(prefix="/devices", tags=["devices"])


@router.post("", status_code=status.HTTP_204_NO_CONTENT)
async def register_device(body: DeviceRegister, db: DbSession, user: CurrentUser) -> Response:
    """Upsert by token: a re-registration refreshes locale/last_seen_at, and a
    token last seen on another account moves to the caller."""
    stmt = insert(DeviceToken).values(
        user_id=user.id, token=body.token, platform=body.platform, locale=body.locale,
    )
    await db.execute(stmt.on_conflict_do_update(
        index_elements=[DeviceToken.token],
        set_={
            "user_id": stmt.excluded.user_id,
            "platform": stmt.excluded.platform,
            "locale": stmt.excluded.locale,
            "last_seen_at": func.now(),
        },
    ))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def unregister_device(body: DeviceUnregister, db: DbSession, user: CurrentUser) -> Response:
    """Drop the caller's own token. Someone else's token is left alone and the
    answer is the same 204, so this can't be used to probe for tokens."""
    await db.execute(delete(DeviceToken).where(
        DeviceToken.token == body.token, DeviceToken.user_id == user.id,
    ))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
