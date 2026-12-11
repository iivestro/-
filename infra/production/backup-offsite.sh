#!/usr/bin/env bash
# Require an operator-provisioned encrypted transport mount, never fall back to local storage.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
: "${HADER_OFFSITE_MOUNT:?Supply a dedicated remote mount}"
remote=$(realpath -e -- "$HADER_OFFSITE_MOUNT")
mountpoint -q -- "$remote"
case "$(findmnt --noheadings --output FSTYPE --target "$remote")" in
    nfs4|fuse.sshfs|cifs) ;;
    *) echo "Expected a dedicated network filesystem" >&2; exit 1 ;;
esac
snapshot=$(bash backup.sh)
cd "$remote"
dest=$(basename -- "$snapshot")
mkdir -- "$dest.partial"
cp -- "$snapshot/database.dump.cms" "$snapshot/records.tar.cms" "$snapshot/SHA256SUMS" "$dest.partial/"
(cd "$dest.partial" && sha256sum --check SHA256SUMS)
mv -T --no-clobber -- "$dest.partial" "$dest"
[[ ! -e "$dest.partial" ]]
printf '%s\n' "$dest"
