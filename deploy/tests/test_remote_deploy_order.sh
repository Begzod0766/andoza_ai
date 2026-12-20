#!/usr/bin/env bash
# Runs the whole remote-deploy.sh against stand-in `docker`, `git` and `uname`, and checks
# its order and exit codes: the database and the api /health are awaited (bounded, no blind
# sleep), migrations run before any seed, a failed CRITICAL seed (catalog / norms / estimate
# products) still lets the rest run but ends the deploy with exit 1, a failed optional seed
# does not, and an api that never gets healthy stops the deploy before seeding.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/app"

cat > "$work/bin/docker" <<'STUB'
#!/usr/bin/env bash
echo "docker $*" >> "$CALLS"
case "$*" in
  "inspect "*) echo false; exit 0 ;;  # no running postgres: the pre-deploy dump is skipped
  *"exec -T api python -c "*)         # the /health probe: fails HEALTH_FAILS times, then answers
    n=$(cat "$HEALTH_COUNT" 2>/dev/null || echo 0); echo $((n + 1)) > "$HEALTH_COUNT"
    [ "$HEALTH_FAILS" = never ] && exit 1
    [ "$n" -ge "$HEALTH_FAILS" ] && exit 0 || exit 1 ;;
  *"exec -T api python -m $FAIL_SEED") exit 3 ;;
esac
exit 0
STUB
printf '#!/usr/bin/env bash\nexit 0\n' > "$work/bin/git"
printf '#!/usr/bin/env bash\necho x86_64\n' > "$work/bin/uname"
chmod +x "$work/bin/"*

run() { # run <FAIL_SEED> <HEALTH_FAILS>; sets rc and leaves the calls in $work/calls
  : > "$work/calls"; rm -f "$work/health"
  rc=0
  PATH="$work/bin:$PATH" CALLS="$work/calls" HEALTH_COUNT="$work/health" \
    FAIL_SEED="$1" HEALTH_FAILS="$2" API_WAIT_SECS=2 PG_WAIT_SECS=2 \
    APP_DIR="$work/app" IMAGE_TAG=abc IMAGE_OWNER=me \
    bash "$here/../remote-deploy.sh" > "$work/out" 2>&1 || rc=$?
}
line_of() { grep -n -F -- "$1" "$work/calls" | head -1 | cut -d: -f1; }
fail() { echo "FAIL: $*"; echo "--- output:"; cat "$work/out"; exit 1; }

# 1. Healthy deploy (api answers on the 3rd probe): exit 0, in order.
run none 2
[ "$rc" -eq 0 ] || fail "healthy deploy exited $rc"
pg=$(line_of "exec -T postgres sh -c pg_isready"); h=$(line_of "exec -T api python -c")
mig=$(line_of "exec -T api alembic upgrade head"); cat_=$(line_of "python -m app.seed_catalog")
[ -n "$pg" ] && [ -n "$h" ] && [ -n "$mig" ] && [ -n "$cat_" ] || fail "a step is missing"
[ "$pg" -lt "$h" ] && [ "$h" -lt "$mig" ] && [ "$mig" -lt "$cat_" ] ||
  fail "order should be pg_isready < /health < alembic < seed_catalog (got $pg $h $mig $cat_)"
[ "$(cat "$work/health")" -eq 3 ] || fail "expected 3 /health probes, got $(cat "$work/health")"

# 2. A critical seed fails: the later seeds still run, then exit 1 with a banner.
run app.seed_norms 0
[ "$rc" -eq 1 ] || fail "critical seed failure should exit 1, got $rc"
[ -n "$(line_of "python -m app.seed_cc_by_models")" ] || fail "seeds after a failed one did not run"
grep -q "DEPLOY FAILED: a critical seed" "$work/out" || fail "no critical-seed banner"

# 3. An optional seed fails: reported, but exit 0.
run app.seed_cc0_models 0
[ "$rc" -eq 0 ] || fail "optional seed failure should exit 0, got $rc"
grep -q "SOME SEED STEPS FAILED" "$work/out" || fail "optional seed failure not reported"

# 4. The api never becomes healthy: stop with exit 1, its logs printed, nothing seeded.
run none never
[ "$rc" -eq 1 ] || fail "unhealthy api should exit 1, got $rc"
[ -z "$(line_of "python -m app.seed_")" ] || fail "seeded although the api never became healthy"
[ -n "$(line_of "logs --tail 60 api")" ] || fail "api logs not printed on timeout"

echo "remote-deploy order: OK"
