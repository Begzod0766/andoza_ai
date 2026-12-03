"""SECRET_KEY must be a real secret: the settings refuse a short key or the
placeholder from .env.example, so a server can never start signing JWTs with
a value anyone can read in the repository."""
import os

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://u:p@localhost/db")
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-unit-tests-only-32chars!!")

import pytest
from pydantic import ValidationError

from app.config import Settings

BASE = {"DATABASE_URL": "postgresql+asyncpg://u:p@localhost/db"}


def _example_secret_key() -> str:
    path = os.path.join(os.path.dirname(__file__), "..", ".env.example")
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            if line.startswith("SECRET_KEY="):
                return line.split("=", 1)[1].strip().strip("\"'")
    raise AssertionError("SECRET_KEY missing from .env.example")


def test_accepts_long_random_key():
    s = Settings(_env_file=None, SECRET_KEY="a" * 16 + "0123456789abcdef" * 3, **BASE)
    assert len(s.SECRET_KEY) == 64


def test_rejects_short_key():
    with pytest.raises(ValidationError):
        Settings(_env_file=None, SECRET_KEY="short-key", **BASE)


def test_rejects_env_example_placeholder():
    with pytest.raises(ValidationError):
        Settings(_env_file=None, SECRET_KEY=_example_secret_key(), **BASE)


def test_rejects_key_once_published_in_repo():
    import subprocess

    old = subprocess.run(
        ["git", "show", "d2971f312:backend/.env.example"],
        capture_output=True, text=True, cwd=os.path.dirname(__file__),
    )
    if old.returncode != 0:
        pytest.skip("git history not available")
    key = next(
        l.split("=", 1)[1].strip().strip("\"'")
        for l in old.stdout.splitlines() if l.startswith("SECRET_KEY=")
    )
    with pytest.raises(ValidationError):
        Settings(_env_file=None, SECRET_KEY=key, **BASE)
