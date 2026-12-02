#!/usr/bin/env bash
# Checks db-backup.sh's rotation (14 daily + 8 weekly Sundays + 6 monthly 1st) on fake,
# empty dump files: one per day for 400 days up to Wed 2026-12-02, plus extra same-day dumps.
# Needs no docker and no database (db-backup.sh --rotate-only).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
mkdir -p "$work/db"

python3 - "$work/db" <<'PY'
import sys, datetime, pathlib
d = pathlib.Path(sys.argv[1]); end = datetime.date(2026, 12, 2)
for i in range(400):
    (d / f"andoza_{end - datetime.timedelta(days=i)}_0330.dump").touch()
# Same day, inside the daily window: both must stay.
(d / "andoza_2026-11-30_1415.dump").touch()
# Same Sunday, outside the daily window: only the newest of the day is the weekly copy.
(d / "andoza_2026-11-15_2200.dump").touch()
# Not ours: never touched.
(d / "notes.txt").touch()
PY

BACKUP_ENV_FILE=/dev/null BACKUP_ROOT="$work" bash "$here/../backup/db-backup.sh" --rotate-only 2>/dev/null
got="$(cd "$work/db" && ls | sort | tr '\n' ' ')"

want=""
# 14 most recent days (2026-11-19 .. 2026-12-02), with the extra 14:15 dump on 11-30.
for d in 19 20 21 22 23 24 25 26 27 28 29; do want="$want andoza_2026-11-${d}_0330.dump"; done
want="$want andoza_2026-11-30_0330.dump andoza_2026-11-30_1415.dump"
want="$want andoza_2026-12-01_0330.dump andoza_2026-12-02_0330.dump"
# Weekly: 8 newest Sundays = 11-29, 11-22 (already daily), 11-15 (newest of the day), 11-08,
# 11-01, 10-25, 10-18, 10-11.
want="$want andoza_2026-11-15_2200.dump andoza_2026-11-08_0330.dump andoza_2026-11-01_0330.dump"
want="$want andoza_2026-10-25_0330.dump andoza_2026-10-18_0330.dump andoza_2026-10-11_0330.dump"
# Monthly: 6 newest 1sts = 12-01 (daily), 11-01 (weekly), 10-01, 09-01, 08-01, 07-01.
want="$want andoza_2026-10-01_0330.dump andoza_2026-09-01_0330.dump"
want="$want andoza_2026-08-01_0330.dump andoza_2026-07-01_0330.dump"
want="$want notes.txt"
want="$(printf '%s\n' $want | sort | tr '\n' ' ')"

if [ "$got" != "$want" ]; then
  echo "FAIL rotation"
  echo " got:  $got"
  echo " want: $want"
  exit 1
fi

# Running it again changes nothing (idempotent).
BACKUP_ENV_FILE=/dev/null BACKUP_ROOT="$work" bash "$here/../backup/db-backup.sh" --rotate-only 2>/dev/null
again="$(cd "$work/db" && ls | sort | tr '\n' ' ')"
[ "$again" = "$want" ] || { echo "FAIL second rotation removed more"; exit 1; }
echo "OK backup rotation ($(echo "$want" | wc -w | tr -d ' ') files kept)"
