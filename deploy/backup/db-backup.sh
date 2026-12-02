#!/usr/bin/env bash
# Dumps the production database (pg_dump -Fc inside the postgres container, so the client
# always matches the server), checks the dump can be read back, rotates old dumps and,
# when configured, copies the dump to S3. See deploy/backup/README.md.
#
#   db-backup.sh               daily dump -> $DB_DIR, rotation 14 daily + 8 weekly + 6 monthly,
#                              touches $BACKUP_ROOT/last_ok
#   db-backup.sh --pre-deploy  dump before migrations -> $PREDEPLOY_DIR, kept PREDEPLOY_KEEP_DAYS,
#                              no S3, does not touch last_ok (the nightly job must still run)
#   db-backup.sh --rotate-only only apply the daily rotation (used by the tests)
#
# Exit codes: 0 ok, 1 dump/check failed, 2 dump ok but the S3 upload failed, 75 already running.
set -euo pipefail

MODE=daily
case "${1:-}" in
  "") ;;
  --pre-deploy) MODE=pre-deploy ;;
  --rotate-only) MODE=rotate-only ;;
  *) echo "usage: $0 [--pre-deploy|--rotate-only]" >&2; exit 64 ;;
esac

SCRIPT_NAME=db-backup
# shellcheck source=deploy/backup/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

DB_DIR="${DB_DIR:-$BACKUP_ROOT/db}"
PREDEPLOY_DIR="${PREDEPLOY_DIR:-$BACKUP_ROOT/pre-deploy}"
KEEP_DAILY="${KEEP_DAILY:-14}"      # distinct days, newest first; every dump of those days is kept
KEEP_WEEKLY="${KEEP_WEEKLY:-8}"     # newest dump of each of the last N Sundays
KEEP_MONTHLY="${KEEP_MONTHLY:-6}"   # newest dump of each of the last N 1st-of-month days
PREDEPLOY_KEEP_DAYS="${PREDEPLOY_KEEP_DAYS:-7}"

# rotate_daily: decides per file, newest first, from the date in its name (not its mtime,
# which a copy or restore would change). Files that do not match the name pattern are
# never touched.
rotate_daily() {
  local f base d prev="" ndays=0 nweek=0 nmonth=0 newday keep why kept=0 removed=0
  # Names sort chronologically, so reverse name order is newest first.
  for f in $(find "$DB_DIR" -maxdepth 1 -type f -name 'andoza_????-??-??_????.dump' | sort -r); do
    base="$(basename "$f")"
    d="${base#andoza_}"; d="${d%%_*}"
    newday=0
    if [ "$d" != "$prev" ]; then newday=1; ndays=$((ndays + 1)); prev="$d"; fi
    keep=0; why=""
    if [ "$ndays" -le "$KEEP_DAILY" ]; then keep=1; why="daily"; fi
    if [ "$newday" -eq 1 ]; then
      if [ "$nweek" -lt "$KEEP_WEEKLY" ] && [ "$(weekday "$d")" = 7 ]; then
        nweek=$((nweek + 1)); keep=1; why="${why:+$why+}weekly"
      fi
      if [ "$nmonth" -lt "$KEEP_MONTHLY" ] && [ "${d:8:2}" = 01 ]; then
        nmonth=$((nmonth + 1)); keep=1; why="${why:+$why+}monthly"
      fi
    fi
    if [ "$keep" -eq 1 ]; then
      kept=$((kept + 1))
      [ -n "${ROTATE_VERBOSE:-}" ] && log "keep   $base ($why)"
    else
      rm -f -- "$f"
      removed=$((removed + 1))
      log "remove $base"
    fi
  done
  # A dump that died half way never got its final name; drop leftovers older than a day.
  find "$DB_DIR" -maxdepth 1 -type f -name '*.dump.partial' -mtime +0 -exec rm -f -- {} + 2>/dev/null || true
  log "rotation: kept $kept, removed $removed (daily=$KEEP_DAILY weekly=$KEEP_WEEKLY monthly=$KEEP_MONTHLY)"
}

