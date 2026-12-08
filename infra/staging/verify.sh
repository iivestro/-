#!/usr/bin/env bash
# Run on a disposable runner with no production credentials.
set -euo pipefail
cd "$(dirname "$0")"
# Browser offer tests serve runtime files from this checkout, not the Docker image.
npm run build --prefix ../../web/portals
python3 -m unittest -v test_representative_link test_read_latency test_staging_connection
umask 077
scratch=$(mktemp -d)
# Generate strong, distinct credentials for disposable test accounts only.
generate_fixture_credential() {
  python3 -c 'import secrets, string; chars = [secrets.choice(group) for group in (string.ascii_uppercase, string.ascii_lowercase, string.digits, "!@#%")]; chars.extend(secrets.choice(string.ascii_letters + string.digits) for _ in range(44)); secrets.SystemRandom().shuffle(chars); print("".join(chars))'
}
project="hader-test-$(openssl rand -hex 6)"
export COMPOSE_PROJECT_NAME="$project"
# Archived web journeys run only in this disposable regression environment.
export HADER_MOBILE_ADMIN_ONLY=0
export HADER_NATIVE_ONBOARDING_ONLY=0
export DJANGO_SECRET_KEY=$(openssl rand -hex 48)
export PGPASSWORD=$(openssl rand -hex 32)
export S3_PASSWORD=$(openssl rand -hex 32)
# Isolated signing credential for the browser enrollment test.
export VAPID_PRIVATE_KEY=$(python3 -c 'import base64, secrets; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("="))')
export CERT_DIR="$scratch/certs"
mkdir "$CERT_DIR"
cleanup() {
  if [[ $? != 0 ]]; then docker compose logs --tail 40 api init objects task-worker scheduler; fi
  docker compose --profile medical-scan down --volumes --remove-orphans
  rm -rf "$scratch"
}
trap cleanup EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=localhost' \
  -addext 'subjectAltName=DNS:localhost' -keyout "$CERT_DIR/tls.key" -out "$CERT_DIR/tls.crt"
# Allow only the proxy's fixed group to read the temporary TLS private key.
sudo chgrp 101 "$CERT_DIR" "$CERT_DIR/tls.key" "$CERT_DIR/tls.crt"
chmod 0750 "$CERT_DIR"
chmod 0640 "$CERT_DIR/tls.key" "$CERT_DIR/tls.crt"
docker compose up --build --detach proxy worker mail task-worker scheduler
curl --retry 30 --retry-all-errors --retry-delay 2 --cacert "$CERT_DIR/tls.crt" -fsS https://localhost:18443/ready
# Verify actual broker-to-worker execution against an expired synthetic session.
docker compose exec -T api python manage.py shell -c 'from django.contrib.sessions.models import Session; from django.utils import timezone; Session.objects.create(session_key="celery-ci-expired", session_data="", expire_date=timezone.now()); from native.celery_app import app; app.send_task("native.tasks.clear_expired_sessions")'
for attempt in $(seq 1 30); do
  if docker compose exec -T api python manage.py shell -c 'from django.contrib.sessions.models import Session; assert not Session.objects.filter(session_key="celery-ci-expired").exists()'; then
    break
  fi
  sleep 2
done
docker compose exec -T api python manage.py shell -c 'from django.contrib.sessions.models import Session; assert not Session.objects.filter(session_key="celery-ci-expired").exists()'
docker compose ps --status running --services | grep -Fx scheduler
echo "PASS Celery broker and worker executed session cleanup; scheduler running"
# Seed a confirmed appointment and wait for Beat (no manual task dispatch).
docker compose exec -T api python manage.py shell -c 'from native.models import Account, Clinic, Appointment; from django.utils import timezone; from datetime import timedelta; p=Account.objects.create(username="beat-ci-patient"); d=Account.objects.create(username="beat-ci-doctor",role="doctor"); c=Clinic.objects.create(doctor=d,daily_limit=10); Appointment.objects.create(patient=p,clinic=c,status="confirmed",requested_date=timezone.localdate(),appointment_at=timezone.now()+timedelta(minutes=30))'
for attempt in $(seq 1 60); do
  if docker compose exec -T api python manage.py shell -c 'from native.models import Notice; assert Notice.objects.filter(recipient__username="beat-ci-patient",title="تذكير بالموعد").count()==1'; then
    break
  fi
  sleep 2
