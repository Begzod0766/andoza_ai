#!/usr/bin/env bash
# Weekly archive of the media volume (GLBs, thumbnails, wallpapers) as tar + zstd (gzip when
# the host has no zstd). The volume is mounted read-only into a throwaway container, so the
# running app is not touched. Keeps the newest MEDIA_KEEP archives; S3 upload is optional.
#
# Exit codes: 0 ok, 1 failed, 2 archive ok but the S3 upload failed, 75 already running.
set -euo pipefail

SCRIPT_NAME=media-backup
# shellcheck source=deploy/backup/lib.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

MEDIA_VOLUME="${MEDIA_VOLUME:-andoza_ai_media_data}"
MEDIA_DIR="${MEDIA_DIR:-$BACKUP_ROOT/media}"
MEDIA_KEEP="${MEDIA_KEEP:-4}"

mkdir -p "$MEDIA_DIR"
acquire_lock "$BACKUP_ROOT/.media-backup.lock"
log "start: volume $MEDIA_VOLUME"

docker volume inspect "$MEDIA_VOLUME" >/dev/null 2>&1 || die "docker volume $MEDIA_VOLUME not found"

if command -v zstd >/dev/null 2>&1; then
  ext=tar.zst; compress() { zstd -q -T0 -3; }; check() { zstd -q -t "$1"; }; list() { zstd -dc "$1" | tar -tf -; }
else
  ext=tar.gz; compress() { gzip -6; }; check() { gzip -t "$1"; }; list() { gzip -dc "$1" | tar -tf -; }
fi

out="$MEDIA_DIR/media_$(date +%Y-%m-%d_%H%M).$ext"
tmp="$out.partial"
start="$(date +%s)"
if ! docker run --rm --network none -v "$MEDIA_VOLUME:/data:ro" --entrypoint tar "$PG_IMAGE" \
      -C /data -cf - . | compress >"$tmp"; then
  rm -f -- "$tmp"
  die "tar of $MEDIA_VOLUME failed"
fi
chmod 600 "$tmp"
check "$tmp" || { rm -f -- "$tmp"; die "archive failed its integrity check"; }
nfiles="$(list "$tmp" | grep -vc '/$' || true)"
mv -f -- "$tmp" "$out"
log "archive OK: $(basename "$out"), $(human_size "$out"), $nfiles files, $(( $(date +%s) - start ))s"

# Rotation: newest MEDIA_KEEP by name (names sort chronologically).
removed=0
for f in $(find "$MEDIA_DIR" -maxdepth 1 -type f -name 'media_????-??-??_????.tar.*' ! -name '*.partial' | sort -r | tail -n +"$((MEDIA_KEEP + 1))"); do
  rm -f -- "$f"; removed=$((removed + 1)); log "remove $(basename "$f")"
done
find "$MEDIA_DIR" -maxdepth 1 -type f -name '*.partial' -mtime +0 -exec rm -f -- {} + 2>/dev/null || true
log "rotation: keep $MEDIA_KEEP, removed $removed"
touch "$BACKUP_ROOT/last_media_ok"

if s3_enabled; then
  if s3_upload "$out" "media/$(basename "$out")"; then
    log "S3 upload OK"
  else
    alert "media backup: S3 upload FAILED for $(basename "$out") (local copy is fine)"
    exit 2
  fi
else
  log "S3 upload off (BACKUP_S3_BUCKET / BACKUP_AWS_* not set)"
fi
log "done"
