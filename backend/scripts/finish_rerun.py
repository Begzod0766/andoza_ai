"""Re-run the room-scan finish analysis on saved frames, read-only: what the current code makes of
one scan, printed as JSON. It never writes to the database or storage.

The phone's frames are not stored on the server, so this needs a copy of them, named by the captured
wall index the phone sends in ``wall_indexes`` (and the surface kind):

    frames/w0_1.jpg  frames/w0_2.jpg  frames/w1_1.jpg ...  frames/floor_1.jpg  frames/ceiling_1.jpg

and the room as one SELECT gives it (geometry, the scan's raw dump and objects, ceiling height):

    docker exec andoza_ai-postgres-1 psql -U uytamir -d uytamir -At -c "select json_build_object(
      'geometry', geometry, 'raw', room_scan->'raw', 'objects', room_scan->'objects',
      'ceiling_h', ceiling_h) from rooms where id = '<room id>'" > room.json

Then, where the backend's settings and OPENAI_API_KEY are set (one paid vision call per wall plus
one for floor and ceiling, gpt-4o-mini, about $0.01):

    python scripts/finish_rerun.py --room-json room.json --frames frames/
    python scripts/finish_rerun.py --room-json room.json --frames frames/ --dry   # mock model, free

--dry answers every call with an empty finish, to check the files, the wall mapping and the wiring
before paying for a real run.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services import room_finish as rf  # noqa: E402
from app.services.llm import LLMMessage, ToolUseBlock  # noqa: E402
from app.services.room_scan_extras import equipment_boxes, merge_table_rows  # noqa: E402

_MEDIA = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
_NAME = re.compile(r"^(?:w(\d+)|(floor|ceiling))_\d+$")


def load_frames(folder: Path) -> tuple[list[tuple[bytes, str]], list[int], list[tuple[bytes, str, str]]]:
    """(wall frames, their captured wall indexes, surface frames) from *folder*, sorted by name."""
    images, idx, surfaces = [], [], []
    for f in sorted(folder.iterdir()):
        media, m = _MEDIA.get(f.suffix.lower()), _NAME.match(f.stem)
        if media is None or m is None:
            print(f"skipped {f.name}", file=sys.stderr)
            continue
        if m.group(1) is not None:
            images.append((f.read_bytes(), media))
            idx.append(int(m.group(1)))
        else:
            surfaces.append((f.read_bytes(), media, m.group(2)))
    return images, idx, surfaces


async def _dry_llm(**kw):
    if kw.get("tool_choice") == "report_surfaces":
        return LLMMessage([ToolUseBlock(name="report_surfaces", input={"projectors": 0})])
    n = sum(1 for b in kw["messages"][0]["content"] if b["type"] == "image")
    return LLMMessage([ToolUseBlock(name="report_finish", input={
        "walls": [{"image_index": i, "kind": "paint", "color": "#FFFFFF", "confidence": 0.1,
                   "wall_pattern": {"type": "none"}, "mural": {"present": False}}
                  for i in range(n)],
        "objects": [], "chairs": "none"})])


async def rerun(room: dict, folder: Path, dry: bool) -> dict:
    images, idx, surfaces = load_frames(folder)
    ids = rf.captured_wall_ids(room.get("raw") or {}, room.get("geometry") or {})
    wall_ids = [ids[i] if i < len(ids) else None for i in idx]
    ceiling_h = float(room["ceiling_h"]) if room.get("ceiling_h") is not None else None
    kw = dict(user_id="finish-rerun", room_id="finish-rerun", source="scan_frames", images=images,
              wall_ids=wall_ids, surface_images=surfaces, geometry=room.get("geometry"),
              store_image=None, scan_objects=list(room.get("objects") or []), ceiling_h=ceiling_h)
    # No daily try is charged here; a failed run's refund must not touch a real counter either.
    with patch.object(rf, "_safe_refund", lambda *a, **k: asyncio.sleep(0)):
        if dry:
            with patch.object(rf, "call_llm", _dry_llm):
                result = await rf.analyze_finish(**kw)
        else:
            result = await rf.analyze_finish(**kw)
    result["equipment"] = equipment_boxes(
        result.get("objects") or [], room.get("geometry") or {},
        merge_table_rows(list(room.get("objects") or [])), ceiling_h)
    result["_frames"] = {"wall_indexes": idx, "studio_wall_ids": wall_ids,
                         "surfaces": [k for *_, k in surfaces]}
    return result


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--room-json", type=Path, required=True)
    ap.add_argument("--frames", type=Path, required=True)
    ap.add_argument("--dry", action="store_true", help="mock model: no paid call")
    args = ap.parse_args()
    room = json.loads(args.room_json.read_text())
    result = asyncio.run(rerun(room, args.frames, args.dry))
    print(json.dumps(result, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
