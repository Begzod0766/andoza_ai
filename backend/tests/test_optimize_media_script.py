"""The one-off media backfill, against real files in a scratch media folder: what a dry run
reports (and that it writes nothing), and what --apply rewrites and backs up."""
import asyncio
import importlib.util
import io
import sys
from pathlib import Path

import pytest
from PIL import Image

from app.config import settings
from tests.test_wallpaper_optimize import _photo

_SPEC = importlib.util.spec_from_file_location(
    "optimize_media", Path(__file__).resolve().parents[1] / "scripts" / "optimize_media.py"
)
script = importlib.util.module_from_spec(_SPEC)
sys.modules["optimize_media"] = script  # its dataclass looks itself up there
_SPEC.loader.exec_module(script)


def test_candidates_skip_backups_originals_urls_and_repeats():
    todo, skipped = script.wallpaper_candidates([
        "wallpapers/a.png", "wallpapers/a.png", None, "https://cdn.example.com/b.png",
        "wallpapers/pre-optimize/a.png", "wallpapers/originals/c.jpg", "wallpapers/demo/d.webp",
    ])
    assert todo == ["wallpapers/a.png", "wallpapers/demo/d.webp"]
    assert skipped == ["https://cdn.example.com/b.png"]


def test_backup_key():
    assert script.backup_key_for("wallpapers/f7802b2d.png") == "wallpapers/pre-optimize/f7802b2d.png"


@pytest.fixture
def media(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "MEDIA_ROOT", str(tmp_path))
    monkeypatch.setattr(type(settings), "s3_configured", property(lambda self: False), raising=False)
    (tmp_path / "wallpapers").mkdir()
    files = {
        "wallpapers/big.png": _photo(3000, 1500),
        "wallpapers/small.jpg": _photo(600, 400, "JPEG"),
    }
    for key, data in files.items():
        (tmp_path / key).write_bytes(data)

    async def keys():
        return [*files, "wallpapers/missing.png", "https://cdn.example.com/x.png"]

    monkeypatch.setattr(script, "_wallpaper_keys", keys)
    return tmp_path, files


def test_a_dry_run_reports_sizes_and_writes_nothing(media, capsys):
    root, files = media
    before = {p: p.read_bytes() for p in root.rglob("*") if p.is_file()}
    asyncio.run(script.main(["--only", "wallpapers"]))
    out = capsys.readouterr().out
    assert "dry-run" in out
    big = len(files["wallpapers/big.png"]) // 1024
    assert f"wallpapers/big.png  {big} KB -> " in out and "image/jpeg" in out
    assert "wallpapers/small.jpg" in out and "already light" in out
    assert "wallpapers/missing.png" in out and "?" in out
    assert "1 tasi tashqi URL" in out
    assert "oboylar jami: 1 ta" in out
    assert {p: p.read_bytes() for p in root.rglob("*") if p.is_file()} == before


def test_apply_rewrites_in_place_keeps_the_original_and_is_safe_to_run_again(media, capsys, tmp_path):
    root, files = media
    report = tmp_path / "report.txt"
    asyncio.run(script.main(["--only", "wallpapers", "--apply", "--report", str(report)]))
    out = capsys.readouterr().out
    assert "yozildi" in out and report.read_text() == out
    new = (root / "wallpapers/big.png").read_bytes()
    im = Image.open(io.BytesIO(new))
    assert im.format == "JPEG" and max(im.size) == 2048
    assert len(new) < len(files["wallpapers/big.png"]) / 4
    assert (root / "wallpapers/pre-optimize/big.png").read_bytes() == files["wallpapers/big.png"]
    assert (root / "wallpapers/small.jpg").read_bytes() == files["wallpapers/small.jpg"]
    assert not (root / "wallpapers/pre-optimize/small.jpg").exists()

    asyncio.run(script.main(["--only", "wallpapers", "--apply"]))
    again = capsys.readouterr().out
    assert "already done" in again and "oboylar jami: 0 ta" in again
    assert (root / "wallpapers/big.png").read_bytes() == new


def test_models_dry_run_lists_the_ones_without_a_copy_and_compresses_nothing(media, monkeypatch, capsys):
    root, _ = media
    (root / "furniture").mkdir()
    (root / "furniture/617d.glb").write_bytes(b"g" * 1_600_000)
    real = script._models_module()

    class Fake:
        pick_candidates = staticmethod(real.pick_candidates)

        @staticmethod
        async def load_rows():
            return [("f1", "furniture/617d.glb", None), ("f2", "furniture/b.glb", "furniture/b.opt.glb")], []

    monkeypatch.setattr(script, "_models_module", lambda: Fake)

    async def boom(*a, **k):
        raise AssertionError("a dry run compresses nothing")

    from app.tasks import media as media_tasks
    monkeypatch.setattr(media_tasks, "_optimize_model", boom)
    asyncio.run(script.main(["--only", "models"]))
    out = capsys.readouterr().out
    assert "modellar: 1 tasida .opt.glb yo'q" in out
    assert "furniture/617d.glb  1562 KB" in out
