#!/usr/bin/env bash
# Only run on a disposable CI runner; never accept a remote origin or production credentials.
set -euo pipefail
cd "$(dirname "$0")"
test -f ../../tests/load/isolated-k6.js || { echo "Run npm run build:load --prefix web/portals first" >&2; exit 1; }
umask 077
scratch="$(mktemp -d)"
project="hader-k6-$(openssl rand -hex 6)"
export COMPOSE_PROJECT_NAME="$project"
export CERT_DIR="$scratch/certs"
export DJANGO_SECRET_KEY="$(openssl rand -hex 48)"
export PGPASSWORD="$(openssl rand -hex 32)"
export S3_PASSWORD="$(openssl rand -hex 32)"
export VAPID_PRIVATE_KEY=""
export HADER_TALK_TO_DOCTOR_STAGING=0
export HADER_TALK_TO_DOCTOR_KEYS=""
export MEDICAL_CLAMAV_HOST=""
export HADER_MOBILE_ADMIN_ONLY=1
export HADER_NATIVE_ONBOARDING_ONLY=1
mkdir -p k6-results "$CERT_DIR"

cleanup() {
  local original_status=$? cleanup_status=0
  trap - EXIT
  set +e
  docker compose down --volumes --remove-orphans > /dev/null 2>&1 || cleanup_status=1
  local containers volumes networks
  containers="$(docker ps -aq --filter "label=com.docker.compose.project=$project")" || cleanup_status=1
  volumes="$(docker volume ls -q --filter "label=com.docker.compose.project=$project")" || cleanup_status=1
  networks="$(docker network ls -q --filter "label=com.docker.compose.project=$project")" || cleanup_status=1
  if [[ -n "$containers$volumes$networks" ]]; then cleanup_status=1; fi
  rm -rf -- "$scratch" || cleanup_status=1
  if [[ -e "$scratch" ]]; then cleanup_status=1; fi
  if [[ "$cleanup_status" = 0 ]]; then
    printf '{"isolated_resources_removed":true,"fixture_sessions_removed":true}\n' > k6-results/cleanup.json
    echo "PASS isolated k6 containers, database/storage volumes, networks and fixture sessions removed"
  else
    printf '{"isolated_resources_removed":false}\n' > k6-results/cleanup.json
    echo "ERROR isolated k6 cleanup could not be verified" >&2
    exit 1
  fi
  exit "$original_status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

jq -n --arg sha "$(git rev-parse HEAD)" '{head_sha:$sha, vus:[10,50,100], synthetic_patients:160, topology:"disposable Django / PostgreSQL / Redis on runner loopback TLS"}' > k6-results/metadata.json

openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=localhost' \
  -addext 'subjectAltName=DNS:localhost' -keyout "$CERT_DIR/tls.key" -out "$CERT_DIR/tls.crt"
sudo chgrp 101 "$CERT_DIR" "$CERT_DIR/tls.key" "$CERT_DIR/tls.crt"
chmod 0750 "$CERT_DIR"
chmod 0640 "$CERT_DIR/tls.key"
chmod 0644 "$CERT_DIR/tls.crt"

docker compose up --build --detach proxy worker mail task-worker scheduler
curl --retry 30 --retry-all-errors --retry-delay 2 --cacert "$CERT_DIR/tls.crt" \
  -fsS https://localhost:18443/ready > /dev/null
curl --cacert "$CERT_DIR/tls.crt" -fsS https://localhost:18443/health | jq -e '.service == "hader-native"'

docker compose exec -T -e HADER_K6_PREFIX="$project" api python manage.py shell -v 0 \
  < k6_fixtures.py > "$scratch/fixtures.json"
# Go's trust file is this project's CA. No insecure TLS or session logging.
export SSL_CERT_FILE="$CERT_DIR/tls.crt"
export HADER_K6_FIXTURES="$scratch/fixtures.json"
export K6_NO_USAGE_REPORT=true
k6 version
status=0
for count in 10 50 100; do
  HADER_K6_VUS="$count" k6 run --summary-export="k6-results/summary-$count.json" ../../tests/load/isolated-k6.js || status=1
done
docker compose exec -T -e HADER_K6_PREFIX="$project" -e HADER_K6_VALIDATE=1 api \
  python manage.py shell -v 0 < k6_fixtures.py > k6-results/state.json || status=1
exit "$status"
