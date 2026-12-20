#!/usr/bin/env bash
# Runs ON THE SERVER. Invoked by the GitHub Actions deploy workflow (and can be
# run by hand). Pulls the latest master and starts the production stack from
# the images CI built (IMAGE_TAG), or builds them here when run by hand.
#
# backend/.env and frontend/.env are gitignored, so `git reset --hard` leaves
# them untouched — they live only on the server.
set -euo pipefail

# THE STDIN TRAP — read this before adding any `docker compose exec` below.
#
# `docker compose exec` (even with -T) reads STDIN and streams it into the
# container until EOF. This script used to be invoked as
#   ssh host "APP_DIR=... bash -s" < deploy/remote-deploy.sh
# so STDIN *was the rest of this file*. The first exec therefore swallowed
# every line after itself and bash simply ran out of script — silently, and
# with exit 0. Deploys "succeeded" for months while seed_partners, seed_norms,
# the materials cache flush, `docker image prune` and the closing failure
# summary never ran once (that is why `norms` sat empty in production).
#
# Two guards, so that the next person cannot reintroduce this just by adding
# another command:
#   1. refuse to run at all when piped into bash, and
#   2. point STDIN at /dev/null for the whole script, so every command —
#      including ones added later — gets EOF instead of the deploy's own text.
# The workflow now scp's this file over and runs it as a file with ssh -n
# (see .github/workflows/deploy.yml); keep it that way.
if [ ! -f "${BASH_SOURCE[0]:-}" ]; then
  echo "!! remote-deploy.sh must be run as a FILE (bash /path/to/remote-deploy.sh)," >&2
  echo "!! never piped into bash (bash -s < ...): 'docker compose exec' would eat" >&2
  echo "!! the rest of this script as its stdin and silently truncate the deploy." >&2
  exit 1
fi
exec </dev/null

# DRY_RUN=1: print every git/docker command instead of running it, and treat each
# one as succeeded — to read the whole sequence (and check the script's own logic)
# on any machine, e.g.  DRY_RUN=1 APP_DIR=. bash deploy/remote-deploy.sh
# Shell functions shadow the real binaries for the rest of the script.
if [ "${DRY_RUN:-0}" = 1 ]; then
  echo "== DRY RUN: nothing below is executed, only printed =="
  git() { echo "[dry-run] git $*"; }
  docker() { echo "[dry-run] docker $*"; }
  sleep() { :; }
fi

APP_DIR="${APP_DIR:-/opt/andoza_ai}"
COMPOSE_FILE="docker-compose.prod.yml"
# Set by the deploy workflow: the commit whose images it built and pushed to
# ghcr.io. Empty when this script is run by hand — then it builds here.
IMAGE_TAG="${IMAGE_TAG:-}"

cd "$APP_DIR"

echo "==> Fetching latest master"
git fetch --all --prune
# The commit the images were built from, so compose files and seeds match them.
git reset --hard "${IMAGE_TAG:-origin/master}"

# Dump the database BEFORE anything new starts: the api runs `alembic upgrade head` on boot,
# so this is the last moment the old schema can be saved. Kept 7 days in
# /var/backups/andoza/pre-deploy (deploy/backup/README.md). A failed dump STOPS the deploy,
# with the old containers still serving — a migration we cannot roll back is worse than a
# delayed deploy. PREDEPLOY_BACKUP=warn continues anyway (emergency only), =off skips it.
# No postgres container yet (first deploy on a fresh server) = nothing to save, continue.
predeploy_backup() {
  local mode="${PREDEPLOY_BACKUP:-on}" pg="${PG_CONTAINER:-andoza_ai-postgres-1}"
  if [ "${DRY_RUN:-0}" = 1 ]; then echo "[dry-run] bash deploy/backup/db-backup.sh --pre-deploy"; return 0; fi
  if [ "$mode" = off ]; then echo "!! pre-deploy backup skipped (PREDEPLOY_BACKUP=off)"; return 0; fi
  if [ "$(docker inspect -f '{{.State.Running}}' "$pg" 2>/dev/null || true)" != "true" ]; then
    echo "!! $pg is not running - no database to back up, continuing"
    return 0
  fi
  echo "==> Pre-deploy database backup"
  if bash deploy/backup/db-backup.sh --pre-deploy; then return 0; fi
  if [ "$mode" = warn ]; then
    echo "!!!! PRE-DEPLOY BACKUP FAILED - continuing because PREDEPLOY_BACKUP=warn"
    return 0
  fi
  echo "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
  echo "!! PRE-DEPLOY BACKUP FAILED - deploy stopped, containers untouched."
  echo "!! The old containers are still serving. Fix the dump, or re-run"
  echo "!! with PREDEPLOY_BACKUP=warn to deploy without it."
  echo "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
  return 1
}
predeploy_backup

