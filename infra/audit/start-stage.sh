#!/usr/bin/env bash
# Ephemeral runner only. No production secrets, data or public ports.
set -euo pipefail
umask 077
: "${RUNNER_TEMP:?Run in isolated CI}"
export COMPOSE_PROJECT_NAME="hader-audit-$(openssl rand -hex 6)"
export DJANGO_SECRET_KEY="$(openssl rand -hex 48)"
export PGPASSWORD="$(openssl rand -hex 32)"
export S3_PASSWORD="$(openssl rand -hex 32)"
export HADER_MOBILE_ADMIN_ONLY=1 HADER_NATIVE_ONBOARDING_ONLY=1
export HADER_STAGE_HSTS_SECONDS=31536000
export CERT_DIR="$RUNNER_TEMP/hader-audit-certs"
mkdir -p "$CERT_DIR"
envfile="$RUNNER_TEMP/hader-audit.env"
for name in COMPOSE_PROJECT_NAME DJANGO_SECRET_KEY PGPASSWORD S3_PASSWORD HADER_MOBILE_ADMIN_ONLY HADER_NATIVE_ONBOARDING_ONLY HADER_STAGE_HSTS_SECONDS CERT_DIR; do
  printf '%s=%q\n' "$name" "${!name}" >> "$envfile"
done
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=localhost' \
  -addext 'subjectAltName=DNS:localhost' -keyout "$CERT_DIR/tls.key" -out "$CERT_DIR/tls.crt"
sudo chgrp 101 "$CERT_DIR" "$CERT_DIR/tls.key" "$CERT_DIR/tls.crt"
chmod 0750 "$CERT_DIR"
chmod 0640 "$CERT_DIR/tls.key" "$CERT_DIR/tls.crt"
docker compose -f infra/staging/compose.yaml up --build -d proxy
curl --retry 30 --retry-all-errors --retry-delay 2 --cacert "$CERT_DIR/tls.crt" -fsS https://localhost:18443/ready
curl --cacert "$CERT_DIR/tls.crt" -fsS https://localhost:18443/admin.html > /dev/null
curl --cacert "$CERT_DIR/tls.crt" -fsS https://localhost:18443/v2/session > /dev/null
