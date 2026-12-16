# Production Operations Runbook

Status: **pre-deployment runbook**. No production environment has been provisioned or deployed. Execute only after the Phase 0 gates in `docs/AGENT_HANDOFF.md` close and the owner approves any resource that could incur cost (₹0/month target).

Related docs: `docs/runbooks/phase1-local-setup.md`, `docs/testing/integration-scenario-matrix.md`, `docs/decisions/20261215-phase4-phase5-readiness.md`.

## 1. Environment and Secrets

Never print, commit, or place the following in `NEXT_PUBLIC_*`, logs, screenshots, or client bundles. Store production values in the approved secret manager / platform secret store.

| Variable | Where | Notes |
| --- | --- | --- |
| `DATABASE_URL` | API runtime | Neon **pooled** runtime URL; use the restricted `zora_app` role (no `BYPASSRLS`, no maintenance/scrub privileges). |
| `DIRECT_URL` | migrations + maintenance only | Neon **direct** URL for the dedicated privileged maintenance identity. Reconcile migration 003 checksum before any remote use; never point it at an unverified branch. |
| `CLERK_SECRET_KEY`, `CLERK_ISSUER`, `CLERK_AUDIENCE`, `CLERK_AUTHORIZED_PARTIES` | API runtime | Must match the selected Clerk production instance. `CLERK_AUTHORIZED_PARTIES` is comma-separated allowed web origins. |
| `CLERK_API_URL` | API runtime (optional) | Normally unset in production; defaults to Clerk JWKS. Local tests point it at a fixture JWKS. |
| `CORS_ALLOWED_ORIGINS` | API runtime | Comma-separated exact web origins (e.g. `https://app.example.com`). Empty means no cross-origin browser access. Never use `*` with credentials. |
| `CSV_PREVIEW_SIGNING_KEY` | API runtime | At least 32 random bytes (base64/base64url); rotate with care because outstanding preview tokens become invalid. |
| `PROVIDER_ENCRYPTION_MASTER_KEY`, `PROVIDER_ENCRYPTION_KEY_VERSION` | API runtime | 32-byte base64url key + 1–40 char version (`[A-Za-z0-9._-]`). Required for BYOK credential storage. |
| `NEXT_PUBLIC_ZORA_API_BASE_URL` | Web build/runtime | Public API origin only; never credentials/tokens. |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Web build/runtime | Public Clerk publishable key only. |

Key handling notes:

- Use distinct keys for production, staging, and local. Never reuse the example/local values.
- Provider credentials are encrypted with per-credential AES-256-GCM DEKs, wrapped by `PROVIDER_ENCRYPTION_MASTER_KEY` with AAD `zora|provider_credential|workspace_id|credential_id|provider`; the wrapped DEK AAD includes `encryptionKeyVersion`.
- **Master-key rotation is not automatic.** Decryption currently uses the active master key plus the stored credential `encryptionKeyVersion`. Before changing `PROVIDER_ENCRYPTION_MASTER_KEY`, either implement/execute a reviewed re-wrap or have owners rotate provider credentials while the old key is still available. Never simply swap the master key and assume existing credentials still decrypt.
- Rotating a provider credential through the API creates a new credential and revokes the old one logically; verify the active account before revoking old keys at the provider.

## 2. CI/CD Release Procedure

CI gate (`.github/workflows/ci.yml`) runs on pull requests and `main` pushes: frozen install, gitleaks secret scan, `pnpm audit --audit-level high`, lint/typecheck, Prisma validation, package/API/web builds, 45 unit tests, disposable PostgreSQL migrations + RLS/isolation/erasure integration, API integration suite, Vite build, and Playwright E2E. The workflow has not yet been executed by GitHub as of 2026-12-16; the same steps were executed locally successfully.

Release order (after owner approval and environment setup):

1. Run the full gate locally or in CI on the exact release commit. Treat any security/audit finding as a triage item; do not weaken gates to make a release pass.
2. **Database preflight:** reconcile migration `202612140003_tenant_rls` recorded checksum against the intended Neon development branch; confirm `DIRECT_URL` host/branch; review additive SQL and RLS policies; create a manual Neon snapshot before migration (see §4). Never run unverified direct URLs.
3. Apply reviewed migrations with the direct privileged migration identity. Keep the runtime `zora_app` role restricted to `SELECT/INSERT/UPDATE/DELETE` and required sequences only; do not grant owner/scrub helper execution.
4. Deploy API (Cloud Run target `zora-api`, region chosen from measured latency; see `docs/architecture/spikes/latency-region-baseline.md`). Set production secrets/CORS and confirm `/health`.
5. Build/deploy web (`apps/web`) with `NEXT_PUBLIC_ZORA_API_BASE_URL` and Clerk publishable key. Commercial use requires a paid Vercel plan or alternate host; Hobby is private-development/non-commercial only.
6. Smoke-check: web sign-in, `/api/v1/me` auth rejection without bearer, workspace/brand create, CSV preview/confirm small sample, analysis/recommendation deterministic flow, edit-approval flow, provider credential create/revoke (BYOK only if approved), and workspace deletion request (do not run production erasure without an explicit maintenance ticket).
7. Record release commit/migration versions and roll back application revisions first if needed. Migrations are forward-only in MVP: do not edit applied migrations; write and review a corrective migration. Restoring a snapshot is a last-resort data-loss action requiring owner approval.