# The images are built on GitHub's x86_64 runners; anything else builds here.
if [ -n "$IMAGE_TAG" ] && [ "$(uname -m)" = "x86_64" ]; then
  echo "==> Pulling pre-built images (${IMAGE_TAG})"
  export IMAGE_TAG
  # A failed pull stops here with the old containers still serving.
  docker compose -f "$COMPOSE_FILE" -f docker-compose.images.yml \
    pull api worker styles-worker converter beat frontend
  echo "==> Starting containers"
  docker compose -f "$COMPOSE_FILE" -f docker-compose.images.yml up -d --no-build
else
  if [ -n "$IMAGE_TAG" ]; then
    echo "!! $(uname -m) server: the pre-built images are x86_64 — building here instead"
  fi
  echo "==> Building & starting containers"
  docker compose -f "$COMPOSE_FILE" up -d --build
fi

# A failed seed never stops the rollout halfway — the new containers are already
# serving, and the remaining seeds still run — but it must be impossible to miss.
# CRITICAL seeds (run_seed ... critical) are the ones the estimate cannot price
# without: the stores/materials catalog, the smeta norms and the estimate shop
# products. If one of those fails, every other step still runs and then the
# script exits 1, so the Actions run goes RED. The rest (partner stores, demo
# stores, CC0 / CC BY studio models) only add catalogue extras; their failure is
# reported in the closing banner but the run stays green.
# The old `|| echo "!! ... (non-fatal)"` one-liner was neither loud nor
# summarised, which is part of why "norms were never seeded at all" went
# unnoticed for as long as it did. Failures are collected here and re-printed
# as a banner at the very end, where a human actually looks.
# Newline-delimited rather than an array: `set -u` makes an empty array's
# ${#arr[@]} an unbound-variable error on older bash, and this script has to
# survive whatever bash the server happens to ship.
SEED_FAILURES=""
CRITICAL_SEED_FAILURES=""

# Removes all but the newest KEEP_IMAGES (default 4) tags of the backend and frontend images,
# never the IMAGE_TAG just deployed. Tested by deploy/tests/test_prune_old_images.sh.
prune_old_images() {
  local keep="${KEEP_IMAGES:-4}" repo tag
  for repo in "ghcr.io/${IMAGE_OWNER}/andoza_ai-backend" "ghcr.io/${IMAGE_OWNER}/andoza_ai-frontend"; do
    docker images "$repo" --format '{{.CreatedAt}}\t{{.Tag}}' | sort -r | tail -n +"$((keep + 1))" | cut -f2 |
      while IFS= read -r tag; do
        if [ -z "$tag" ] || [ "$tag" = "$IMAGE_TAG" ]; then continue; fi
        docker image rm "$repo:$tag" >/dev/null 2>&1 || echo "   kept $repo:$tag (in use)"
      done
  done
}

run_seed() {
  # run_seed <module> <human label> [critical]
  local module="$1" label="$2" critical="${3:-}" rc=0
  echo "--> Seeding ${label} (python -m ${module})"
  docker compose -f "$COMPOSE_FILE" exec -T api python -m "$module" || rc=$?
  if [ "$rc" -eq 0 ]; then
    echo "--> ${label}: OK"
    return 0
  fi
  echo "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
  echo "!! SEED FAILED: ${label} (python -m ${module}) exited ${rc}"
  echo "!! The deploy continues, but this seed did NOT run. See above."
  echo "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
  SEED_FAILURES="${SEED_FAILURES}${label} (python -m ${module}, exit ${rc})\n"
  if [ "$critical" = critical ]; then
    CRITICAL_SEED_FAILURES="${CRITICAL_SEED_FAILURES}${label}\n"
  fi
}

# Bounded readiness waits — these replace the old blind `sleep 10`, which neither
# knew whether the api had finished `alembic upgrade head` nor noticed when it
# never came up (the seeds then failed one by one and the deploy stayed green).
# Each polls about once a second until its time limit and, on timeout, prints the service's
# last log lines and stops the deploy (exit 1): seeding into a database that is
# not there, or past a migration that did not finish, does nothing useful.
wait_for() {
  # wait_for <label> <seconds> <service> <command...>  (command runs inside the service)
  local label="$1" limit="$2" service="$3" start=$SECONDS
  shift 3
  echo "--> Waiting for ${label} (up to ${limit}s)"
  until docker compose -f "$COMPOSE_FILE" exec -T "$service" "$@" >/dev/null 2>&1; do
    if [ $((SECONDS - start)) -ge "$limit" ]; then
      echo "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
      echo "!! ${label} NOT READY after ${limit}s - deploy stopped (nothing seeded)."
      echo "!! Last log lines of ${service}:"
      docker compose -f "$COMPOSE_FILE" logs --tail 60 "$service" || true
      echo "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
      exit 1
    fi
    sleep 1
  done
  echo "--> ${label}: ready after $((SECONDS - start))s"
}

echo "==> Waiting for the database and the api"
# pg_isready with the container's own POSTGRES_USER/POSTGRES_DB (expanded in there).
# shellcheck disable=SC2016
wait_for "postgres (pg_isready)" "${PG_WAIT_SECS:-60}" postgres \
  sh -c 'pg_isready -q -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
# The api's command is `alembic upgrade head && uvicorn ...`, so /health answers only
# once the migrations on boot have finished. Generous limit: a big migration is slow.
wait_for "api /health (migrations on boot done)" "${API_WAIT_SECS:-240}" api \
  python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3)"

