#!/usr/bin/env python3
"""Fail when a source file grows past its size limit.

A file may have LIMIT lines. Files that were already longer are listed in
file_size_baseline.json and may not pass the number recorded there.

    python3 scripts/check_file_size.py            # check (CI runs this)
    python3 scripts/check_file_size.py --update   # lower the recorded numbers after a split

--update never raises a number or adds a file: do that by hand, and give the reason in the PR.
"""
import argparse
import json
import sys
from pathlib import Path
from typing import Dict, List

LIMIT = 800
# How far a recorded number may sit above the real size before it has to be lowered.
SLACK = 100

ROOT = Path(__file__).resolve().parent.parent
BASELINE_NAME = "scripts/file_size_baseline.json"
BASELINE = ROOT / BASELINE_NAME

SOURCES = (("backend/app", "*.py"), ("frontend/src", "*.ts"), ("frontend/src", "*.tsx"))
LOCALES = "frontend/src/i18n/locales/"

UPDATE_HINT = "run: python3 scripts/check_file_size.py --update"


def count_lines(path: Path) -> int:
    data = path.read_bytes()
    return data.count(b"\n") + (1 if data and not data.endswith(b"\n") else 0)


def _is_checked(name: str) -> bool:
    return not (
        name.startswith(LOCALES)
        or "/__tests__/" in name
        or name.endswith((".test.ts", ".test.tsx", ".d.ts"))
    )


def source_files(root: Path) -> Dict[str, int]:
    """Line count of every checked file, by its path relative to root."""
    sizes = {}
    for folder, pattern in SOURCES:
        for path in (root / folder).rglob(pattern):
            name = path.relative_to(root).as_posix()
            if _is_checked(name):
                sizes[name] = count_lines(path)
    return sizes


def check(sizes: Dict[str, int], baseline: Dict[str, int]) -> List[str]:
    """One message per problem; empty when everything is within its limit."""
    problems = []
    for name in sorted(set(sizes) | set(baseline)):
        size = sizes.get(name)
        allowed = baseline.get(name)
        if size is None:
            problems.append(f"{name}: file is gone, remove its entry ({UPDATE_HINT})")
        elif allowed is not None and size <= LIMIT:
            problems.append(
                f"{name}: {size} lines, now within {LIMIT}, remove its entry ({UPDATE_HINT})"
            )
        elif size > (LIMIT if allowed is None else allowed):
            problems.append(
                f"{name}: {size} lines, limit {LIMIT if allowed is None else allowed}. "
                f"Move code into another file, or raise the number in {BASELINE_NAME} "
                "and give the reason in the PR."
            )
        elif allowed is not None and allowed - size > SLACK:
            problems.append(
                f"{name}: {size} lines, but {allowed} is recorded, lower it to {size} ({UPDATE_HINT})"
            )
    return problems


def lowered(sizes: Dict[str, int], baseline: Dict[str, int]) -> Dict[str, int]:
    """The baseline cut down to today's sizes; never raises a number or adds a file."""
    return {
        name: min(allowed, sizes[name])
        for name, allowed in baseline.items()
        if sizes.get(name, 0) > LIMIT
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Check source file sizes.")
    parser.add_argument(
        "--update", action="store_true", help=f"lower the numbers in {BASELINE_NAME} first"
    )
    args = parser.parse_args()

    sizes = source_files(ROOT)
    baseline = json.loads(BASELINE.read_text(encoding="utf-8"))
    if args.update:
        baseline = lowered(sizes, baseline)
        text = json.dumps(baseline, indent=2, sort_keys=True) + "\n"
        BASELINE.write_text(text, encoding="utf-8")

    problems = check(sizes, baseline)
    if problems:
        print("File size limit:", *problems, sep="\n  ")
        return 1
    print(f"File size limit: {len(sizes)} files OK, {len(baseline)} above {LIMIT} lines.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
