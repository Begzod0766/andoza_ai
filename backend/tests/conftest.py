"""
Pytest fixtures and configuration for AndozaAI backend tests.

Establishes environment variables before any app module imports.
Provides reusable mocks for external services (OpenAI, Redis).
"""
import os
import tempfile
from unittest.mock import AsyncMock

import pytest
from fakeredis import FakeServer
from fakeredis.aioredis import FakeRedis

# ============================================================================
# CRITICAL: Set test environment variables BEFORE importing app modules
# This ensures app/config.py Settings() can instantiate without real DB/keys
# ============================================================================
os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://test:test@localhost/test")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-unit-tests-only-32chars!!")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379/0")
os.environ.setdefault("AI_FEATURES_ENABLED", "false")
os.environ.setdefault("OPENAI_API_KEY", "sk-test-key-not-real")
os.environ.setdefault("ENVIRONMENT", "test")

# MEDIA_ROOT defaults to /app/media — the path inside the Docker image (see
# app/config.py). On a developer machine that directory is unwritable, and
# create_app() mkdir()s it at import time, so every test file that imports
# app.main used to die during collection unless MEDIA_ROOT was exported by
# hand. Point it at a throwaway directory instead.
if not os.environ.get("MEDIA_ROOT"):
    os.environ["MEDIA_ROOT"] = tempfile.mkdtemp(prefix="andoza-test-media-")


# ============================================================================
# In-memory Redis (autouse — no server needed to run the suite)
# ============================================================================


@pytest.fixture(autouse=True)
def fake_redis(monkeypatch):
    """Back app.core.cache.get_redis() with an in-memory Redis.

    Rate limiting, OTP storage and the catalog cache invalidation all go
    through get_redis(), so without this the suite only passes on a machine
    that happens to have a Redis listening on localhost. Each test gets its
    own FakeServer, so cached keys and rate-limit counters cannot leak from
    one test into the next.

    Yields the FakeServer so that a test needing an unreachable Redis can set
    `fake_redis.connected = False`; every command then raises
    redis.exceptions.ConnectionError, just as a real outage would.
    """
    from app.core import cache

    server = FakeServer()

    class _FakeRedisFactory:
        """Stands in for redis.asyncio.Redis inside app.core.cache."""

        @staticmethod
        def from_url(_url: str, **kwargs):
            return FakeRedis(server=server, **kwargs)

    monkeypatch.setattr(cache, "Redis", _FakeRedisFactory)
    # get_redis() caches a client per event loop; drop any client built
    # against the real Redis (and let monkeypatch put the globals back).
    monkeypatch.setattr(cache, "_redis_client", None)
    monkeypatch.setattr(cache, "_redis_client_loop", None)
    yield server


@pytest.fixture(autouse=True)
def fresh_norm_overrides():
    """Start every test with no admin norm overrides, read just now.

    The estimate routes call norm_overrides.refresh(db), which re-reads the table once its
    in-process copy is older than TTL_S (30 s). Endpoint tests hand db.execute a fixed list
    of results, so a stale copy made refresh take one of them and the route ran out
    (StopAsyncIteration) whenever a test happened to run 30 s after the last refresh.
    Tests of refresh itself set _loaded_at = 0 to force the read.
    """
    from app.services import norm_overrides

    norm_overrides.set_overrides({})
    yield
    norm_overrides.set_overrides({})


# ============================================================================
# Mock Fixtures (for unit tests that mock external services)
# ============================================================================


@pytest.fixture
def mock_redis():
    """Mock Redis async client."""
    redis = AsyncMock()
    redis.get = AsyncMock(return_value=None)
    redis.set = AsyncMock(return_value=True)
    redis.delete = AsyncMock(return_value=1)
    redis.incr = AsyncMock(return_value=1)
    redis.expire = AsyncMock(return_value=True)

    # Mock pipeline for batched operations
    pipe = AsyncMock()
    pipe.incr = AsyncMock(return_value=pipe)
    pipe.expire = AsyncMock(return_value=pipe)
    pipe.execute = AsyncMock(return_value=[1, True])
    # pipeline() is sync, not async
    from unittest.mock import MagicMock
    redis.pipeline = MagicMock(return_value=pipe)

    return redis


@pytest.fixture
def mock_openai():
    """Mock OpenAI AsyncOpenAI client."""
    client = AsyncMock()
    client.chat.completions.create = AsyncMock(
        return_value=AsyncMock(
            choices=[AsyncMock(message=AsyncMock(content="test response"))]
        )
    )
    return client


# ============================================================================
# Markers for test categorization
# ============================================================================


def pytest_configure(config):
    """Register pytest markers."""
    config.addinivalue_line("markers", "unit: unit tests")
    config.addinivalue_line("markers", "integration: integration tests")
    config.addinivalue_line("markers", "slow: slow tests")


@pytest.fixture
def no_finish_work(monkeypatch):
    """The estimate without the finisher's «Ish: ...» lines of 2026-12-05 (walls, board floor,
    skirting, board ceiling), for the tests of the material arithmetic written before them, which
    count lines by category. tests/test_smeta_finish_work.py tests the work lines themselves."""
    drop_finish_work_lines(monkeypatch)


def drop_finish_work_lines(monkeypatch):
    """Patch _finish_work_line out of the estimate engine. app.services.smeta is a package (split
    2026-12-20) whose modules each import the function, so it is replaced in every one of them."""
    import sys

    import app.services.smeta  # noqa: F401  (loads every module of the package)

    for name, module in list(sys.modules.items()):
        if (name == "app.services.smeta" or name.startswith("app.services.smeta.")) and hasattr(module, "_finish_work_line"):
            monkeypatch.setattr(module, "_finish_work_line", lambda *a, **k: None)
