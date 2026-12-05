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
# Isolated signing credential for the browser enrollment test.
export VAPID_PRIVATE_KEY=$(python3 -c 'import base64, secrets; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("="))')
export CERT_DIR="$scratch/certs"
mkdir "$CERT_DIR"
cleanup() {
  if [[ $? != 0 ]]; then docker compose logs --tail 40 api init objects; fi
  docker compose --profile medical-scan down --volumes --remove-orphans
  rm -rf "$scratch"
}
trap cleanup EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=localhost' \
  -addext 'subjectAltName=DNS:localhost' -keyout "$CERT_DIR/tls.key" -out "$CERT_DIR/tls.crt"
docker compose up --build --detach proxy worker mail
curl --retry 30 --retry-all-errors --retry-delay 2 --cacert "$CERT_DIR/tls.crt" -fsS https://localhost:18443/ready
# Exercise the public TLS origin, secure cookies, CSRF rotation and the database-backed session.
docker compose exec -T api python manage.py shell -c 'from native.models import Account, AdminAuthenticator; assert not Account.objects.exists(); assert not AdminAuthenticator.objects.exists(); print("PASS clean migrations: no accounts or authenticators")'
origin=https://localhost:18443
client=(curl -fsS --cacert "$CERT_DIR/tls.crt" -b "$scratch/cookies" -c "$scratch/cookies")
csrf=$("${client[@]}" "$origin/v2/session" | jq -er .csrfToken)
headers=(-H "Origin: $origin" -H "X-CSRFToken: $csrf" -H 'Content-Type: application/json')
"${client[@]}" "${headers[@]}" -d '{"phone":"07700000002","password":"staging-fixture-A21","age":24,"full_name":"Synthetic Patient","governorate":"Najaf"}' "$origin/v2/patients"
"${client[@]}" "${headers[@]}" -d '{"identifier":"07700000002","password":"staging-fixture-A21"}' "$origin/v2/session" | jq -e '.role == "patient"'
"${client[@]}" "$origin/v2/medical/history" | jq -e 'has("data")'
docker compose exec -T api python manage.py shell < booking_browser_fixture.py
node ../../web/portals/emergency-browser.test.mts
# The authenticated booking-browser suite starts with fresh anonymous sessions.
# All browser contexts and curl share the same forwarded runner IP behind Nginx.
# Let the anonymous one-minute DRF budget from smoke and guest checks expire;
# keep the same throttle settings used by the deployed service.
sleep 61
node ../../web/portals/booking-browser.test.mts
docker compose exec -T api python manage.py makemigrations --check --dry-run
docker compose exec -T api python manage.py test native
docker compose exec -T api python manage.py shell < home_browser_fixture.py
node ../../web/portals/home-browser.test.mts
docker compose exec -T api python manage.py shell < offers_browser_fixture.py
node ../../web/portals/offers-browser.test.mts
# The browser suites share a loopback IP. Start this additional anonymous login
# in a fresh DRF throttle window, preserving the deployed limits.
sleep 61
docker compose exec -T api python manage.py shell < rep_admin_browser_fixture.py
node ../../web/portals/home-admin.test.mts
docker compose exec -T api python manage.py shell < notifications_browser_fixture.py
HADER_STAGE_TLS_SPKI=$(openssl x509 -in "$CERT_DIR/tls.crt" -pubkey -noout | openssl pkey -pubin -outform DER |
  openssl dgst -sha256 -binary | openssl base64 -A) node ../../web/portals/native-notifications.test.mts
docker compose exec -T api python manage.py shell < smtp_check.py
docker compose exec -T -e DJANGO_SETTINGS_MODULE=booking.settings api python manage.py test booking
# Seed an actual object and row, restore into an empty database AND a separate bucket.
docker compose exec -T api python manage.py shell < recovery_fixture.py
snapshot=$(BACKUP_DIRECTORY="$scratch/backups" bash backup.sh)
(cd "$snapshot" && sha256sum --check SHA256SUMS)
docker compose exec -T db createdb -U hader hader_restore
docker compose exec -T db pg_restore -U hader --exit-on-error --single-transaction -d hader_restore < "$snapshot/database.dump"
docker compose exec -T -e RESTORE_BUCKET=hader-stage-restore-ci api python -m native.archive restore - < "$snapshot/records.tar"
docker compose exec -T -e PGDATABASE=hader_restore -e S3_BUCKET=hader-stage-restore-ci -e VERIFY_RESTORE=1 api python manage.py shell < recovery_fixture.py
# Start with a fresh anonymous budget for the two complete mobile session flows.
sleep 61
docker compose exec -T api python manage.py shell < mobile_document_fixture.py
node ../../web/portals/mobile-django.test.mts
# Run the production scanner protocol on an internal network with shipped signatures.
docker compose --profile medical-scan up --detach scanner
docker compose --profile medical-scan run --rm -T --no-deps -e MEDICAL_CLAMAV_HOST=scanner api python manage.py shell < clamav_check.py
docker compose --profile medical-scan stop scanner
docker compose --profile medical-scan run --rm -T --no-deps -e MEDICAL_CLAMAV_HOST=scanner -e EXPECT_CLAMAV_OFFLINE=1 api python manage.py shell < clamav_check.py
# Run last in this disposable Compose project. Committed fixtures are visible to
# the API's other connections; the EXIT trap removes the project's database volume.
docker compose exec -T db psql -v ephemeral_load_test=on -U hader -d hader_stage < capacity.sql
python3 read_latency.py --ca "$CERT_DIR/tls.crt"
node ../../web/portals/public-registration.test.mts
# Anonymous browser requests share the runner IP and DRF's 12/minute budget.
# Keep signup and mailbox verification together, then let their requests expire
# before the three role logins in the booking journey. No throttles are changed.
sleep 61
node ../../web/portals/representative-browser.test.mts signup
HADER_REP_MAIL_LINK=$(docker compose exec -T api python - < representative_link.py) \
  node ../../web/portals/representative-browser.test.mts verify
