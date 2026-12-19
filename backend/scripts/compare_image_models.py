"""Compare image models for the AI design's inspiration pictures (spec 2026-12-18, «Quruvchiga qoldirilgan»).

For each of the five acceptance prompts one concept call writes three concepts (no shop: the brief
says so), then one concept per prompt — rotating safe, bold, unexpected — is drawn by each model of
its pair. Every paid call is appended to --log. Prints a markdown table; the pictures go to --out.

    python scripts/compare_image_models.py --out DIR --log FILE [--dry-run]

Run from backend/ with the keys in the environment. Paid: 5 text + 10 image calls by default.
"""
from __future__ import annotations

import argparse
import asyncio
import datetime
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

PROMPTS = [
    "yorug' va shinam yotoqxona",
    "zamonaviy minimalizm",
    "klassik, hashamatli mehmonxona",
    "jasur, kutilmagan ranglar",
    "skandinav uslubi, tabiiy yog'och",
]
ROOM_TYPES = ["yotoqxona", None, "mehmonxona", None, None]
KIND_FOR = ["safe", "bold", "unexpected", "safe", "bold"]
# (prompt indexes, model, quality): the two cheapest of each provider on prompts 1-4, one step up on 5.
PAIRS = [
    ([0, 1, 2, 3], "gpt-image-2", "low"),
    ([0, 1, 2, 3], "gemini-3.1-flash-lite-image", None),
    ([4], "gpt-image-2", "medium"),
    ([4], "gemini-3.1-flash-image", None),
]
# USD. OpenAI bills image models by tokens (pricing page 2026-12-19: text in $5/M, image out $30/M);
# Gemini per picture (1K): flash-lite-image $0.0336, flash-image $0.067.
OPENAI_TEXT_IN, OPENAI_IMAGE_OUT = 5 / 1e6, 30 / 1e6
GEMINI_PER_IMAGE = {"gemini-3.1-flash-lite-image": 0.0336, "gemini-3.1-flash-image": 0.067}
ROOM = {"area": 12.0, "width": 4.0, "depth": 3.0, "ceiling_h": 2.7, "walls": [
    {"id": w, "length": l, "openings": []} for w, l in (("A", 4.0), ("B", 3.0), ("C", 4.0), ("D", 3.0))]}


def _log(path: Path, what: str, **extra) -> None:
    with path.open("a") as fh:
        fh.write(json.dumps({"at": datetime.datetime.now().isoformat(timespec="seconds"), "what": what, **extra}) + "\n")


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--log", required=True)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    out, log_path = Path(args.out), Path(args.log)
    out.mkdir(parents=True, exist_ok=True)

    planned = len(PROMPTS) + sum(len(p) for p, _, _ in PAIRS)
    print(f"planned paid calls: {len(PROMPTS)} text + {planned - len(PROMPTS)} image = {planned}")
    if args.dry_run:
        for idx, model, quality in PAIRS:
            for i in idx:
                print(f"  {model}/{quality or '-'}: «{PROMPTS[i]}» → {KIND_FOR[i]}")
        return

    os.environ.setdefault("AI_FEATURES_ENABLED", "true")
    from app.config import settings
    settings.AI_FEATURES_ENABLED = True
    from app.services.ai_concepts import generate_concepts
    from app.services.image_gen import ImageGenError, ImageRefused, generate_image, inspiration_prompt

    concepts = []
    for prompt, room_type in zip(PROMPTS, ROOM_TYPES):
        _log(log_path, "compare.concepts", prompt=prompt)
        concepts.append(await generate_concepts(prompt, {**ROOM, "room_type": room_type}, None))
    (out / "concepts.json").write_text(json.dumps([[c.to_dict() for c in cs] for cs in concepts], ensure_ascii=False, indent=1))

    rows = []
    for idx, model, quality in PAIRS:
        for i in idx:
            concept = next(c for c in concepts[i] if c.kind == KIND_FOR[i])
            text = inspiration_prompt(concept.image_prompt, {**ROOM, "room_type": ROOM_TYPES[i]})
            meta: dict = {}
            _log(log_path, "compare.image", model=model, quality=quality, prompt=PROMPTS[i])
            name = f"p{i + 1}-{concept.kind}-{model}{'-' + quality if quality else ''}.jpg"
            try:
                data = await generate_image(text, model=model, quality=quality, meta=meta)
                (out / name).write_bytes(data)
                status = "ok"
            except (ImageRefused, ImageGenError) as exc:
                status, name = f"{type(exc).__name__}: {exc}", ""
            if model.startswith("gemini"):
                cost = GEMINI_PER_IMAGE.get(model)
            elif meta.get("output_tokens") is not None:
                cost = (meta.get("input_tokens") or 0) * OPENAI_TEXT_IN + meta["output_tokens"] * OPENAI_IMAGE_OUT
            else:
                cost = None
            rows.append({"prompt": i + 1, "kind": concept.kind, "concept": concept.name, "model": model,
                         "quality": quality, "seconds": meta.get("seconds"), "out_tokens": meta.get("output_tokens"),
                         "usd": round(cost, 4) if cost is not None else None, "status": status, "file": name})
            print(rows[-1], flush=True)
    (out / "results.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    asyncio.run(main())
