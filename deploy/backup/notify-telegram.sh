#!/usr/bin/env bash
# Sends one backup alert to Telegram (@andoza_backup_bot). Used as BACKUP_ALERT_CMD.
#
#   notify-telegram.sh "message text"      send it, exit 0 on success
#   notify-telegram.sh --test              send a test message
#
# Settings come from BACKUP_ENV_FILE (default /etc/andoza-backup.env, mode 600), which the
# owner writes by hand:
#   TELEGRAM_BOT_TOKEN=...     from @BotFather
#   TELEGRAM_CHAT_ID=...       from telegram-chat-id.sh
#
# The token never goes on a command line: curl reads the URL from a config on stdin, so it
# does not show up in `ps` or in the logs.
set -euo pipefail

_env_file="${BACKUP_ENV_FILE:-/etc/andoza-backup.env}"
if [ -f "$_env_file" ] && [ -r "$_env_file" ]; then
  # shellcheck disable=SC1090
  set -a; . "$_env_file"; set +a
fi

TELEGRAM_API="${TELEGRAM_API:-https://api.telegram.org}"
token="${TELEGRAM_BOT_TOKEN:-}"
chat="${TELEGRAM_CHAT_ID:-}"

[ "$#" -ge 1 ] || { echo "usage: $0 \"message\" | --test" >&2; exit 64; }
[ -n "$token" ] || { echo "notify-telegram: TELEGRAM_BOT_TOKEN is not set in $_env_file" >&2; exit 78; }
[ -n "$chat" ] || { echo "notify-telegram: TELEGRAM_CHAT_ID is not set in $_env_file" >&2; exit 78; }

host="$(hostname 2>/dev/null || echo server)"
if [ "$1" = "--test" ]; then
  text="✅ Andoza backup: test xabari ($host, $(date '+%Y-%m-%d %H:%M %z'))"
else
  text="⚠️ Andoza backup ($host): $*"
fi
# Telegram's limit is 4096 characters.
text="${text:0:4000}"

resp="$(
  printf 'url = "%s/bot%s/sendMessage"\n' "$TELEGRAM_API" "$token" |
    curl -sS --max-time 20 --retry 2 --retry-delay 3 -K - \
      --data-urlencode "chat_id=$chat" \
      --data-urlencode "text=$text" \
      --data-urlencode "disable_web_page_preview=true"
)" || { echo "notify-telegram: request failed" >&2; exit 1; }

case "$resp" in
  *'"ok":true'*) exit 0 ;;
  *) echo "notify-telegram: Telegram refused: ${resp//$token/***}" >&2; exit 1 ;;
esac
