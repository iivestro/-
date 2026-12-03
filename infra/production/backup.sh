#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${BACKUP_DIRECTORY:?Set an encrypted backup destination}"
mkdir -p "$BACKUP_DIRECTORY"
destination=$(realpath "$BACKUP_DIRECTORY")
cd "$(dirname "$0")"
partial=$(mktemp -d "$destination/.partial-XXXXXXXX")
trap 'rm -rf "$partial"' EXIT
docker compose exec -T db pg_dump --username=postgres --format=custom hader > "$partial/database.dump"
docker compose exec -T api python -m native.archive backup - > "$partial/records.tar"
(cd "$partial" && sha256sum database.dump records.tar > SHA256SUMS)
target="$destination/$(date -u +%Y%m%dT%H%M%SZ)-$(openssl rand -hex 4)"
mv -T "$partial" "$target"
echo "$target"
