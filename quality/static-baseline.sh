#!/usr/bin/env bash
# Reports are baseline observations, not a declaration that every check passed.
set -euo pipefail
mkdir -p quality/reports
report() {
  local name="$1" status=0
  shift
  "$@" > "quality/reports/$name.txt" 2>&1 || status=$?
  printf '%s %s\n' "$name" "$status" | tee -a quality/reports/status.txt
  if (( status > 1 )); then
    cat "quality/reports/$name.txt"
    return "$status"
  fi
}
: > quality/reports/status.txt
bin="$PWD/quality/node_modules/.bin"
# Only tracked source, never generated JS or installed packages.
mapfile -d '' -t ts < <(git ls-files -z -- '*.ts' '*.tsx' '*.mts' | python3 -c 'import sys; paths=sys.stdin.buffer.read().split(b"\0"); sys.stdout.buffer.write(b"\0".join(p for p in paths if p and not p.endswith(b".d.ts"))+b"\0")')
report prettier "$bin/prettier" --config quality/prettier.json --check "${ts[@]}"
report eslint "$bin/eslint" --config quality/eslint.config.ts --format json "${ts[@]}"
report ruff-lint ruff check --config quality/ruff.toml --output-format json services/booking-api infra services/portal-directory
report ruff-format ruff format --config quality/ruff.toml --check services/booking-api infra services/portal-directory
report knip bash -c 'cd apps && ../quality/node_modules/.bin/knip --config ../quality/knip.json --reporter json'
report dependencies "$bin/depcruise" --config quality/dependency-cruiser.json --output-type json apps/hader-patient/src apps/hader-patient/app apps/hader-pro/src apps/hader-pro/app apps/mobile-shared/src
# A verified zero-cycle/forbidden-edge baseline must not regress.
if ! grep -qx 'dependencies 0' quality/reports/status.txt; then
  cat quality/reports/dependencies.txt
  exit 1
fi
# Generate a reviewable patch, not an unreviewed rewrite on main.
"$bin/prettier" --config quality/prettier.json --write "${ts[@]}" > quality/reports/format-files.txt
ruff format --config quality/ruff.toml services/booking-api infra services/portal-directory >> quality/reports/format-files.txt
git diff --binary -- '*.ts' '*.tsx' '*.mts' '*.py' > quality/reports/format-candidate.patch
git restore --worktree -- '*.ts' '*.tsx' '*.mts' '*.py'
