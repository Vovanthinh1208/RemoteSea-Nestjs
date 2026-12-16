#!/bin/zsh
# Start the built remotesea-api (dist/) with ONLY the isolated env from tools/make_api_env.py.
# Runs from a directory without a .env so Nest ConfigModule cannot pick up the live file.
set -e
API="$(cd "$(dirname "$0")/../../.." && pwd)"
OUTD="$API/test/seed/${SEED_OUTPUT_DIR:-.seed-output}"
ENVF="$OUTD/api.env"
[ -f "$ENVF" ] || { echo "missing $ENVF (run tools/make_api_env.py)"; exit 1; }
RUN_DIR="$OUTD/run"
mkdir -p "$RUN_DIR" && cd "$RUN_DIR"
[ ! -e .env ] || { echo "refusing: $RUN_DIR/.env exists"; exit 1; }
set -a; source "$ENVF"; set +a
exec node "$API/dist/main"
