#!/usr/bin/env bash
# Encrypts one database dump with a passphrase and sends it to the owner's Telegram chat
# through @andoza_backup_bot. db-backup.sh calls it after the nightly dump.
#
#   telegram-send-backup.sh /var/backups/andoza/db/andoza_2026-12-03_0330.dump
#
# Needs in BACKUP_ENV_FILE (default /etc/andoza-backup.env, mode 600, written by the owner):
#   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID   (see notify-telegram.sh)
#   BACKUP_ENCRYPT_PASSPHRASE              the dump never leaves the server unencrypted
# Optional: TELEGRAM_SEND_BACKUP=0 turns the upload off.
#
# Encryption: openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt. The passphrase is read
# from the environment (-pass env:...), the bot token from a curl config on stdin, so neither
# shows up in `ps` or in a log. Decrypt (README):
#   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in X.dump.enc -out X.dump
# Telegram bots can send files up to 50 MB; a larger dump is refused here with an alert.
set -euo pipefail

_env_file="${BACKUP_ENV_FILE:-/etc/andoza-backup.env}"
if [ -f "$_env_file" ] && [ -r "$_env_file" ]; then
  # shellcheck disable=SC1090
  set -a; . "$_env_file"; set +a
fi

TELEGRAM_API="${TELEGRAM_API:-https://api.telegram.org}"
MAX_BYTES="${TELEGRAM_MAX_BYTES:-49000000}"
token="${TELEGRAM_BOT_TOKEN:-}"
chat="${TELEGRAM_CHAT_ID:-}"

[ "$#" -eq 1 ] && [ -f "$1" ] || { echo "usage: $0 <dump file>" >&2; exit 64; }
dump="$1"
[ -n "$token" ] && [ -n "$chat" ] || { echo "telegram-send-backup: TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set" >&2; exit 78; }
[ -n "${BACKUP_ENCRYPT_PASSPHRASE:-}" ] ||
  { echo "telegram-send-backup: BACKUP_ENCRYPT_PASSPHRASE is not set - refusing to send an unencrypted dump" >&2; exit 78; }

work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
chmod 700 "$work"
enc="$work/$(basename "$dump").enc"
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
  -pass env:BACKUP_ENCRYPT_PASSPHRASE -in "$dump" -out "$enc"

size="$(wc -c < "$enc" | tr -d ' ')"
if [ "$size" -gt "$MAX_BYTES" ]; then
  echo "telegram-send-backup: $(basename "$enc") is $size bytes, over Telegram's limit - not sent" >&2
  exit 3
fi

kb=$(( (size + 1023) / 1024 ))
caption="📦 $(basename "$enc") · ${kb} KB · $(hostname 2>/dev/null || echo server)
Ochish: openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in FAYL.enc -out FAYL.dump"

resp="$(
  printf 'url = "%s/bot%s/sendDocument"\n' "$TELEGRAM_API" "$token" |
    curl -sS --max-time 120 --retry 2 --retry-delay 5 -K - \
      -F "chat_id=$chat" \
      -F "caption=$caption" \
      -F "document=@$enc;type=application/octet-stream"
)" || { echo "telegram-send-backup: request failed" >&2; exit 1; }

case "$resp" in
  *'"ok":true'*) echo "telegram-send-backup: sent $(basename "$enc") ($kb KB)"; exit 0 ;;
  *) echo "telegram-send-backup: Telegram refused: ${resp//$token/***}" >&2; exit 1 ;;
esac
