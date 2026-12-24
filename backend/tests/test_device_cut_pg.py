"""Production regressions with real PostgreSQL updates and response serialization."""
import uuid

import pytest
from sqlalchemy import select

from app.models.device_token import DeviceToken
from app.models.furniture_project import FurnitureProject
from app.models.user import User
from app.routers.devices import register_device, unregister_device
from app.routers.mebel import cut_project
from app.schemas.device import DeviceRegister, DeviceUnregister
from app.schemas.mebel import CutIn, ProjectOut
from tests.test_guest_pg import _url
from tests.test_orders_idempotency_pg import pg  # noqa: F401

pytestmark = pytest.mark.skipif(_url() is None, reason="requires PostgreSQL")


async def test_repeated_registration_and_stale_logout(pg):
    async with pg() as db:
        a, b = [User(id=uuid.uuid4(), language="uz", is_guest=False) for _ in range(2)]
        db.add_all([a, b])
        await db.flush()
        token = str(uuid.uuid4())
        for owner, locale in [(a, "uz"), (a, "ru"), (b, "en")]:
            await register_device(DeviceRegister(token=token, platform="ios", locale=locale), db, owner)
        await unregister_device(DeviceUnregister(token=token), db, a)
        row = (await db.execute(select(DeviceToken).where(DeviceToken.token == token))).scalar_one()
        assert (row.user_id, row.locale) == (b.id, "en")


async def test_cut_response_has_no_expired_timestamp(pg):
    async with pg() as db:
        user = User(id=uuid.uuid4(), language="uz", is_guest=False)
        db.add(user)
        await db.flush()
        project = FurnitureProject(user_id=user.id, name="Oshxona", data={})
        db.add(project)
        await db.flush()
        result = await cut_project(project.id, CutIn(), user, db)
        response = ProjectOut.model_validate(result, from_attributes=True)
        assert response.cut_at and response.updated_at
