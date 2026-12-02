#!/usr/bin/env bash
# Proves the newest daily dump actually restores: loads it into a throwaway postgres
# container (no network), compares row counts of the key tables with the live database,
# removes the container and appends the verdict to $BACKUP_ROOT/restore-test.log.
#
# The live database keeps changing after the dump was taken, so a small difference is
# expected. A table passes when the restored count equals the live one, or is lower by at
# most RESTORE_TOLERANCE_PCT percent (default 5). More rows in the dump than live, an empty
# restored table with a non-empty live one, or a bigger gap fails.
#
#   restore-test.sh [dump]   (default: newest andoza_*.dump in $DB_DIR)
# Exit codes: 0 pass, 1 fail, 75 already running.
set -euo pipefail

SCRIPT_NAME=restore-test
# shellcheck source=deploy/backup/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

DB_DIR="${DB_DIR:-$BACKUP_ROOT/db}"
RESTORE_TABLES="${RESTORE_TABLES:-rooms users furniture}"
RESTORE_TOLERANCE_PCT="${RESTORE_TOLERANCE_PCT:-5}"
RESULT_LOG="${RESULT_LOG:-$BACKUP_ROOT/restore-test.log}"
CT="andoza-restore-test-$$"

acquire_lock "$BACKUP_ROOT/.restore-test.lock"

dump="${1:-}"
if [ -z "$dump" ]; then
  dump="$(find "$DB_DIR" -maxdepth 1 -type f -name 'andoza_????-??-??_????.dump' | sort | tail -n 1)"
fi
[ -n "$dump" ] && [ -f "$dump" ] || die "no dump found in $DB_DIR"
log "start: $(basename "$dump") ($(human_size "$dump")) -> throwaway $PG_IMAGE container $CT"

result() { # result PASS|FAIL <details>
  printf '%s %s %s %s\n' "$(date '+%Y-%m-%d %H:%M:%S %z')" "$1" "$(basename "$dump")" "$2" >>"$RESULT_LOG"
  log "RESULT $1: $2"
}

cleanup() {
  docker rm -f "$CT" >/dev/null 2>&1 || true
  rmdir "$BACKUP_ROOT/.restore-test.lock.d" 2>/dev/null || true
}
trap cleanup EXIT

container_running "$PG_CONTAINER" || { result FAIL "live container $PG_CONTAINER not running"; exit 1; }

# The password only guards a container with no network that lives for a minute.
docker run -d --name "$CT" --network none -e POSTGRES_PASSWORD=restoretest -e POSTGRES_DB=restore \
  "$PG_IMAGE" >/dev/null
ready=0
for _ in $(seq 1 60); do
  # pg_isready over the unix socket; the entrypoint restarts postgres once after initdb,
  # so require it to answer twice in a row.
  if docker exec "$CT" pg_isready -U postgres -d restore -q 2>/dev/null; then
    sleep 1
    if docker exec "$CT" pg_isready -U postgres -d restore -q 2>/dev/null; then ready=1; break; fi
  fi
  sleep 1
done
[ "$ready" -eq 1 ] || { result FAIL "restore container did not become ready"; exit 1; }

start="$(date +%s)"
if ! docker exec -i "$CT" pg_restore -U postgres -d restore --no-owner --no-privileges --exit-on-error <"$dump" \
     2>>"$LOG_FILE"; then
  result FAIL "pg_restore failed (see $LOG_FILE)"
  exit 1
fi
log "pg_restore OK in $(( $(date +%s) - start ))s"

count() { # count <container> <user> <db> <table>
  docker exec "$1" psql -U "$2" -d "$3" -Atqc "SELECT count(*) FROM \"$4\""
}

status=PASS
details=""
for t in $RESTORE_TABLES; do
  live="$(count "$PG_CONTAINER" "$POSTGRES_USER" "$POSTGRES_DB" "$t")" || { status=FAIL; details="$details $t=live-query-failed"; continue; }
  got="$(count "$CT" postgres restore "$t")" || { status=FAIL; details="$details $t=missing-in-dump"; continue; }
  verdict=ok
  if [ "$got" -gt "$live" ]; then
    verdict=MORE-THAN-LIVE
  elif [ "$got" -lt "$live" ]; then
    if [ "$got" -eq 0 ] || [ $(( (live - got) * 100 )) -gt $(( live * RESTORE_TOLERANCE_PCT )) ]; then
      verdict=TOO-FEW
    else
      verdict="ok(-$((live - got)) since dump)"
    fi
  fi
  case "$verdict" in ok*) ;; *) status=FAIL ;; esac
  details="$details $t=$got/$live:$verdict"
  log "  $t: restored $got, live $live -> $verdict"
done

result "$status" "restored/live:${details}"
[ "$status" = PASS ] || { alert "restore test FAILED for $(basename "$dump"):${details}"; exit 1; }
