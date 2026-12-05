#!/usr/bin/env bash
# This test uses short-lived keys and a stubbed Compose command. It never starts or connects to services.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
test_root=$(mktemp -d)
trap 'rm -rf -- "$test_root"' EXIT
mkdir "$test_root/bin"
export BACKUP_DIRECTORY="$test_root/backups"
export BACKUP_RECIPIENT_CERT="$test_root/cert.pem"
export BACKUP_RECIPIENT_KEY="$test_root/key.pem"
export PATH="$test_root/bin:$PATH"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=synthetic-recovery.invalid \
    -keyout "$BACKUP_RECIPIENT_KEY" -out "$BACKUP_RECIPIENT_CERT" 2>/dev/null
cat > "$test_root/bin/docker" <<'DOCKER'
#!/usr/bin/env bash
set -eu
case "$*" in
    'compose exec -T db pg_dump --username=postgres --format=custom hader')
        printf 'Synthetic database\0\n';;
    'compose exec -T api python -m native.archive backup -')
        printf 'Synthetic archived object\0\n'
        [[ "${HADER_BACKUP_FAIL_FIXTURE:-}" != 1 ]];;
    *) exit 1;;
esac
DOCKER
chmod 700 "$test_root/bin/docker"

snapshot=$(bash backup.sh)
[[ -f "$snapshot/database.dump.cms" ]]
[[ -f "$snapshot/records.tar.cms" ]]
[[ ! -e "$snapshot/database.dump" ]]
[[ ! -e "$snapshot/records.tar" ]]
bash unlock-backup.sh "$snapshot" "$test_root/verified"
cmp "$test_root/verified/database.dump" <(printf 'Synthetic database\0\n')
cmp "$test_root/verified/records.tar" <(printf 'Synthetic archived object\0\n')

if HADER_BACKUP_FAIL_FIXTURE=1 bash backup.sh; then exit 1; fi
[[ "$(find "$BACKUP_DIRECTORY" -mindepth 1 -maxdepth 1 -type d | wc -l)" -eq 1 ]]

# Inject corruption, recomputing the unkeyed checksum so only authenticated decryption can catch it.
python3 - "$snapshot/database.dump.cms" <<'PY'
import sys
from pathlib import Path

file = Path(sys.argv[1])
data = bytearray(file.read_bytes())
data[-12] ^= 1
file.write_bytes(data)
PY
(cd "$snapshot" && sha256sum database.dump.cms records.tar.cms > SHA256SUMS)
if bash unlock-backup.sh "$snapshot" "$test_root/corrupted"; then exit 1; fi
[[ ! -e "$test_root/corrupted" ]]
[[ -z "$(find "$test_root" -name '.partial-*' -print -quit)" ]]
printf '%s\n' 'PASS encrypted backup round trip, interrupted dump, and authenticated corruption rejection'
