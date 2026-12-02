#!/usr/bin/env bash
# Checks telegram-send-backup.sh with a fake curl: the dump is sent encrypted (and decrypts
# back to the original with the passphrase), the token and passphrase never reach curl's or
# openssl's command line, no passphrase = nothing sent, and an oversized file is refused.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="$here/../backup/telegram-send-backup.sh"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin"
TOKEN="123456:TEST-token-never-shown"
PASS="test passphrase 42"

cat > "$work/bin/curl" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$@" > "$FAKE_DIR/argv"
cat > "$FAKE_DIR/config"
for a in "$@"; do case "$a" in document=@*) f="${a#document=@}"; cp "${f%%;*}" "$FAKE_DIR/sent.enc";; esac; done
echo "${FAKE_RESPONSE:-{\"ok\":true,\"result\":{}}}"
SH
chmod +x "$work/bin/curl"
printf 'pg dump bytes %s\n' "$(date +%s)" > "$work/andoza_2026-12-03_0330.dump"

printf 'TELEGRAM_BOT_TOKEN=%s\nTELEGRAM_CHAT_ID=555\nBACKUP_ENCRYPT_PASSPHRASE="%s"\n' "$TOKEN" "$PASS" > "$work/env"
export PATH="$work/bin:$PATH" FAKE_DIR="$work" BACKUP_ENV_FILE="$work/env"
fail() { echo "FAIL: $*" >&2; exit 1; }

# 1. Sent, encrypted, decrypts back with the passphrase.
bash "$script" "$work/andoza_2026-12-03_0330.dump" >/dev/null || fail "send returned non-zero"
grep -q "/bot$TOKEN/sendDocument" "$work/config" || fail "sendDocument URL not passed via config"
grep -q 'chat_id=555' "$work/argv" || fail "chat id missing"
! grep -q "$TOKEN" "$work/argv" || fail "token on curl's command line"
! grep -q "$PASS" "$work/argv" || fail "passphrase on curl's command line"
! cmp -s "$work/sent.enc" "$work/andoza_2026-12-03_0330.dump" || fail "file sent unencrypted"
BACKUP_ENCRYPT_PASSPHRASE="$PASS" openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -pass env:BACKUP_ENCRYPT_PASSPHRASE -in "$work/sent.enc" -out "$work/back.dump"
cmp -s "$work/back.dump" "$work/andoza_2026-12-03_0330.dump" || fail "decrypted copy differs"

# 2. No passphrase: refuse, send nothing.
rm -f "$work/argv"
printf 'TELEGRAM_BOT_TOKEN=%s\nTELEGRAM_CHAT_ID=555\n' "$TOKEN" > "$work/env-nopass"
if BACKUP_ENV_FILE="$work/env-nopass" bash "$script" "$work/andoza_2026-12-03_0330.dump" 2>/dev/null; then
  fail "sent without a passphrase"; fi
[ ! -e "$work/argv" ] || fail "curl called without a passphrase"

# 3. Over the size limit: refuse.
rm -f "$work/argv"
if TELEGRAM_MAX_BYTES=10 bash "$script" "$work/andoza_2026-12-03_0330.dump" 2>/dev/null; then
  fail "oversized file returned 0"; fi
[ ! -e "$work/argv" ] || fail "oversized file was sent"

# 4. Telegram refuses: non-zero, token hidden.
if out="$(FAKE_RESPONSE='{"ok":false,"description":"bad 123456:TEST-token-never-shown"}' \
  bash "$script" "$work/andoza_2026-12-03_0330.dump" 2>&1)"; then fail "refused send returned 0"; fi
! grep -q "$TOKEN" <<<"$out" || fail "token printed in the error"

echo "telegram-send-backup: all checks passed"
