# shellcheck shell=bash
# Shared helpers for deploy/backup/*.sh. Sourced, never run.
#
# Every setting is an env var with a default that matches production. The scripts also
# read BACKUP_ENV_FILE (default /etc/andoza-backup.env, mode 600) if it exists, so cron
# lines stay short and the S3 key never lands in a crontab. Values in that file win over
# the environment; point BACKUP_ENV_FILE=/dev/null to ignore it.

_env_file="${BACKUP_ENV_FILE:-/etc/andoza-backup.env}"
if [ -f "$_env_file" ] && [ -r "$_env_file" ]; then
  # shellcheck disable=SC1090
  set -a; . "$_env_file"; set +a
fi

BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/andoza}"
PG_CONTAINER="${PG_CONTAINER:-andoza_ai-postgres-1}"
POSTGRES_USER="${POSTGRES_USER:-uytamir}"
POSTGRES_DB="${POSTGRES_DB:-uytamir}"
# Image for throwaway containers (restore test, reading the media volume). Same major as prod.
PG_IMAGE="${PG_IMAGE:-postgres:16-alpine}"
# Container that has boto3 (the app uses S3 for storage); S3 uploads go through it when the
# host has no `aws` CLI.
S3_HELPER_CONTAINER="${S3_HELPER_CONTAINER:-andoza_ai-api-1}"
BACKUP_S3_BUCKET="${BACKUP_S3_BUCKET:-}"
BACKUP_S3_PREFIX="${BACKUP_S3_PREFIX:-backups}"
BACKUP_AWS_REGION="${BACKUP_AWS_REGION:-}"
BACKUP_AWS_ACCESS_KEY_ID="${BACKUP_AWS_ACCESS_KEY_ID:-}"
BACKUP_AWS_SECRET_ACCESS_KEY="${BACKUP_AWS_SECRET_ACCESS_KEY:-}"
# Optional command run with the alert text as its only argument. With a Telegram bot token
# and chat id in the env file and no explicit command, alerts go to Telegram.
BACKUP_ALERT_CMD="${BACKUP_ALERT_CMD:-}"
if [ -z "$BACKUP_ALERT_CMD" ] && [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ]; then
  BACKUP_ALERT_CMD="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/notify-telegram.sh"
fi

LOG_DIR="${LOG_DIR:-$BACKUP_ROOT/logs}"
SCRIPT_NAME="${SCRIPT_NAME:-$(basename "$0" .sh)}"
LOG_FILE="${LOG_FILE:-$LOG_DIR/$SCRIPT_NAME.log}"

umask 077
mkdir -p "$BACKUP_ROOT" "$LOG_DIR"
chmod 700 "$BACKUP_ROOT" 2>/dev/null || true

log() {
  printf '%s [%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S %z')" "$SCRIPT_NAME" "$*" | tee -a "$LOG_FILE" >&2
}

die() {
  log "ERROR: $*"
  # A failed nightly dump or restore must reach a person, not only the log.
  alert "$SCRIPT_NAME FAILED: $*"
  exit 1
}

# acquire_lock <file>: one run at a time. A second run exits 75 (EX_TEMPFAIL) at once
# instead of queueing behind the first, so a stuck dump never piles up cron runs.
# The lock is held on fd 9 until the process exits (flock releases it, even on kill -9).
acquire_lock() {
  local file="$1"
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$file"
    if ! flock -n 9; then
      log "another $SCRIPT_NAME is still running (lock $file) - exiting"
      exit 75
    fi
  else
    # macOS dev machines have no flock(1). mkdir is atomic; the trap removes it on exit.
    if ! mkdir "$file.d" 2>/dev/null; then
      log "another $SCRIPT_NAME is still running (lock $file.d) - exiting"
      exit 75
    fi
    # shellcheck disable=SC2064
    trap "rmdir '$file.d' 2>/dev/null || true" EXIT
  fi
}

# file_mtime <file>: seconds since the epoch (GNU and BSD stat).
file_mtime() {
  stat -c %Y "$1" 2>/dev/null || stat -f %m "$1"
}

# weekday <YYYY-MM-DD>: 1=Monday ... 7=Sunday (GNU and BSD date).
weekday() {
  date -d "$1" +%u 2>/dev/null || date -j -f %Y-%m-%d "$1" +%u
}

human_size() {
  local bytes
  bytes="$(wc -c <"$1" | tr -d ' ')"
  if [ "$bytes" -ge 1048576 ]; then
    echo "$((bytes / 1048576)) MB ($bytes bytes)"
  else
    echo "$((bytes / 1024)) KB ($bytes bytes)"
  fi
}

container_running() {
  [ "$(docker inspect -f '{{.State.Running}}' "$1" 2>/dev/null || true)" = "true" ]
}

s3_enabled() {
  [ -n "$BACKUP_S3_BUCKET" ] && [ -n "$BACKUP_AWS_ACCESS_KEY_ID" ] && [ -n "$BACKUP_AWS_SECRET_ACCESS_KEY" ]
}

# s3_upload <local file> <key under BACKUP_S3_PREFIX>. Uses a separate, write-only key
# (BACKUP_AWS_*), never the app's own. Encrypted at rest (SSE AES256).
s3_upload() {
  local file="$1" key="$BACKUP_S3_PREFIX/$2"
  local region="${BACKUP_AWS_REGION:-us-east-1}"
  log "uploading to s3://$BACKUP_S3_BUCKET/$key"
  if command -v aws >/dev/null 2>&1; then
    AWS_ACCESS_KEY_ID="$BACKUP_AWS_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$BACKUP_AWS_SECRET_ACCESS_KEY" \
      AWS_DEFAULT_REGION="$region" \
      aws s3 cp --only-show-errors --sse AES256 "$file" "s3://$BACKUP_S3_BUCKET/$key"
  else
    container_running "$S3_HELPER_CONTAINER" ||
      { log "no aws CLI and $S3_HELPER_CONTAINER is not running - cannot upload"; return 1; }
    # The file is streamed on stdin; the key is passed by name only (-e VAR), so its value
    # never shows up in `ps` on the host.
    AWS_ACCESS_KEY_ID="$BACKUP_AWS_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$BACKUP_AWS_SECRET_ACCESS_KEY" \
      AWS_DEFAULT_REGION="$region" B_BUCKET="$BACKUP_S3_BUCKET" B_KEY="$key" \
      docker exec -i -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION \
        -e B_BUCKET -e B_KEY "$S3_HELPER_CONTAINER" python -c '
import os, sys, boto3
s3 = boto3.client("s3", aws_access_key_id=os.environ["AWS_ACCESS_KEY_ID"],
                  aws_secret_access_key=os.environ["AWS_SECRET_ACCESS_KEY"],
                  region_name=os.environ["AWS_DEFAULT_REGION"], endpoint_url=None)
s3.upload_fileobj(sys.stdin.buffer, os.environ["B_BUCKET"], os.environ["B_KEY"],
                  ExtraArgs={"ServerSideEncryption": "AES256"})
' <"$file"
  fi
}

alert() {
  log "ALERT: $*"
  if [ -n "$BACKUP_ALERT_CMD" ]; then
    # Hook for the alert channel (Telegram bot / email), not chosen yet.
    $BACKUP_ALERT_CMD "$*" || log "alert command failed"
  fi
}
