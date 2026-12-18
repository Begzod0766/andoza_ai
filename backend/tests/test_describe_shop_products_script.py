"""scripts/describe_shop_products.py: a dry run writes nothing and pays nothing."""
import importlib.util
import io
import sys
import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest
from PIL import Image

_PATH = Path(__file__).resolve().parents[1] / "scripts" / "describe_shop_products.py"
spec = importlib.util.spec_from_file_location("describe_shop_products", _PATH)
script = importlib.util.module_from_spec(spec)
spec.loader.exec_module(script)


def _png(hex_: str) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (40, 40), hex_).save(buf, "PNG")
    return buf.getvalue()


def _rows():
    store = SimpleNamespace(name="Oboy Market")
    return [
        ("oboy", SimpleNamespace(id=uuid.uuid4(), name="Jakon", store=store, ai_described_at=None)),
        ("laminat", SimpleNamespace(id=uuid.uuid4(), name_uz="Dub", store=store, ai_described_at=None)),
    ]


async def _loader(kind):
    return _rows()


async def _picture(kind, row):
    return _png("#24452c")


async def test_dry_run_writes_nothing_and_calls_no_vision(monkeypatch, capsys):
    saved, asked = [], []
    async def saver(*a):
        saved.append(a)
    async def vision(*a):
        asked.append(a)
        return "floral"
    monkeypatch.setattr(script.pd, "describe_pattern", vision)
    counts = await script.run(script.parse_args([]), loader=_loader, saver=saver, picture=_picture)
    assert saved == [] and asked == []
    assert counts["rows"] == 2 and counts["vision_needed"] == 1
    out = capsys.readouterr().out
    assert "dry-run" in out and "to'q yashil" in out and "Oboy Market" in out


async def test_apply_writes_and_vision_only_for_wallpaper(monkeypatch):
    saved, asked = [], []
    async def saver(kind, row_id, values):
        saved.append((kind, values))
    async def vision(image, kind):
        asked.append(kind)
        return "floral"
    monkeypatch.setattr(script.pd, "describe_pattern", vision)
    await script.run(script.parse_args(["--apply", "--vision"]), loader=_loader, saver=saver, picture=_picture)
    assert asked == ["oboy"]
    assert [k for k, _ in saved] == ["oboy", "material"]
    assert saved[0][1]["ai_pattern"] == "floral" and saved[1][1]["ai_pattern"] == "wood"


async def test_no_colors_downloads_nothing():
    async def picture(kind, row):
        raise AssertionError("downloaded")
    counts = await script.run(script.parse_args(["--no-colors"]), loader=_loader, picture=picture)
    assert counts["failed"] == 0


def test_no_colors_refuses_apply():
    with pytest.raises(SystemExit):
        script.parse_args(["--no-colors", "--apply"])
