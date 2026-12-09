#!/usr/bin/env bash
# Exercise the actual image using a randomly generated, masked test credential.
set -euo pipefail
docker build --pull -f infra/images/postgres.Dockerfile -t hader-postgres-candidate:local infra/images
POSTGRES_PASSWORD="$(openssl rand -hex 32)"
export POSTGRES_PASSWORD
echo "::add-mask::$POSTGRES_PASSWORD"
trap 'docker rm -fv hader-postgres-candidate >/dev/null 2>&1 || true' EXIT
docker run -d --name hader-postgres-candidate --network none -e POSTGRES_PASSWORD -e POSTGRES_DB=hader_candidate hader-postgres-candidate:local
for ((attempt = 1; attempt <= 45; attempt++)); do
  if docker exec hader-postgres-candidate pg_isready -h 127.0.0.1 -U postgres -d hader_candidate >/dev/null 2>&1; then
    docker exec hader-postgres-candidate psql -U postgres -d hader_candidate -v ON_ERROR_STOP=1 -c 'CREATE TABLE smoke_test (id integer PRIMARY KEY); INSERT INTO smoke_test VALUES (1); SELECT * FROM smoke_test;'
    exit 0
  fi
  if [[ "$(docker inspect -f '{{.State.Running}}' hader-postgres-candidate)" != true ]]; then
    docker logs hader-postgres-candidate
    exit 1
  fi
  sleep 2
done
docker logs hader-postgres-candidate
exit 1
