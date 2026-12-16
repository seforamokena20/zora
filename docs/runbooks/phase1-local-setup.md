# Phase 1 local setup

1. Copy `.env.example` to an ignored local environment file and fill in Clerk development values, the Neon pooled runtime URL, a 32-byte base64url CSV signing key, and a versioned provider-encryption master key.
2. Build the local packages with `pnpm --filter @zora/db build`, `pnpm --filter @zora/contracts build`, `pnpm --filter @zora/domain build`, then `pnpm --filter @zora/api build`.
3. Start the API and web app separately. The Next.js page uses the API-backed client (`src/ApiApp.tsx`); the Vite prototype remains available for local comparison. Local API integration and Playwright E2E commands are in `docs/testing/integration-scenario-matrix.md` and `docs/runbooks/production-operations.md`.
4. Do not deploy migrations until the recorded checksum for migration 003 is reconciled against the intended Neon development branch. Local migrations after 003 (004 through `202612160001_csv_import_dedup`) are unapplied remotely.
5. BYOK is implemented for strategy and recommendation proposals, but remains disabled unless an OWNER/ADMIN enables it, configures nonzero token/request caps and a credential, and the provider setup has passed the intended environment's security review. No hosted default model is enabled.
6. Workspace deletion moves the workspace to `DELETING` and fences writes. A privileged operator must review the dry-run before running `scripts/maintenance/erase-deleting-workspace.ts --apply`; set `WORKSPACE_ID`, `OPERATOR_IDENTITY`, and a reason of at least 8 characters. Use a dedicated direct maintenance connection, never the pooled runtime URL. The script retains minimal token/request usage and scrubbed audit tombstones.

Never put secret values in `NEXT_PUBLIC_*`, logs, screenshots, or committed env files.