rotate_predeploy() {
  local n
  n="$(find "$PREDEPLOY_DIR" -maxdepth 1 -type f -name 'andoza_predeploy_*.dump' -mtime +"$((PREDEPLOY_KEEP_DAYS - 1))" | wc -l | tr -d ' ')"
  find "$PREDEPLOY_DIR" -maxdepth 1 -type f -name 'andoza_predeploy_*.dump' -mtime +"$((PREDEPLOY_KEEP_DAYS - 1))" -exec rm -f -- {} +
  find "$PREDEPLOY_DIR" -maxdepth 1 -type f -name '*.dump.partial' -mtime +0 -exec rm -f -- {} + 2>/dev/null || true
  log "pre-deploy rotation: removed $n dump(s) older than $PREDEPLOY_KEEP_DAYS days"
}

# take_dump <final path>: writes to <path>.partial, verifies, then renames. A failed or
# unreadable dump never gets a final name, so rotation and restore-test never pick it up.
take_dump() {
  local out="$1" tmp="$1.partial" entries tables start secs
  container_running "$PG_CONTAINER" || die "container $PG_CONTAINER is not running"
  start="$(date +%s)"
  log "pg_dump -Fc $POSTGRES_DB (user $POSTGRES_USER) from $PG_CONTAINER -> $out"
  if ! docker exec "$PG_CONTAINER" pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc >"$tmp"; then
    rm -f -- "$tmp"
    die "pg_dump failed"
  fi
  chmod 600 "$tmp"
  [ -s "$tmp" ] || { rm -f -- "$tmp"; die "pg_dump produced an empty file"; }

  # Read the archive back with pg_restore --list: catches truncated/corrupt files.
  if ! entries="$(docker exec -i "$PG_CONTAINER" pg_restore --list <"$tmp")"; then
    rm -f -- "$tmp"
    die "pg_restore --list could not read the dump"
  fi
  tables="$(printf '%s\n' "$entries" | grep -c ' TABLE DATA ' || true)"
  if [ "$tables" -eq 0 ]; then
    rm -f -- "$tmp"
    die "dump has no TABLE DATA entries"
  fi
  mv -f -- "$tmp" "$out"
  secs=$(( $(date +%s) - start ))
  log "dump OK: $(basename "$out"), $(human_size "$out"), $tables tables with data, ${secs}s"
}

case "$MODE" in
  rotate-only)
    mkdir -p "$DB_DIR"
    rotate_daily
    exit 0
    ;;
  pre-deploy)
    mkdir -p "$PREDEPLOY_DIR"
    # Own lock: a deploy that lands while the nightly dump runs must not be refused.
    acquire_lock "$BACKUP_ROOT/.db-backup-predeploy.lock"
    take_dump "$PREDEPLOY_DIR/andoza_predeploy_$(date +%Y-%m-%d_%H%M%S).dump"
    rotate_predeploy
    exit 0
    ;;
esac

mkdir -p "$DB_DIR"
acquire_lock "$BACKUP_ROOT/.db-backup.lock"
log "start (daily)"
out="$DB_DIR/andoza_$(date +%Y-%m-%d_%H%M).dump"
if [ -e "$out" ]; then
  # Two runs in the same minute: keep the first, don't overwrite it.
  die "$out already exists"
fi
take_dump "$out"
rotate_daily
touch "$BACKUP_ROOT/last_ok"
log "last_ok updated"

if s3_enabled; then
  if s3_upload "$out" "db/$(basename "$out")"; then
    touch "$BACKUP_ROOT/last_s3_ok"
    log "S3 upload OK"
  else
    alert "db backup: S3 upload FAILED for $(basename "$out") (local copy is fine)"
    exit 2
  fi
else
  log "S3 upload off (BACKUP_S3_BUCKET / BACKUP_AWS_* not set)"
fi

# The owner's off-site copy: the dump, encrypted, to Telegram (telegram-send-backup.sh).
# It only runs once the owner has set the passphrase: a dump is never sent unencrypted.
if [ "${TELEGRAM_SEND_BACKUP:-1}" != 0 ] && [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ] \
   && [ -n "${BACKUP_ENCRYPT_PASSPHRASE:-}" ]; then
  if msg="$(bash "$(dirname "${BASH_SOURCE[0]}")/telegram-send-backup.sh" "$out" 2>&1)"; then
    touch "$BACKUP_ROOT/last_tg_ok"
    log "$msg"
  else
    log "$msg"
    alert "db backup: Telegram copy FAILED for $(basename "$out") (local copy is fine): ${msg##*: }"
    exit 2
  fi
else
  log "Telegram copy off (TELEGRAM_SEND_BACKUP=0, bot not configured or BACKUP_ENCRYPT_PASSPHRASE not set)"
fi
log "done"
