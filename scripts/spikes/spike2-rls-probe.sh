#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL_OWNER:?Set the direct owner URL only for scratch-schema setup/cleanup}"
: "${DATABASE_URL:?Set the restricted runtime-role pooled URL for the RLS probe}"

root_dir="$(cd "$(dirname "$0")/../.." && pwd)"
cleanup() {
  psql "$DATABASE_URL_OWNER" -v ON_ERROR_STOP=1 -f "$root_dir/scripts/spikes/spike2-rls-cleanup.sql" >/dev/null 2>/dev/null || true
}
trap cleanup EXIT HUP INT TERM

psql "$DATABASE_URL_OWNER" -v ON_ERROR_STOP=1 -f "$root_dir/scripts/spikes/spike2-rls-setup.sql" >/dev/null 2>/dev/null
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$root_dir/scripts/spikes/spike2-rls-probe.sql" >/dev/null 2>/dev/null
echo "RLS pooled probe passed: workspace isolation, CUSTOMER/DEMO isolation, transaction-local context reset, and cross-tenant write rejection."
