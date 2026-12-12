"""Admin notifications in Telegram: text, the off switch, batching, and that a
failure never reaches the request that caused it. Telegram is mocked (respx);
nothing is sent for real."""
from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import fakeredis
import httpx
import pytest
import respx
from celery.exceptions import Retry
from fastapi.testclient import TestClient

from app.api.v1.deps import get_current_active_user
from app.config import settings
from app.database import _AFTER_COMMIT_HOOKS, get_db
from app.main import app
from app.services import admin_notify
from app.services.admin_notify import build_message, enqueue, keys, notify_admin
from app.tasks import admin_notify as tasks

TOKEN = "123456:TEST-token-not-real"
SEND_URL = f"https://api.telegram.org/bot{TOKEN}/sendMessage"


@pytest.fixture
def configured(monkeypatch):
    monkeypatch.setattr(settings, "TELEGRAM_ADMIN_BOT_TOKEN", TOKEN)
    monkeypatch.setattr(settings, "TELEGRAM_ADMIN_CHAT_ID", "777")
    monkeypatch.setattr(settings, "PUBLIC_BASE_URL", "https://andozaai.uz")
    monkeypatch.setattr(settings, "ADMIN_NOTIFY_DEBOUNCE_S", 180)


@pytest.fixture
def unconfigured(monkeypatch):
    monkeypatch.setattr(settings, "TELEGRAM_ADMIN_BOT_TOKEN", "")
    monkeypatch.setattr(settings, "TELEGRAM_ADMIN_CHAT_ID", "")


@pytest.fixture
def sync_redis(fake_redis, monkeypatch):
    """The worker's (sync) Redis, on the same in-memory server as the API's."""
    r = fakeredis.FakeRedis(server=fake_redis, decode_responses=True)
    monkeypatch.setattr(tasks, "_redis", lambda: r)
    return r


def _db():
    db = MagicMock()
    db.info = {}
    return db


def _hooks(db):
    return db.info.get(_AFTER_COMMIT_HOOKS, [])


# --------------------------------------------------------------------------- #
# Text
# --------------------------------------------------------------------------- #

class TestMessage:
    def test_one_shop_application(self, configured):
        text = build_message("store_application", [
            {"name": "Mebel Uy", "district": "Chilonzor", "phone": "+998901234567", "resubmit": False},
        ])
        assert text == (
            "🏪 Yangi do'kon arizasi\n\n"
            "• «Mebel Uy» — Chilonzor, +998901234567\n\n"
            "Tasdiqlash: https://andozaai.uz/dokon?tab=moderation"
        )

    def test_a_resubmitted_application_says_so(self, configured):
        text = build_message("usta_application", [{"name": "Ali", "category": "santexnik", "resubmit": True}])
        assert "👷 Yangi usta arizasi" in text and "Ali — santexnik (qayta yuborildi)" in text

    def test_one_shops_uploads_are_one_message_with_counts(self, configured):
        items = [{"type": "model", "name": f"Divan {i}", "price_uzs": 4_500_000, "store_name": "Mebel Uy"} for i in range(12)]
        items.append({"type": "wallpaper", "name": "Gul oboy", "price_uzs": 95_000, "store_name": "Mebel Uy"})
        text = build_message("product", items)
        assert text.startswith("📦 «Mebel Uy» do'koni 12 ta model va 1 ta oboy yukladi — tasdiq kutmoqda")
        assert "• Divan 0 (model) — 4 500 000 so'm" in text
        assert "… va yana 3 ta" in text  # only the first ten are named
        assert "Divan 10" not in text
        assert text.endswith("Moderatsiya: https://andozaai.uz/dokon?tab=moderation")

    def test_orders_link_to_the_orders_tab_and_flag_shopless_ones(self, configured):
        oid = str(uuid.uuid4())
        text = build_message("order", [
            {"order_id": oid, "store_name": "Mebel Uy", "total_uzs": 1_200_000, "line_count": 3},
            {"order_id": oid, "store_name": None, "total_uzs": 50_000, "line_count": 1},
        ])
        assert text.startswith("🛒 2 ta yangi buyurtma")
        assert f"• «Mebel Uy» — 1 200 000 so'm, 3 ta mahsulot (#{oid[:8]})" in text
        assert "do'konsiz (siz ko'rib chiqasiz)" in text
        assert text.endswith("Buyurtmalar: https://andozaai.uz/dokon?tab=orders")

    def test_a_shop_edit_lists_the_changed_fields_once(self, configured):
        text = build_message("store_update", [
            {"store_name": "Mebel Uy", "fields": ["phone"]},
            {"store_name": "Mebel Uy", "fields": ["name", "phone"]},
        ])
        assert text == (
            "✏️ «Mebel Uy» do'koni ma'lumotini o'zgartirdi\n\n"
            "O'zgargan: name, phone\n\n"
            "Do'konlar: https://andozaai.uz/dokon?tab=stores"
        )

    def test_a_report_has_no_link_while_there_is_no_page(self, configured):
        text = build_message("report", [{"target_type": "usta", "reason": "spam", "details": None}])
        assert text == "🚩 Yangi shikoyat\n\n• usta — spam"


