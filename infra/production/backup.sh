#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${BACKUP_DIRECTORY:?Set a backup destination}"
: "${BACKUP_RECIPIENT_CERT:?Set the offline recovery recipient public certificate}"
recipient=$(realpath -e -- "$BACKUP_RECIPIENT_CERT")
openssl x509 -in "$recipient" -checkend 0 -noout >/dev/null
mkdir -p "$BACKUP_DIRECTORY"
destination=$(realpath -- "$BACKUP_DIRECTORY")
cd "$(dirname "$0")"
partial=$(mktemp -d "$destination/.partial-XXXXXXXX")
trap 'rm -rf -- "$partial"' EXIT

seal() {
    openssl cms -encrypt -binary -stream -aes-256-gcm -outform DER \
        -recip "$recipient" -keyopt rsa_padding_mode:oaep -keyopt rsa_oaep_md:sha256 -out "$1"
}

docker compose exec -T db pg_dump --username=postgres --format=custom hader | seal "$partial/database.dump.cms"
docker compose exec -T api python -m native.archive backup - | seal "$partial/records.tar.cms"
(cd "$partial" && sha256sum database.dump.cms records.tar.cms > SHA256SUMS)
target="$destination/$(date -u +%Y%m%dT%H%M%SZ)-$(openssl rand -hex 8)"
mv -T --no-clobber -- "$partial" "$target"
[[ ! -e "$partial" ]]
printf '%s\n' "$target"
