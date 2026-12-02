#!/usr/bin/env bash
# Offline snapshot for this staging Compose project. Archive only private, immutable object keys.
set -euo pipefail
umask 077
: "${BACKUP_DIRECTORY:?Set the destination on an encrypted backup volume}"
mkdir -p "$BACKUP_DIRECTORY"
destination=$(realpath "$BACKUP_DIRECTORY")
cd "$(dirname "$0")"
partial=$(mktemp -d "$destination/.partial-XXXXXXXX")
archive="/tmp/backup-$(openssl rand -hex 8).tar"
cleanup() {
  docker compose exec -T api rm -f "$archive"
  rm -rf "$partial"
}
trap cleanup EXIT
docker compose exec -T db pg_dump -U hader -Fc hader_stage > "$partial/database.dump"
docker compose exec -T api python -m native.archive backup "$archive"
docker compose exec -T api cat "$archive" > "$partial/records.tar"
(cd "$partial" && sha256sum database.dump records.tar > SHA256SUMS)
target="$destination/$(date -u +%Y%m%dT%H%M%SZ)-$(openssl rand -hex 4)"
mv -T "$partial" "$target"
echo "$target"