## 3. Observability and Incident Triage

Baseline expectations (verify in the deployed environment; production sinks are not provisioned in this repo):

- Structured JSON logs with request/idempotency correlation where applicable; no authorization headers, provider keys, CSV contents, or user secrets. Secret fields are redacted by `@zora/observability` redaction utilities; verify the deployed logging pipeline does not re-introduce raw payload logging.
- Track request rate/latency/5xx, AI run states, CSV import states, idempotency conflicts, lease expiration/reclaim counts, and provider errors. Alert on elevated 5xx, stuck `RUNNING`/`PROCESSING` work, and repeated `PROVIDER_OUTCOME_UNKNOWN`.
- Public endpoints return bounded errors; no `202 Accepted` background work. Do not add queues/Cloud Tasks/Redis without an ADR (§0.2/§0.1).

Triage plays:

1. **AI run stuck `RUNNING` or ambiguous provider timeout:** Poll `GET /api/v1/brands/:brandId/ai-runs/:runId` using bounded `1s, 2s, 3s, 5s` backoff (no SSE). Ambiguous provider outcomes fail closed (`FAILED`, `PROVIDER_OUTCOME_UNKNOWN`; reservation `OUTCOME_UNKNOWN`) and are **never auto-retried**. For stale runs beyond the lease/request window, use `scripts/maintenance/fail-stale-ai-runs.ts` in dry-run first, review output, then `--apply` with `DIRECT_URL`, `OPERATOR_IDENTITY`, `OPERATOR_REASON` (≥8 chars) via the dedicated direct privileged connection. Never use the pooled `zora_app` URL.
2. **CSV import stuck `PROCESSING` / expired lease:** Read `GET /api/v1/workspaces/:workspaceId/brands/:brandId/analytics/imports/:importId`. Imports may be safely reclaimed via lease-generation CAS by a retried confirm with the same signed preview/idempotency semantics; verify no `PREVIEW_FILE_MISMATCH` (409) and no duplicate import. A duplicate preview of the same file should return `duplicate: true` with the original `importId`; archive-and-reimport is used for corrections, never supersession chains.
3. **Idempotency 409 / replay mismatch:** `IDEMPOTENCY_KEY_REUSED` means same key with a different payload; `IDEMPOTENCY_REQUEST_IN_PROGRESS` means another request holds the lease. Retry the original request unchanged with the same key after lease expiry; never reuse a key for a new body. `PROVIDER_OUTCOME_UNKNOWN` is terminal for that reservation/run; require explicit human action rather than automatic retry.
4. **Auth/CORS failures:** Verify Clerk issuer/audience/authorized parties and `CORS_ALLOWED_ORIGINS` match the web origin exactly; bearer tokens must be sent in `Authorization`, never stored in `localStorage`/`sessionStorage`. Browser `Failed to fetch` on API calls often indicates missing CORS origin or preflight header allowance (`authorization`, `content-type`, `idempotency-key`).
5. **Provider/BYOK incident:** Disable `workspaces.ai_enabled` for affected workspace (OWNER/ADMIN) and/or revoke the provider credential. BYOK requires explicit cost confirmation, allowlisted model, fixed HTTPS endpoint with DNS/IP pinning; do not bypass SSRF checks or add local model endpoints in production. No live provider requests have been validated here.
6. **Suspected data leakage / wrong-tenant access:** Treat as Sev-1. Disable affected API serving path/release rollback, preserve audit/usage tombstones and logs without copying secrets, notify owner/DPDP contact, and investigate `workspace_id`/`brand_id` context, RLS role grants, and header spoofing. Do not delete evidence needed for incident review; use controlled erasure only under legal/owner direction.

## 4. Backup, Restore, and Retention

This section is an operational control plan; no backup/restore has been validated against a live production Neon project.

Backup cadence (manual, Neon Free/owner-approved scope):

