#!/usr/bin/env bash
# Run on a disposable runner with no production credentials.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
scratch=$(mktemp -d)
project="hader-test-$(openssl rand -hex 6)"
export COMPOSE_PROJECT_NAME="$project"
export DJANGO_SECRET_KEY=$(openssl rand -hex 48)
export PGPASSWORD=$(openssl rand -hex 32)
export S3_PASSWORD=$(openssl rand -hex 32)
export CERT_DIR="$scratch/certs"
mkdir "$CERT_DIR"
cleanup() {
  if [[ $? != 0 ]]; then docker compose logs --tail 40 api init objects; fi
  docker compose down --volumes --remove-orphans
  rm -rf "$scratch"
}
trap cleanup EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=localhost' \
  -addext 'subjectAltName=DNS:localhost' -keyout "$CERT_DIR/tls.key" -out "$CERT_DIR/tls.crt"
docker compose up --build --detach proxy
curl --retry 30 --retry-all-errors --retry-delay 2 --cacert "$CERT_DIR/tls.crt" -fsS https://localhost:18443/health
docker compose exec -T api python manage.py makemigrations --check --dry-run
docker compose exec -T api python manage.py test native
docker compose exec -T -e DJANGO_SETTINGS_MODULE=booking.settings api python manage.py test booking
docker compose exec -T db psql -U hader -d hader_stage < capacity.sql
# Seed an actual object and row, restore into an empty database AND a separate bucket.
docker compose exec -T api python manage.py shell < recovery_fixture.py
docker compose exec -T db pg_dump -U hader -Fc hader_stage > "$scratch/database.dump"
docker compose exec -T api python -m native.archive backup /tmp/records.tar
docker compose cp api:/tmp/records.tar "$scratch/records.tar"
(cd "$scratch" && sha256sum database.dump records.tar > SHA256SUMS && sha256sum --check SHA256SUMS)
docker compose exec -T db createdb -U hader hader_restore
docker compose exec -T db pg_restore -U hader --exit-on-error --single-transaction -d hader_restore < "$scratch/database.dump"
docker compose exec -T -e RESTORE_BUCKET=hader-stage-restore-ci api python -m native.archive restore /tmp/records.tar
docker compose exec -T -e PGDATABASE=hader_restore -e S3_BUCKET=hader-stage-restore-ci -e VERIFY_RESTORE=1 api python manage.py shell < recovery_fixture.py
