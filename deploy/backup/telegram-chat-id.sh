#!/usr/bin/env bash
# Prints the chats that wrote to the bot, so the owner can pick TELEGRAM_CHAT_ID.
# First send /start to @andoza_backup_bot (or add it to a group and write there), then:
#
#   /opt/andoza_ai/deploy/backup/telegram-chat-id.sh
#
# Reads TELEGRAM_BOT_TOKEN from BACKUP_ENV_FILE (default /etc/andoza-backup.env). The token
# is never printed and never put on a command line.
set -euo pipefail

_env_file="${BACKUP_ENV_FILE:-/etc/andoza-backup.env}"
if [ -f "$_env_file" ] && [ -r "$_env_file" ]; then
  # shellcheck disable=SC1090
  set -a; . "$_env_file"; set +a
fi
TELEGRAM_API="${TELEGRAM_API:-https://api.telegram.org}"
token="${TELEGRAM_BOT_TOKEN:-}"
[ -n "$token" ] || { echo "TELEGRAM_BOT_TOKEN is not set in $_env_file" >&2; exit 78; }

resp="$(printf 'url = "%s/bot%s/getUpdates"\n' "$TELEGRAM_API" "$token" | curl -sS --max-time 20 -K -)" \
  || { echo "request failed" >&2; exit 1; }
case "$resp" in *'"ok":true'*) ;; *) echo "Telegram refused: ${resp//$token/***}" >&2; exit 1 ;; esac

python3 - "$resp" <<'PY'
import json, sys
seen = {}
for u in json.loads(sys.argv[1]).get("result", []):
    for key in ("message", "channel_post", "my_chat_member", "edited_message"):
        chat = (u.get(key) or {}).get("chat")
        if chat:
            name = chat.get("title") or " ".join(filter(None, [chat.get("first_name"), chat.get("last_name")])) or chat.get("username") or ""
            seen[chat["id"]] = (chat.get("type", "?"), name)
if not seen:
    print("No chats yet: send /start to the bot (or write in the group it was added to) and run this again.")
for cid, (kind, name) in seen.items():
    print(f"TELEGRAM_CHAT_ID={cid}    # {kind}: {name}")
PY