- Before every migration or application release that writes data: create a named Neon snapshot/branch checkpoint if available and record timestamp/commit.
- During initial launch: manual daily snapshot plus export of critical migration versions/checksums; weekly steady-state snapshot review with owner.
- Know and disclose the active Neon plan's backup/history/PITR window and retention expiry to the owner and customers before launch; free-plan history is limited. A snapshot is not a permanent archive unless an owner approves retention beyond the plan window.
- Do not place backups in unencrypted ad-hoc locations or copy production secrets into chat/tickets.

Restore drill (disposable Neon branch only; never restore over production):

1. Create a disposable branch/restore target from the chosen backup/snapshot.
2. Use a read-only/review connection to confirm schema migration table, representative tenant rows, RLS enabled policies, and workspace status invariants.
3. Run a smoke subset (API health read-only, RLS tenant queries) against the disposable restore target; verify `zora_app` cannot access cross-tenant rows or execute maintenance helpers.
4. Record restore time, backup timestamp, schema version, and gaps; delete the disposable restore branch after sign-off.
5. For actual recovery, obtain owner approval, fence/stop writes, restore to a new target, validate, then switch `DATABASE_URL`/`DIRECT_URL` deliberately and communicate any data loss window.

Retention schedule (policy decisions require owner/legal approval):

- Active tenant content remains until brand/workspace deletion request or legal retention obligation.
- Workspace deletion: API transitions `ACTIVE → DELETING`, increments `write_generation`, fences writes; operator erasure removes tenant content in FK-safe order while retaining minimal `usage_reservations` metadata (`OUTCOME_UNKNOWN`, actor null) and scrubbed audit tombstones for billing/integrity until retention expiry. Backups expire per Neon backup window; disclose backup expiry and deletion-from-backup timing to customers.
- Audit events are append-only for application roles; only the owner-only scrub helper may minimize audit metadata during erasure.
- Do not promise immediate deletion from historical backups beyond the documented backup retention window. India DPDP Act counsel review defines notice, purpose, breach handling, and retention limits (open gate).

## 5. Controlled Workspace Erasure Runbook

Use only after an owner/admin requested deletion and the workspace is `DELETING` (API deletion call or verified DB state). The script defaults to dry-run.

```bash
# 1. Verify the workspace state and review the dry-run. Use a dedicated direct
#    privileged maintenance identity, never the pooled zora_app runtime URL.
WORKSPACE_ID='<workspace-uuid>' \
OPERATOR_IDENTITY='<operator-id>' \
OPERATOR_REASON='<reason at least 8 chars>' \
DIRECT_URL='<direct privileged maintenance URL>' \
# Leave ZORA_DATABASE_DRIVER unset for Neon in production; set pg only for local PostgreSQL.
./node_modules/.bin/tsx scripts/maintenance/erase-deleting-workspace.ts

# 2. Apply only after reviewing the dry-run output.
WORKSPACE_ID='<workspace-uuid>' \
OPERATOR_IDENTITY='<operator-id>' \
OPERATOR_REASON='<reason at least 8 chars>' \
DIRECT_URL='<direct privileged maintenance URL>' \
./node_modules/.bin/tsx scripts/maintenance/erase-deleting-workspace.ts --apply
```

Note: `ZORA_DATABASE_DRIVER=pg` is for local/test PostgreSQL only; production uses the Neon adapter (`ZORA_DATABASE_DRIVER` unset). The script refuses pooled URLs and `zora_app` usernames.

Post-erasure verification:

- `workspaces.status = 'DELETED'`, `ai_enabled = false`, slug tombstoned, deleted timestamp set.
- Brand/member/tenant content tables contain no rows for the workspace; provider credentials removed/revoked.
- `usage_reservations` retained with minimal metadata and non-reserved states moved to `OUTCOME_UNKNOWN`; actor/run/idempotency links nulled.
- Audit content scrubbed; erasure completion/tombstone audit events remain.
- Confirm backup expiry disclosure/retention window with owner; never restore a backup containing erased data without a documented legal basis and owner approval.

## 6. External Gates Tracker

Before claiming production readiness, obtain evidence for: live Clerk token acceptance; Neon migration 003 checksum reconciliation and reviewed migration application on a development branch; production Secret Manager key operations and master-key re-wrap plan; Cloud Run timeout/concurrency/50k-row benchmark and provider timeout below route hard timeout; deployed gitleaks/audit CI execution; backup restore drill and expiry disclosure; BYOK provider live security review if enabled; GCP/Vercel billing/plan decisions with ₹0/month default; India DPDP legal review and breach-handling notice.