# --------------------------------------------------------------------------- #
# Recording an event
# --------------------------------------------------------------------------- #

class TestRecord:
    def test_nothing_is_recorded_without_a_token_or_chat(self, unconfigured, monkeypatch):
        db = _db()
        notify_admin(db, "order", {"order_id": "x"})
        assert _hooks(db) == []
        monkeypatch.setattr(settings, "TELEGRAM_ADMIN_BOT_TOKEN", TOKEN)  # chat id still empty
        notify_admin(db, "order", {"order_id": "x"})
        assert _hooks(db) == []

    def test_an_event_waits_for_the_commit(self, configured):
        db = _db()
        with patch("app.tasks.admin_notify.flush_admin_notifications.apply_async") as schedule:
            notify_admin(db, "order", {"order_id": "x"})
            schedule.assert_not_called()  # only once the transaction is durable
            assert len(_hooks(db)) == 1

    def test_a_burst_schedules_one_flush(self, configured, sync_redis):
        group = str(uuid.uuid4())
        with patch("app.tasks.admin_notify.flush_admin_notifications.apply_async") as schedule:
            async def burst():
                for i in range(50):
                    await enqueue("product", group, {"type": "model", "name": f"M{i}", "store_name": "S"})
            asyncio.run(burst())
        schedule.assert_called_once_with(args=["product", group], countdown=180)
        assert sync_redis.llen(keys("product", group)[0]) == 50

    def test_other_shops_and_kinds_are_batched_apart(self, configured):
        with patch("app.tasks.admin_notify.flush_admin_notifications.apply_async") as schedule:
            async def go():
                await enqueue("product", "shop-a", {"name": "a"})
                await enqueue("product", "shop-b", {"name": "b"})
                await enqueue("order", "all", {"order_id": "o"})
            asyncio.run(go())
        assert [c.kwargs["args"] for c in schedule.call_args_list] == [["product", "shop-a"], ["product", "shop-b"], ["order", "all"]]
        assert schedule.call_args_list[2].kwargs["countdown"] == 30  # orders are not held for minutes

    def test_a_dead_redis_is_only_logged(self, configured, fake_redis):
        fake_redis.connected = False
        with patch("app.tasks.admin_notify.flush_admin_notifications.apply_async") as schedule:
            asyncio.run(enqueue("order", "all", {"order_id": "x"}))  # does not raise
        schedule.assert_not_called()

    def test_a_dead_broker_is_only_logged_and_the_next_event_tries_again(self, configured, sync_redis):
        with patch(
            "app.tasks.admin_notify.flush_admin_notifications.apply_async", side_effect=ConnectionError("broker down")
        ) as schedule:
            asyncio.run(enqueue("order", "all", {"order_id": "1"}))
            asyncio.run(enqueue("order", "all", {"order_id": "2"}))
        assert schedule.call_count == 2
        assert sync_redis.get(keys("order", "all")[1]) is None


# --------------------------------------------------------------------------- #
# The request itself never fails because of a notification
# --------------------------------------------------------------------------- #

class TestRequestIsUnaffected:
    @pytest.fixture
    def client(self):
        yield TestClient(app)
        app.dependency_overrides.clear()

    def _apply(self, client):
        user = MagicMock(id=uuid.uuid4(), is_active=True, is_admin=False, is_guest=False)
        result = MagicMock()
        result.scalar_one_or_none.return_value = None
        db = AsyncMock()
        db.info = {}
        db.execute = AsyncMock(return_value=result)
        db.add = MagicMock()

        async def _refresh(obj):
            from datetime import datetime, timezone
            obj.id = obj.id or uuid.uuid4()
            obj.created_at = obj.created_at or datetime.now(timezone.utc)

        db.refresh = AsyncMock(side_effect=_refresh)
        app.dependency_overrides[get_current_active_user] = lambda: user
        app.dependency_overrides[get_db] = lambda: db
        return client.post("/api/v1/seller/store", json={"name": "Mebel Uy", "district": "Chilonzor"}), db

    def test_a_shop_application_records_a_notification(self, configured, client):
        res, db = self._apply(client)
        assert res.status_code == 201
        assert len(_hooks(db)) == 1

    def test_a_broken_notification_path_does_not_fail_the_application(self, configured, client, fake_redis):
        with patch("app.services.admin_notify.is_configured", side_effect=RuntimeError("boom")):
            res, db = self._apply(client)
        assert res.status_code == 201 and _hooks(db) == []
        # And the after-commit hook itself swallows an outage.
        res, db = self._apply(client)
        fake_redis.connected = False
        asyncio.run(_hooks(db)[0]())