sleep 61
node ../../web/portals/representative-browser.test.mts booking
# The session file is written with the restrictive umask and removed by cleanup.
docker compose exec -T api python manage.py shell -v 0 < load_sessions.py > "$scratch/load-sessions"
docker compose exec -T api python manage.py shell -v 0 -c 'from django.test import Client; from django.db import connection; from django.test.utils import CaptureQueriesContext; from native.models import Account; c=Client(HTTP_HOST="localhost", secure=True); c.force_login(Account.objects.filter(username__startswith="fixture-").first()); routes=["/v2/catalog/doctors","/v2/bookings","/v2/medical/history","/v2/notifications","/v2/queue"]; exec("for route in routes:\n with CaptureQueriesContext(connection) as q:\n  response=c.get(route, secure=True)\n print(route, response.status_code, len(q), sum(float(x[\"time\"]) for x in q.captured_queries))")'
python3 concurrent_reads.py --ca "$CERT_DIR/tls.crt" --sessions "$scratch/load-sessions"
head -16 "$scratch/load-sessions" > "$scratch/connection-sessions"
node connection-load.mts --mode tls --clients 16 --ca "$CERT_DIR/tls.crt"
node connection-load.mts --mode reuse --clients 16 --sockets 4 --sessions "$scratch/connection-sessions" --ca "$CERT_DIR/tls.crt"
docker compose exec -T -e HADER_LOAD_MIXED=1 -e HADER_LOAD_SESSIONS=4001 api python manage.py shell -v 0 \
  < load_sessions.py > "$scratch/write-sessions"
python3 concurrent_reads.py --mixed --clients 1000 1500 1501 --cycles 1 --rate 100 --ca "$CERT_DIR/tls.crt" --sessions "$scratch/write-sessions"
docker compose exec -T api python manage.py shell -v 0 -c 'from native.models import Appointment, History, Record; assert Appointment.objects.filter(clinic__doctor__username__startswith="load-clinic-").count() == 4001; assert History.objects.filter(patient__username__startswith="fixture-").count() == 4001; assert Record.objects.filter(patient__username__startswith="fixture-").count() == 4001; print("PASS mixed load persisted 4001 bookings, 4001 histories and 4001 patient attachments")'
docker compose exec -T db psql -U hader -d hader_stage -c "SELECT current_setting('max_connections') AS max_connections, count(*) AS observed_connections FROM pg_stat_activity"
docker stats --no-stream --format '{{.Name}} CPU={{.CPUPerc}} memory={{.MemUsage}}' $(docker compose ps -q --status running)

# Sustained launch target: 100 requests/sec, 60 minutes, distinct sessions per batch.
# Preserve the existing latency and zero-error gates.
docker compose exec -T -e HADER_LOAD_SESSIONS=6000 api python manage.py shell -v 0 < load_sessions.py > "$scratch/sustained-sessions"
for minute in $(seq 1 60); do
  echo "SUSTAINED LAUNCH minute=$minute"
  node connection-load.mts --mode reuse --clients 6000 --sockets 64 --rate 100 --sessions "$scratch/sustained-sessions" --ca "$CERT_DIR/tls.crt"
done

# Measure both burst sizes even when an earlier latency gate fails.
load_failed=0
for replicas in 1 2; do
  if [[ "$replicas" == 2 ]]; then
    export COMPOSE_FILE=compose.yaml:compose.split-api.yaml
    docker compose up -d --no-deps --scale api=2 api
    docker compose up -d --no-deps --force-recreate proxy
    curl --retry 30 --retry-all-errors --retry-delay 2 --cacert "$CERT_DIR/tls.crt" -fsS https://localhost:18443/ready
  fi
  echo "CAPACITY COMPARISON replicas=$replicas"
for clients in 100 250 500 1000; do
  docker compose exec -T -e HADER_LOAD_SESSIONS="$clients" api python manage.py shell -v 0 < load_sessions.py > "$scratch/burst-sessions"
  (
    while true; do
      date -u
      docker stats --no-stream --format '{{.Name}} CPU={{.CPUPerc}} memory={{.MemUsage}}' $(docker compose ps -q --status running)
      docker compose exec -T db psql -U hader -d hader_stage -c "SELECT state, wait_event_type, wait_event, count(*) FROM pg_stat_activity WHERE datname=current_database() GROUP BY 1,2,3"
      docker compose exec -T cache redis-cli INFO stats | grep -E '^(instantaneous_ops_per_sec|rejected_connections|keyspace_hits|keyspace_misses):'
      sleep 1
    done
  ) > "$scratch/load-metrics" 2>&1 &
  monitor=$!
  node connection-load.mts --mode cold --clients "$clients" --sessions "$scratch/burst-sessions" --ca "$CERT_DIR/tls.crt" || load_failed=1
  kill "$monitor" 2>/dev/null || true
  wait "$monitor" 2>/dev/null || true
  cat "$scratch/load-metrics"
  node connection-load.mts --mode reuse --clients "$clients" --sockets 32 --sessions "$scratch/burst-sessions" --ca "$CERT_DIR/tls.crt" || load_failed=1
  # Separate transport-only and paced diagnostics from the unchanged burst gate.
  node connection-load.mts --mode tls --clients "$clients" --ca "$CERT_DIR/tls.crt" || load_failed=1
  node connection-load.mts --mode reuse --clients "$clients" --sockets 32 --rate 250 --sessions "$scratch/burst-sessions" --ca "$CERT_DIR/tls.crt" || load_failed=1
done
done
exit "$load_failed"
