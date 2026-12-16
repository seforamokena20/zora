#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${TEST_DATABASE_URL:-}" ]]; then
  echo "TEST_DATABASE_URL must point to an empty disposable PostgreSQL database." >&2
  exit 2
fi
if ! command -v psql >/dev/null 2>&1; then
  echo "psql is required to run the API integration tests." >&2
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

TEST_DATABASE_URL="$TEST_DATABASE_URL" node --test scripts/tests/api-integration.test.mjs
