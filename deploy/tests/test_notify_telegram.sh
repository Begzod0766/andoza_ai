#!/usr/bin/env bash
# Checks notify-telegram.sh and the alert wiring with a fake curl: the message reaches
# sendMessage with the right chat id, the token never appears on curl's command line,
# a refused request fails, and lib.sh's die()/alert() call Telegram when it is configured.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin"
TOKEN="123456:TEST-token-never-shown"

cat > "$work/bin/curl" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$@" > "$FAKE_DIR/argv"
cat > "$FAKE_DIR/config"
echo "${FAKE_RESPONSE:-{\"ok\":true,\"result\":{}}}"
SH
chmod +x "$work/bin/curl"

printf 'TELEGRAM_BOT_TOKEN=%s\nTELEGRAM_CHAT_ID=-1001234\n' "$TOKEN" > "$work/env"
export PATH="$work/bin:$PATH" FAKE_DIR="$work" BACKUP_ENV_FILE="$work/env"
fail() { echo "FAIL: $*" >&2; exit 1; }

# 1. A message goes to sendMessage for the configured chat.
bash "$here/../backup/notify-telegram.sh" "dump yiqildi" || fail "send returned non-zero"
grep -q "/bot$TOKEN/sendMessage" "$work/config" || fail "URL with token not passed via config"
grep -q 'chat_id=-1001234' "$work/argv" || fail "chat id missing"
grep -q 'dump yiqildi' "$work/argv" || fail "message text missing"
! grep -q "$TOKEN" "$work/argv" || fail "token leaked onto curl's command line"

# 2. --test sends a test message.
bash "$here/../backup/notify-telegram.sh" --test || fail "--test returned non-zero"
grep -q 'test xabari' "$work/argv" || fail "--test text missing"

# 3. A refused request fails and does not print the token.
if out="$(FAKE_RESPONSE='{"ok":false,"description":"chat not found 123456:TEST-token-never-shown"}' \
  bash "$here/../backup/notify-telegram.sh" "x" 2>&1)"; then fail "refused request returned 0"; fi
! grep -q "$TOKEN" <<<"$out" || fail "token printed in the error"

# 4. Missing settings fail clearly.
printf 'TELEGRAM_BOT_TOKEN=%s\n' "$TOKEN" > "$work/env-nochat"
if BACKUP_ENV_FILE="$work/env-nochat" bash "$here/../backup/notify-telegram.sh" "x" 2>/dev/null; then
  fail "missing chat id returned 0"; fi

# 5. lib.sh: with Telegram configured, die() alerts through notify-telegram.sh.
rm -f "$work/argv"
BACKUP_ROOT="$work/root" SCRIPT_NAME=unit bash -c '
  set -euo pipefail
  . "'"$here"'/../backup/lib.sh"
  die "pg_dump exited 1"
' 2>/dev/null && fail "die returned 0"
grep -q 'unit FAILED: pg_dump exited 1' "$work/argv" || fail "die did not alert via Telegram"

# 6. Without Telegram settings, die() only logs.
rm -f "$work/argv"
BACKUP_ENV_FILE=/dev/null BACKUP_ROOT="$work/root2" SCRIPT_NAME=unit bash -c '
  set -euo pipefail
  . "'"$here"'/../backup/lib.sh"
  die "nothing configured"
' 2>/dev/null && fail "die returned 0"
[ ! -e "$work/argv" ] || fail "alert sent without settings"

echo "notify-telegram: all checks passed"