echo "==> Migrations (must be at head before any seed)"
# A no-op after the boot run above, but it makes the order explicit and checked:
# migrate first, then seed. If the schema is not at head, stop here, unseeded.
if ! docker compose -f "$COMPOSE_FILE" exec -T api alembic upgrade head; then
  echo "!! alembic upgrade head FAILED - deploy stopped before seeding."
  exit 1
fi

echo "==> Seeding (idempotent) + clearing materials cache"
# Two separate real catalogs, seeded months apart and both live: this one is
# Qurilish Bozori / Stroy Master / Leroy Merlin Tashkent (+ dealer offers)...
run_seed app.seed_catalog "stores/materials catalog" critical
# ...and this one is Hamkor Qurilish / Unitile Toshkent / LaminatShop, which
# used to be seeded only by hand — so app/seeds.py was edit-it-and-nothing-
# happens. Both seeders insert only what is missing, keyed on store name /
# (name_uz, store_id), and neither touches the other's rows. Neither seeds
# ustalar any more (QA #6): the ten they did were made up, with phone numbers
# that may be real people's. app.remove_demo_ustalar took them out once.
run_seed app.seed_partners "partner stores/materials"
# Norms are what every smeta line prices against; without them the engine
# silently falls back to hardcoded constants and flags every line approximate.
# Deliberately NOT folded into `app.seeds` with the catalog above: that runs
# both in one transaction, so a bad material row would take the norms with
# it — see app/seed_norms.py for the full reasoning.
run_seed app.seed_norms "smeta norms" critical
# Shop products the estimate prices its own lines from (plaster, primer, putty, skirting,
# cable, ceiling board/profile/LED strip, light fittings), with what one pack holds. After
# the catalog seeders so their stores exist; a bad row here cannot take the others down.
run_seed app.seed_estimate_catalog "estimate shop products" critical
# Real Tashkent stores with products and photos from their public sites, for the
# presentation, before any contract (stores.is_demo). Runs only with DEMO_STORES on
# (docker-compose.prod.yml) and only once: an existing demo store, or an earlier
# `python -m app.seed_demo_stores --remove`, makes it a no-op.
run_seed app.seed_demo_stores "demo stores (presentation)"
# Free CC0 (Poly Haven) 3-D models for the studio catalog, once per catalog version
# (seed_markers cc0_models_v<N>); uploads its GLBs and pictures to storage itself.
run_seed app.seed_cc0_models "CC0 studio models"
# Sketchfab CC BY 4.0 models, the same way (seed_markers cc_by_models_v<N>). Each row carries its
# author credit (furniture.attribution), shown on the public /mualliflar page.
run_seed app.seed_cc_by_models "CC BY studio models"
# The /materials response is cached 10 min; drop those keys so freshly seeded
# rows appear immediately.
docker compose -f "$COMPOSE_FILE" exec -T redis sh -c "redis-cli --scan --pattern 'materials:*' | xargs -r redis-cli DEL" || true

echo "==> Pruning dangling images"
docker image prune -f

# Every deploy pulls a new backend (1-2 GB) and frontend image tagged by its commit; `image prune`
# only takes untagged ones, so on 2026-11-15 228 old tags filled 63 GB. Keep the newest
# KEEP_IMAGES of each (the deployed one always), enough to roll back by hand; the registry keeps
# them all. Never fatal: a tag still in use is simply skipped.
if [ -n "$IMAGE_TAG" ] && [ -n "${IMAGE_OWNER:-}" ]; then
  echo "==> Removing old andoza_ai images (keeping the newest ${KEEP_IMAGES:-4})"
  prune_old_images || echo "!! removing old images failed (non-fatal)"
  # Build cache older than a week (images are built on GitHub; this only gathers from hand builds).
  docker builder prune -f --filter "until=168h" >/dev/null 2>&1 || true
fi

echo "==> Deployed. Running containers:"
docker compose -f "$COMPOSE_FILE" ps

if [ -n "$SEED_FAILURES" ]; then
  echo
  echo "################################################################"
  echo "# THE NEW BUILD IS LIVE, BUT SOME SEED STEPS FAILED:"
  printf "%b" "$SEED_FAILURES" | while IFS= read -r failure; do
    [ -n "$failure" ] && echo "#   - ${failure}" || true
  done
  echo "# The site is up on the new build, but the database was not"
  echo "# fully seeded. Re-run the failing seed by hand:"
  echo "#   docker compose -f ${COMPOSE_FILE} exec -T api python -m <module>"
  echo "################################################################"
fi

if [ -n "$CRITICAL_SEED_FAILURES" ]; then
  echo
  echo "################################################################"
  echo "# DEPLOY FAILED: a critical seed did not run (estimates are priced"
  echo "# from these rows), so this run ends red:"
  printf "%b" "$CRITICAL_SEED_FAILURES" | while IFS= read -r failure; do
    [ -n "$failure" ] && echo "#   - ${failure}" || true
  done
  echo "################################################################"
  exit 1
fi
