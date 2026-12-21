"""Check the data migration against an isolated catalogue."""
import runpy
import sqlite3
from pathlib import Path
from unittest.mock import patch


def test_turn_only_original_modest_wardrobe():
    path = Path(__file__).resolve().parents[1] / "alembic/versions/1786000081_modest_wardrobe_front.py"
    migration = runpy.run_path(str(path))
    item = "6f68b735-1536-45c7-bfd9-28c27b17a8ec"
    key = "furniture/982fef73-bd55-45f7-b0ae-04e92b2e623c.glb"
    db = sqlite3.connect(":memory:")
    try:
        db.execute("CREATE TABLE furniture(id TEXT, glb_key TEXT, model_yaw INTEGER)")
        db.executemany("INSERT INTO furniture VALUES (?, ?, ?)", [
            (item, key, 90), ("other", key, 90), (item, "replacement.glb", 90), (item, key, 0),
        ])

        def angles():
            return [row[0] for row in db.execute("SELECT model_yaw FROM furniture ORDER BY rowid")]

        with patch.object(migration["op"], "execute", db.execute):
            migration["upgrade"]()
            migration["upgrade"]()
            assert angles() == [270, 90, 90, 0]
            migration["downgrade"]()
            assert angles() == [90, 90, 90, 0]
    finally:
        db.close()
