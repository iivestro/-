#!/usr/bin/env bash
# Always use the legal and observability overlays in production.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
dc=(docker compose -f compose.yaml -f compose.legal.yaml -f compose.observability.yaml)
if [[ ! -f .env ]]; then
    echo "Create a private .env and configure approved legal documents first." >&2
    exit 1
fi
"${dc[@]}" config --quiet
if [[ $# -eq 0 ]]; then
    echo "Configuration valid. Use bash deploy.sh up -d --build to deploy."
    exit 0
fi
exec "${dc[@]}" "$@"
