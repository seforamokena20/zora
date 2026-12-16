#!/usr/bin/env bash
set -euo pipefail

if ! command -v pnpm >/dev/null 2>&1; then
  E2E_PNPM_BIN="${TMPDIR:-/tmp}/zora-e2e-bin"
  mkdir -p "$E2E_PNPM_BIN"
  corepack enable pnpm --install-directory "$E2E_PNPM_BIN" >/dev/null 2>&1 || true
  export PATH="$E2E_PNPM_BIN:$PATH"
fi

if [[ -z "${TEST_DATABASE_URL:-}" ]]; then
  echo "TEST_DATABASE_URL must point to an empty disposable PostgreSQL database." >&2
  exit 2
fi
if ! command -v psql >/dev/null 2>&1; then
  echo "psql is required to run the Playwright E2E suite." >&2
  exit 2
fi

psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -q -c \
  "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'zora_app') THEN CREATE ROLE zora_app LOGIN; ELSE ALTER ROLE zora_app LOGIN; END IF; END \$\$;"
for migration in prisma/migrations/*/migration.sql; do
  psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$migration"
done
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -q -c \
  "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO zora_app;
   GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO zora_app;"

if [[ "${SKIP_BUILD:-0}" != "1" ]]; then
  corepack pnpm --filter @zora/domain build
  corepack pnpm --filter @zora/contracts build
  corepack pnpm --filter @zora/api-client build
  corepack pnpm --filter @zora/api build
  corepack pnpm --filter @zora/web build
fi

RUNTIME_FILE="${E2E_RUNTIME_FILE:-/tmp/zora-e2e-runtime.json}"
rm -f "$RUNTIME_FILE"
E2E_DATABASE_URL="$TEST_DATABASE_URL" E2E_RUNTIME_FILE="$RUNTIME_FILE" node scripts/tests/e2e-server.mjs &
SERVER_PID=$!
cleanup() {
  kill "$SERVER_PID" >/dev/null 2>&1 || true
  wait "$SERVER_PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT

for _ in $(seq 1 240); do
  if [[ -f "$RUNTIME_FILE" ]]; then break; fi
  if ! kill -0 "$SERVER_PID" >/dev/null 2>&1; then
    echo "E2E server exited before becoming ready." >&2
    exit 1
  fi
  sleep 0.25
done
if [[ ! -f "$RUNTIME_FILE" ]]; then
  echo "E2E server did not write runtime file." >&2
  exit 1
fi

E2E_RUNTIME_FILE="$RUNTIME_FILE" ./node_modules/.bin/playwright test "$@"
