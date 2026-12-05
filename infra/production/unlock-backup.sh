#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${BACKUP_RECIPIENT_CERT:?Set the recovery recipient public certificate}"
: "${BACKUP_RECIPIENT_KEY:?Set the offline recovery recipient private key}"
snapshot=$(realpath -e -- "${1:?Provide the encrypted snapshot directory}")
target=$(realpath -m -- "${2:?Provide a new destination on a private encrypted volume}")
parent=$(dirname -- "$target")
[[ ! -e "$target" ]]
[[ -d "$parent" ]]

# Compare a fresh manifest of the two known filenames rather than reading paths from an untrusted manifest.
(cd "$snapshot" && sha256sum database.dump.cms records.tar.cms | cmp - SHA256SUMS)
partial=$(mktemp -d "$parent/.partial-XXXXXXXX")
trap 'rm -rf -- "$partial"' EXIT
for name in database.dump records.tar; do
    openssl cms -decrypt -binary -inform DER -recip "$BACKUP_RECIPIENT_CERT" \
        -inkey "$BACKUP_RECIPIENT_KEY" -in "$snapshot/$name.cms" -out "$partial/$name"
done
(cd "$partial" && sha256sum database.dump records.tar > SHA256SUMS)
mv -T --no-clobber -- "$partial" "$target"
[[ ! -e "$partial" ]]
printf '%s\n' "$target"
