#!/usr/bin/env bash
# Copy short-lived synthetic session material without printing it.
set -euo pipefail
umask 077
destination="${1:?private destination file required}"
count="${2:-120}"
mixed="${3:-0}"
[[ ! -e "$destination" ]]
remote=$(docker compose exec -T api mktemp -d /tmp/hader-load.XXXXXXXXXX)
case "$remote" in
  /tmp/hader-load.*) suffix=${remote#/tmp/hader-load.} ;;
  *) exit 1 ;;
esac
case "$suffix" in
  ''|*[!abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789]*) exit 1 ;;
esac
cleanup() {
  docker compose exec -T api rm -rf -- "$remote" >/dev/null
}
trap cleanup EXIT
docker compose exec -T -e HADER_LOAD_OUTPUT_DIR="$remote" -e HADER_LOAD_SESSIONS="$count" \
  -e HADER_LOAD_MIXED="$mixed" -e HADER_LOAD_ENVELOPE_KEY api python manage.py shell -v 0 < load_sessions.py
# Read the encrypted envelope inside the container's tmpfs mount.
(
  set -C
  docker compose exec -T api cat -- "$remote/sessions" > "$destination"
)
chmod 600 "$destination"
[[ -s "$destination" ]]
