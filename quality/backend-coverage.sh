#!/usr/bin/env bash
# Run exclusively in a disposable CI stage with synthetic credentials.
set -euo pipefail
: "${RUNNER_TEMP:?}"
mkdir -p quality/reports/backend
wheel_dir="$(mktemp -d "$RUNNER_TEMP/hader-coverage.XXXXXX")"
python -m pip download --only-binary=:all: --no-deps --require-hashes --platform any --implementation py --abi none --dest "$wheel_dir" -r quality/coverage-native.txt
compose=(docker compose --env-file "$RUNNER_TEMP/hader-audit.env" -f infra/staging/compose.yaml)
cleanup() {
  if [[ -f "$RUNNER_TEMP/hader-audit.env" ]]; then
    "${compose[@]}" down --volumes --remove-orphans
    rm -f "$RUNNER_TEMP/hader-audit.env"
  fi
  rm -rf "$wheel_dir"
}
trap cleanup EXIT
bash infra/audit/start-stage.sh
"${compose[@]}" up -d mail task-broker
# Load the verified pure-Python wheel into the writable /tmp of the isolated
# container. The production image stays pip-free, read-only and non-root.
"${compose[@]}" exec -T api python -c 'import io, sys, zipfile; zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())).extractall("/tmp/hader-coverage-lib")' < "$wheel_dir/coverage-7.18.0-py3-none-any.whl"
coverage=("${compose[@]}" exec -T -e PYTHONPATH=/tmp/hader-coverage-lib -e COVERAGE_FILE=/tmp/hader-native.coverage -e COVERAGE_CORE=pytrace -e HADER_MOBILE_ADMIN_ONLY=0 -e HADER_NATIVE_ONBOARDING_ONLY=0 -e HADER_STAGE_HSTS_SECONDS=0 api python -m coverage)
"${coverage[@]}" run --branch --source=native manage.py test native
omit='*/migrations/*,*/test_*.py,*/tests.py'
"${coverage[@]}" report --omit="$omit" --fail-under=84 | tee quality/reports/backend/summary.txt
"${coverage[@]}" xml --omit="$omit" -o /tmp/hader-coverage.xml
"${coverage[@]}" json --omit="$omit" -o /tmp/hader-coverage.json
"${compose[@]}" exec -T api cat /tmp/hader-coverage.xml > quality/reports/backend/coverage.xml
"${compose[@]}" exec -T api cat /tmp/hader-coverage.json > quality/reports/backend/coverage.json
"${compose[@]}" ps --status running
docker stats --no-stream --format '{{.Name}} CPU={{.CPUPerc}} memory={{.MemUsage}}' $("${compose[@]}" ps -q --status running) | tee quality/reports/backend/resource-snapshot.txt
