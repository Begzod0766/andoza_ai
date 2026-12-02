#!/usr/bin/env bash
# Fails (exit 1) when the last good daily dump is older than MAX_AGE_HOURS (default 26) or
# missing, and - only when S3 upload is configured - when the last good upload is too.
# Run it from cron a few hours after the nightly dump. The alert channel is not chosen yet:
# set BACKUP_ALERT_CMD to a command that receives the message as its one argument
# (e.g. a Telegram bot script); until then the message goes to the log and to cron's mail.
set -euo pipefail

SCRIPT_NAME=check-fresh
# shellcheck source=deploy/backup/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

MAX_AGE_HOURS="${MAX_AGE_HOURS:-26}"
now="$(date +%s)"
problems=""

check() { # check <marker file> <label>
  local f="$1" label="$2" age
  if [ ! -f "$f" ]; then
    problems="$problems; $label: never succeeded ($f missing)"
    return
  fi
  age=$(( (now - $(file_mtime "$f")) / 3600 ))
  if [ "$age" -ge "$MAX_AGE_HOURS" ]; then
    problems="$problems; $label: last success ${age}h ago (limit ${MAX_AGE_HOURS}h)"
  else
    log "$label fresh: ${age}h old"
  fi
}

check "$BACKUP_ROOT/last_ok" "db backup"
if s3_enabled; then
  check "$BACKUP_ROOT/last_s3_ok" "db S3 upload"
fi
if [ "${TELEGRAM_SEND_BACKUP:-1}" != 0 ] && [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ] \
   && [ -n "${BACKUP_ENCRYPT_PASSPHRASE:-}" ]; then
  check "$BACKUP_ROOT/last_tg_ok" "db Telegram copy"
fi

if [ -n "$problems" ]; then
  alert "andoza backup STALE on $(hostname)${problems}"
  exit 1
fi
log "OK"