# --------------------------------------------------------------------------- #
# Flush (worker)
# --------------------------------------------------------------------------- #

def _seed(r, kind, group, items, first_ago, last_ago):
    items_key, scheduled_key, last_key = keys(kind, group)
    now = time.time()
    for it in items:
        r.rpush(items_key, json.dumps(it))
    r.set(scheduled_key, str(now - first_ago))
    r.set(last_key, str(now - last_ago))


class TestFlush:
    def test_a_quiet_list_goes_out_as_one_message_and_is_cleared(self, configured, sync_redis):
        items = [{"type": "model", "name": f"M{i}", "store_name": "Mebel Uy"} for i in range(50)]
        _seed(sync_redis, "product", "s1", items, first_ago=400, last_ago=200)
        with patch.object(tasks.send_admin_telegram, "delay") as send:
            assert tasks.flush_admin_notifications("product", "s1") == {"status": "queued", "items": 50}
        send.assert_called_once()
        assert "50 ta model yukladi" in send.call_args.args[0]
        for key in keys("product", "s1")[:2]:
            assert not sync_redis.exists(key)

    def test_a_list_still_growing_waits(self, configured, sync_redis):
        _seed(sync_redis, "product", "s1", [{"name": "a"}], first_ago=100, last_ago=20)
        with patch.object(tasks.flush_admin_notifications, "apply_async") as again, \
                patch.object(tasks.send_admin_telegram, "delay") as send:
            assert tasks.flush_admin_notifications("product", "s1") == {"status": "waiting"}
        send.assert_not_called()
        assert again.call_args.kwargs["countdown"] == 160
        assert sync_redis.llen(keys("product", "s1")[0]) == 1

    def test_a_never_quiet_list_is_sent_after_the_max_wait(self, configured, sync_redis):
        _seed(sync_redis, "product", "s1", [{"name": "a", "store_name": "S"}], first_ago=admin_notify.MAX_WAIT_S + 1, last_ago=1)
        with patch.object(tasks.send_admin_telegram, "delay") as send:
            assert tasks.flush_admin_notifications("product", "s1")["status"] == "queued"
        send.assert_called_once()

    def test_an_empty_list_sends_nothing(self, configured, sync_redis):
        with patch.object(tasks.send_admin_telegram, "delay") as send:
            assert tasks.flush_admin_notifications("order", "all") == {"status": "empty"}
        send.assert_not_called()


# --------------------------------------------------------------------------- #
# Send (worker)
# --------------------------------------------------------------------------- #

class TestSend:
    @respx.mock
    def test_sends_to_the_admin_chat(self, configured):
        route = respx.post(SEND_URL).mock(return_value=httpx.Response(200, json={"ok": True}))
        assert tasks.send_admin_telegram.apply(args=["Salom"]).get() == {"status": "sent"}
        body = json.loads(route.calls.last.request.content)
        assert body == {"chat_id": "777", "text": "Salom", "disable_web_page_preview": True}

    @respx.mock
    def test_nothing_is_sent_when_not_configured(self, unconfigured):
        route = respx.post(url__regex=r"https://api\.telegram\.org/.*").mock(return_value=httpx.Response(200))
        assert tasks.send_admin_telegram.apply(args=["Salom"]).get() == {"status": "disabled"}
        assert not route.called

    @respx.mock
    def test_a_refusal_is_logged_not_raised_and_the_token_is_never_logged(self, configured, caplog):
        respx.post(SEND_URL).mock(return_value=httpx.Response(400, json={"ok": False, "description": "chat not found"}))
        with caplog.at_level(logging.DEBUG):
            assert tasks.send_admin_telegram.apply(args=["Salom"]).get() == {"status": "failed", "code": 400}
        assert "chat not found" in caplog.text
        assert TOKEN not in caplog.text

    @respx.mock
    def test_a_telegram_outage_is_retried(self, configured):
        respx.post(SEND_URL).mock(return_value=httpx.Response(502))
        with patch.object(tasks.send_admin_telegram, "retry", side_effect=Retry()) as retry:
            with pytest.raises(Retry):
                tasks.send_admin_telegram.run("Salom")
        assert TOKEN not in str(retry.call_args.kwargs["exc"])

    @respx.mock
    def test_a_network_error_after_the_last_retry_gives_up_quietly(self, configured, caplog):
        respx.post(SEND_URL).mock(side_effect=httpx.ConnectError(f"cannot reach {SEND_URL}"))
        with caplog.at_level(logging.DEBUG):
            result = tasks.send_admin_telegram.apply(args=["Salom"], retries=3).get()
        assert result["status"] == "failed" and "ConnectError" in result["reason"]
        assert TOKEN not in caplog.text