done
docker compose exec -T api python manage.py shell -c 'from native.models import Account, Appointment, Clinic, Notice; assert Notice.objects.filter(recipient__username="beat-ci-patient",title="تذكير بالموعد").count()==1; Notice.objects.filter(recipient__username="beat-ci-patient").delete(); Appointment.objects.filter(patient__username="beat-ci-patient").delete(); Clinic.objects.filter(doctor__username="beat-ci-doctor").delete(); Account.objects.filter(username__in=["beat-ci-patient","beat-ci-doctor"]).delete()'
echo "PASS periodic appointment reminder dispatched by Beat"

# Exercise the public TLS origin, secure cookies, CSRF rotation and the database-backed session.
docker compose exec -T api python manage.py shell -c 'from native.models import Account, AdminAuthenticator; assert not Account.objects.exists(); assert not AdminAuthenticator.objects.exists(); print("PASS clean migrations: no accounts or authenticators")'
origin=https://localhost:18443
client=(curl -fsS --cacert "$CERT_DIR/tls.crt" -b "$scratch/cookies" -c "$scratch/cookies")
csrf=$("${client[@]}" "$origin/v2/session" | jq -er .csrfToken)
headers=(-H "Origin: $origin" -H "X-CSRFToken: $csrf" -H 'Content-Type: application/json')
fixture_password="$(generate_fixture_credential)"
"${client[@]}" "${headers[@]}" -d "$(jq -nc --arg value "$fixture_password" '{phone:"07700000002",password:$value,age:24,full_name:"Synthetic Patient",governorate:"Najaf"}')" "$origin/v2/patients"
"${client[@]}" "${headers[@]}" -d "$(jq -nc --arg value "$fixture_password" '{identifier:"07700000002",password:$value}')" "$origin/v2/session" | jq -e '.role == "patient"'
"${client[@]}" "$origin/v2/medical/history" | jq -e 'has("data")'
export HADER_CI_CLINICIAN_PASSWORD="$(generate_fixture_credential)"
docker compose exec -T -e HADER_CI_CLINICIAN_PASSWORD api python manage.py shell < booking_browser_fixture.py
node ../../web/portals/emergency-browser.test.mts
# The authenticated booking-browser suite starts with fresh anonymous sessions.
# All browser contexts and curl share the same forwarded runner IP behind Nginx.
# Let the anonymous one-minute DRF budget from smoke and guest checks expire;
# keep the same throttle settings used by the deployed service.
sleep 61
node ../../web/portals/booking-browser.test.mts
docker compose exec -T api python manage.py makemigrations --check --dry-run
# Confirm storage is still reachable after the browser journeys, not just at startup.
# A broken object store must fail the suite, never skip medical-file assertions.
docker compose ps --status running --services | grep -Fx objects
curl --cacert "$CERT_DIR/tls.crt" -fsS "$origin/ready"
docker compose exec -T api python manage.py test native
curl --cacert "$CERT_DIR/tls.crt" -fsS "$origin/ready"
export HADER_CI_HOME_PATIENT_PASSWORD="$(generate_fixture_credential)"
export HADER_CI_HOME_LAB_PASSWORD="$(generate_fixture_credential)"
export HADER_CI_HOME_NURSE_PASSWORD="$(generate_fixture_credential)"
docker compose exec -T -e HADER_CI_HOME_PATIENT_PASSWORD -e HADER_CI_HOME_LAB_PASSWORD -e HADER_CI_HOME_NURSE_PASSWORD api python manage.py shell < home_browser_fixture.py
node ../../web/portals/home-browser.test.mts
unset HADER_CI_HOME_PATIENT_PASSWORD HADER_CI_HOME_LAB_PASSWORD HADER_CI_HOME_NURSE_PASSWORD
export HADER_CI_OFFERS_ADMIN_PASSWORD="$(generate_fixture_credential)"
export HADER_CI_OFFERS_PATIENT_PASSWORD="$(generate_fixture_credential)"
docker compose exec -T -e HADER_CI_OFFERS_ADMIN_PASSWORD -e HADER_CI_OFFERS_PATIENT_PASSWORD api python manage.py shell < offers_browser_fixture.py
node ../../web/portals/offers-browser.test.mts
unset HADER_CI_OFFERS_PATIENT_PASSWORD
# The browser suites share a loopback IP. Start this additional anonymous login
# in a fresh DRF throttle window, preserving the deployed limits.
sleep 61
docker compose exec -T api python manage.py shell < rep_admin_browser_fixture.py
HADER_STAGE_PATIENT_PASSWORD="$fixture_password" node ../../web/portals/home-admin.test.mts
docker compose exec -T api python manage.py shell < notifications_browser_fixture.py
HADER_STAGE_TLS_SPKI=$(openssl x509 -in "$CERT_DIR/tls.crt" -pubkey -noout | openssl pkey -pubin -outform DER |
  openssl dgst -sha256 -binary | openssl base64 -A) HADER_STAGE_PATIENT_PASSWORD="$fixture_password" node ../../web/portals/native-notifications.test.mts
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
HADER_STAGE_PATIENT_PASSWORD="$fixture_password" node ../../web/portals/mobile-django.test.mts
unset fixture_password
# Run the production scanner protocol on an internal network with shipped signatures.
docker compose --profile medical-scan up --detach scanner
docker compose --profile medical-scan run --rm -T --no-deps -e MEDICAL_CLAMAV_HOST=scanner api python manage.py shell < clamav_check.py
docker compose --profile medical-scan stop scanner
docker compose --profile medical-scan run --rm -T --no-deps -e MEDICAL_CLAMAV_HOST=scanner -e EXPECT_CLAMAV_OFFLINE=1 api python manage.py shell < clamav_check.py
# Run last in this disposable Compose project. Committed fixtures are visible to
# the API's other connections; the EXIT trap removes the project's database volume.
docker compose exec -T db psql -v ephemeral_load_test=on -U hader -d hader_stage < capacity.sql
python3 read_latency.py --ca "$CERT_DIR/tls.crt" --fixture-session "$scratch/cookies"
node ../../web/portals/public-registration.test.mts
# Anonymous browser requests share the runner IP and DRF's 12/minute budget.
# Keep signup and mailbox verification together, then let their requests expire
# before the three role logins in the booking journey. No throttles are changed.
sleep 61
node ../../web/portals/representative-browser.test.mts signup
representative_link=$(docker compose exec -T api python - < representative_link.py)
HADER_REP_MAIL_LINK="$representative_link" node ../../web/portals/representative-browser.test.mts verify
unset representative_link
sleep 61
node ../../web/portals/representative-browser.test.mts booking
unset HADER_CI_CLINICIAN_PASSWORD HADER_CI_OFFERS_ADMIN_PASSWORD
# Only authenticated encrypted envelopes are stored; plaintext is piped to the benchmark.
export HADER_LOAD_ENVELOPE_KEY="$(openssl rand -hex 32)"
bash load-session-file.sh "$scratch/load-sessions" 120 0
node load-envelope.mts "$scratch/load-sessions" | python3 concurrent_reads.py --ca "$CERT_DIR/tls.crt" --sessions -
node connection-load.mts --mode tls --clients 16 3< "$CERT_DIR/tls.crt"
node connection-load.mts --mode reuse --clients 16 --sockets 4 3< "$CERT_DIR/tls.crt" 4< <(node load-envelope.mts "$scratch/load-sessions" 16)
bash load-session-file.sh "$scratch/write-sessions" 24 1
node load-envelope.mts "$scratch/write-sessions" | python3 concurrent_reads.py --mixed --clients 8 16 --cycles 1 --ca "$CERT_DIR/tls.crt" --sessions -
unset HADER_LOAD_ENVELOPE_KEY
docker compose exec -T api python manage.py shell -v 0 -c 'from native.models import Appointment, History, Record; assert Appointment.objects.filter(clinic__doctor__username__startswith="load-clinic-").count() == 24; assert History.objects.filter(patient__username__startswith="fixture-").count() == 24; assert Record.objects.filter(patient__username__startswith="fixture-").count() == 24; print("PASS mixed load persisted 24 bookings, 24 histories and 24 patient attachments")'
docker compose exec -T db psql -U hader -d hader_stage -c "SELECT current_setting('max_connections') AS max_connections, count(*) AS observed_connections FROM pg_stat_activity"
docker stats --no-stream --format '{{.Name}} CPU={{.CPUPerc}} memory={{.MemUsage}}' $(docker compose ps -q --status running)
