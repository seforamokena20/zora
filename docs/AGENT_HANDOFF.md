# ZORA Agent Handoff

Last updated: 2026-12-16

Use the user-provided repository instructions and the v1.0 architecture PDF as normative. The root `TODO.md` is gitignored; treat it as a local checklist, not the durable handoff. Read this file before continuing the remaining engineering work.

## Current workspace state

- There are many modified and untracked files from the ongoing Phase 1–3 implementation. Preserve them. Do not run `git clean`, reset, broad reverts, commit, or push without a clear user instruction. No commit or push has been made.
- Neon migration 003 has a recorded checksum mismatch. Local migrations after 003 (004 through `202612160001_csv_import_dedup`) have not been applied to Neon. Do not apply migrations or use an unverified direct URL.
- The disposable local PostgreSQL 14 suite has passed for local migrations, invitation/RLS isolation, workspace erasure, and API-route integration. This does not verify the Neon branch or a production privileged maintenance identity.
- Latest local checks (2026-12-16): 45 unit tests; 8/8 API integration groups on disposable PostgreSQL; 12/12 Playwright E2E journeys (`pnpm test:e2e`); disposable PostgreSQL migration/RLS/isolation/erasure suites; root lint/typecheck; Prisma validation; package/API/Next/Vite builds; `pnpm audit --audit-level high` (no known vulnerabilities after `pnpm-workspace.yaml` override `effect: 3.22.1`); and `gitleaks detect --config .gitleaks.toml` (no leaks across 3 commits). The Vite build emits a >500 KB chunk warning. The GitHub Actions workflow has still not executed on GitHub because local changes are uncommitted/unpushed; its full sequence was executed locally.
- No live provider request, paid cloud provisioning, deployment, or remote migration was performed. The zero-budget constraint remains active.

## Completed 2026-12-16 local work (previous handoff below remains historical)

- Completed all 12 Playwright journeys in `e2e/zora.spec.ts` against local JWKS/API/Next fixture servers and disposable PostgreSQL; fixed shared API-client module instance, CORS allowlist (`CORS_ALLOWED_ORIGINS`), local pg session timezone (`-c timezone=UTC`), analysis detail fetch/evidence IDs, composite-PK pillar select, and deterministic concurrency/memory assertions.
- Added `docs/testing/integration-scenario-matrix.md` mapping all 18 §13.2 scenarios to passing API/SQL/unit/E2E coverage and explicit external gates. API integration now tests exact day-30 maturity via API and an injected CSV caption through HTTP to confirm deterministic findings ignore prompt injection.
- Executed CI-equivalent local gate: frozen install, `pnpm audit --audit-level high`, gitleaks detect, lint, Prisma validate, all package/API/web builds, unit, PostgreSQL integration, API integration, Vite build, and Playwright E2E. Added `test:integration:api` and `test:e2e` scripts and extended `.github/workflows/ci.yml` to run API integration + Playwright E2E; triaged audit finding by pinning transitive `effect` to `3.22.1` in `pnpm-workspace.yaml`.
- Added `docs/runbooks/production-operations.md` covering env/secrets/key rotation cautions, CI/CD release procedure, observability/incident triage, backup/restore/retention, controlled erasure, and external readiness gates. Updated `docs/runbooks/phase1-local-setup.md` to reflect the API-backed Next.js shell.

## Newly completed local work

