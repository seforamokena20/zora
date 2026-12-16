#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${TEST_DATABASE_URL:-}" ]]; then
  echo "TEST_DATABASE_URL must point to an empty disposable PostgreSQL database." >&2
  exit 2
fi
if ! command -v psql >/dev/null 2>&1; then
  echo "psql is required to run the PostgreSQL integration tests." >&2
  exit 2
fi

psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -c \
  "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'zora_app') THEN CREATE ROLE zora_app NOLOGIN; END IF; END \$\$;"

for migration in prisma/migrations/*/migration.sql; do
  psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$migration"
done

psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/tests/tenant-rls.integration.sql
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/tests/isolation-scenarios.integration.sql
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/tests/workspace-erasure.integration.sql
