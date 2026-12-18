"""Describe the shop's wallpapers and floors for the AI designer (spec 2026-12-18).

For every product the AI design may offer (an approved seller wallpaper in an open shop, never
the admin library's; a live laminat / parket / plitka with a 3D face) it works out the stored
description: dominant colours and tone from the picture (free), and with ``--vision`` the pattern
kind (one paid vision call per product).

A DRY RUN IS THE DEFAULT: it prints the table and writes nothing. ``--apply`` writes.
``--vision`` is paid: run it only with the owner's word. ``--no-colors`` does not even download the
pictures: the table of eligible products and what a vision pass would cost (the prod dry-run).

    cd /opt/andoza_ai
    IMAGE_TAG=<tag> IMAGE_OWNER=begzod0766 docker compose -f docker-compose.prod.yml \\
      -f docker-compose.images.yml run --rm --no-deps --pull never api \\
      python scripts/describe_shop_products.py --no-colors          # dry run, nothing paid
"""
from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services import product_description as pd  # noqa: E402

# A rough price for one vision call on a small image (≈1 300 tokens in, 20 out): gpt-4.1-mini
# ~$0.0006, gemini-2.5-flash ~$0.0005. Rounded up.
VISION_COST_USD = 0.001


async def load_rows(kind: str) -> list[tuple[str, object]]:
    """[(kind, row)] of every eligible product: "oboy" for wallpapers, the category for floors."""
    from app.database import AsyncSessionLocal

    rows: list[tuple[str, object]] = []
    async with AsyncSessionLocal() as db:
        if kind in ("oboy", "all"):
            rows += [("oboy", w) for w in (await db.execute(pd.eligible_wallpapers_query())).scalars().all()]
        if kind in ("floor", "all"):
            rows += [(m.category, m) for m in (await db.execute(pd.eligible_floors_query())).scalars().all() if pd.has_face(m)]
    return rows


def _name(row) -> str:
    return getattr(row, "name", None) or getattr(row, "name_uz", "")


def _store(row) -> str:
    store = getattr(row, "store", None)
    return store.name if store is not None else "-"


async def run(args, loader=load_rows, saver=pd.save_description, picture=pd.load_picture) -> dict:
    rows = await loader(args.kind)
    if args.only_missing:
        rows = [(k, r) for k, r in rows if getattr(r, "ai_described_at", None) is None]
    if args.limit:
        rows = rows[: args.limit]
    print("REJIM: " + ("--apply (yoziladi)" if args.apply else "dry-run (hech narsa yozilmaydi)")
          + (", --vision (PULLIK)" if args.vision else ", vision'siz") + (", ranglarsiz" if args.no_colors else ""))
    print(f"{'turi':8} {'do`kon':18} {'nomi':34} {'ranglar':26} {'ton':6} {'naqsh':10}")
    counts = {"rows": len(rows), "written": 0, "failed": 0, "vision_calls": 0, "vision_needed": 0}
    by_kind: dict[str, int] = {}
    for kind, row in rows:
        by_kind[kind] = by_kind.get(kind, 0) + 1
        needs_vision = kind not in ("laminat", "parket")
        counts["vision_needed"] += int(needs_vision)
        values: dict = {}
        if not args.no_colors:
            try:
                data = await picture(kind, row)
                if data is None:
                    raise ValueError("rasm yo'q")
                values = await pd.describe_image(data, kind, vision=args.vision)
                counts["vision_calls"] += int(args.vision and needs_vision)
            except Exception as exc:  # noqa: BLE001 — one bad picture must not stop the run
                counts["failed"] += 1
                print(f"{kind:8} {_store(row)[:18]:18} {_name(row)[:34]:34} XATO: {exc}")
                continue
        colors = values.get("ai_colors") or getattr(row, "ai_colors", None) or []
        tone = values.get("ai_tone") or getattr(row, "ai_tone", None) or "-"
        pattern = values.get("ai_pattern") or getattr(row, "ai_pattern", None) or "-"
        words = pd.color_words_uz(colors) or "-"
        print(f"{kind:8} {_store(row)[:18]:18} {_name(row)[:34]:34} {words[:26]:26} {tone:6} {pattern:10}")
        if args.apply and values:
            await saver("oboy" if kind == "oboy" else "material", row.id, values)
            counts["written"] += 1
    print("")
    print("jami: " + ", ".join(f"{k} {v}" for k, v in sorted(by_kind.items())) + f" (hammasi {counts['rows']})")
    print(f"xato: {counts['failed']}, yozildi: {counts['written']}")
    print(f"vision kerak: {counts['vision_needed']} chaqiruv ≈ ${counts['vision_needed'] * VISION_COST_USD:.2f}"
          f" (bu safar qilindi: {counts['vision_calls']})")
    if not args.apply:
        print("yozilmadi (dry-run). Yozish uchun: --apply")
    return counts


def parse_args(argv: list[str] | None = None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--apply", action="store_true", help="write (without it: a dry run)")
    ap.add_argument("--vision", action="store_true", help="PAID: read each pattern with one vision call")
    ap.add_argument("--no-colors", action="store_true", help="do not download pictures: eligible rows only")
    ap.add_argument("--kind", choices=("oboy", "floor", "all"), default="all")
    ap.add_argument("--only-missing", action="store_true", help="only products never described")
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args(argv)
    if args.no_colors and (args.apply or args.vision):
        ap.error("--no-colors bilan --apply yoki --vision bo'lmaydi")
    return args


def main(argv: list[str] | None = None) -> dict:
    return asyncio.run(run(parse_args(argv)))


if __name__ == "__main__":
    main()