- Fixed HTTPS provider endpoint policy, DNS/IP validation and pinning, provider timeout bounds, model allowlist, proposal extraction, and provider policy tests.
- Added BYOK strategy and recommendation proposals behind explicit confirmation, workspace AI enablement, active credentials, and nonzero token/request caps. Model prose is validated; deterministic findings are not model-authored. Ambiguous provider outcomes are recorded as unknown and never retried.
- Added route-level idempotency claims/replay/CAS handling and usage reservations.
- Added canonical approval payload hash/version-binding tests, prompt-injection and CSV formula-neutralization fixtures, and observability secret-redaction tests (broadened provider key redaction to `sk-`/`napi_`/`AIza` formats).
- Extended the disposable PostgreSQL suite (`scripts/tests/isolation-scenarios.integration.sql`) to cover VIEWER denial, immediate membership revocation, DEMO/CUSTOMER plus kind-mismatch isolation, composite-FK cross-tenant/cross-brand rejection, append-only evidence/audit, finalized analysis and strategy-payload immutability, workspace-kind immutability, approval hash binding, and idempotency-key uniqueness.
- Added gitleaks secret scanning (`gitleaks/gitleaks-action@v2` + `.gitleaks.toml`) to the CI workflow; the workflow has not been executed by GitHub.
- Added controlled erasure migration helper and operator script. Erasure removes dependent tenant rows and brands, retains minimal token/request reservation metadata, scrubs audit content only through the owner-only helper, and leaves a DELETED workspace tombstone. The PostgreSQL test validates SQL invariants, and the maintenance script dry-run/apply was exercised locally with a dedicated non-superuser maintenance role; the `zora_app` runtime role cannot execute the scrub helper. Production/Neon privileged-role wiring remains unverified.
- Fixed local RLS write-path defects exposed by API integration testing: added migration `202612150004_workspace_write_lock` with a SECURITY DEFINER workspace write-lock/context check, added migration `202612150005_invitation_acceptance_function` so invitation acceptance atomically activates membership and writes audit history under RLS (including VIEWER invitees), rejected VIEWER mutations before idempotency record creation, mapped workspace-access denials to 404, and tightened the API test runner so it does not grant all functions (including the owner-only scrub helper) to `zora_app`.
- Added `scripts/tests/api-integration.test.mjs` + `scripts/tests/run-api-integration.sh`: local JWKS fixture, compiled NestJS API process, and disposable PostgreSQL coverage for auth/bootstrap, workspace/brand/member lifecycle and DEMO/CUSTOMER isolation, idempotency replay/mismatch, viewer denial, immediate revocation, CSV preview/confirm/tamper/maturity, deterministic recommendations/cross-brand rejection/BYOK gate, solo vs multi-member approvals, provider credential redaction/rotation/revocation, and deletion write fencing. All 8 test groups pass locally.
- CI now includes lint, dependency audit, Prisma validation, unit tests, and disposable PostgreSQL checks. The CI workflow itself has not been executed by GitHub.

## Next work, in order

1. Commit/push only when explicitly authorized; then execute `.github/workflows/ci.yml` on GitHub and confirm gitleaks/audit/build/unit/PostgreSQL/API/E2E jobs pass on the runner (especially apt/Playwright browser setup).
2. Reconcile migration 003 checksum and validate the intended privileged maintenance identity on a reviewed development branch before any remote migration/use; then exercise deployment-path erasure and retention behavior there. Do not test on Neon until migration 003 is reconciled and the direct URL is confirmed to target the development branch.
3. Close Phase 0/1 external release gates with owner-provided access: live Clerk JWT validation; Neon checksum recovery and migration application; transaction-pooling concurrency; deployed Cloud Run/provider timeout/latency measurements; 50k-row production-path benchmark; production Secret Manager key operations/master-key re-wrap plan; provider live security review before enabling BYOK.
4. Validate backup/restore drill and backup-expiry disclosure on a disposable Neon branch; confirm observability log sink redaction in deployment.
5. Obtain owner decisions for GCP/Cloud Run/Vercel commercial plan/billing (₹0/month remains default) and India DPDP legal review; keep Phase 4/5 deferred per ADR unless new evidence and decisions authorize them.

## Key references

- `TODO.md` — detailed local checklist; ignored by Git.
- `docs/decisions/20261215-phase4-phase5-readiness.md` — no-go rationale for Phase 4/5.
- `docs/architecture/spikes/README.md` — current Phase 0 evidence and gates.
- `docs/runbooks/phase1-local-setup.md` — local setup and migration/erasure cautions.
- `docs/runbooks/production-operations.md` — release, incident, backup/restore/retention, erasure, and external gates.
- `docs/testing/integration-scenario-matrix.md` — 18-scenario §13.2 coverage map.
- `scripts/tests/run-e2e.sh` + `e2e/zora.spec.ts` — 12 Playwright journeys with local JWKS/API/Next fixture.
- `scripts/tests/run-postgres-integration.sh` — local migration, tenant/RLS, isolation-scenario, and erasure checks.
- `scripts/tests/run-api-integration.sh` + `scripts/tests/api-integration.test.mjs` — local compiled-API + disposable PostgreSQL route/workflow checks.
- `scripts/tests/isolation-scenarios.integration.sql` — viewer denial, revocation, DEMO/CUSTOMER isolation, FK/immutability/idempotency scenarios.
- `.gitleaks.toml` + `.github/workflows/ci.yml` — secret scanning configuration and CI gate (locally emulated clean; not yet executed on GitHub).
- `scripts/maintenance/erase-deleting-workspace.ts` — preview-first operator erasure command.
