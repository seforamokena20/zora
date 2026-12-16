# ZORA — Project & Engineering Guide for AI Agents

> **Normative Specification:** [`docs/architecture/ZORA — Technical Architecture & Engineering Specification - Google Docs.pdf`](docs/architecture/ZORA%20—%20Technical%20Architecture%20%26%20Engineering%20Specification%20-%20Google%20Docs.pdf) (**v1.0**, supersedes v1.5 in full).
> Whenever code or older notes conflict with the v1.0 PDF, the v1.0 PDF is authoritative.
> **Agent handoff:** Read [`docs/AGENT_HANDOFF.md`](docs/AGENT_HANDOFF.md) for current repository status, verified local checks, and ordered remaining work. `TODO.md` is gitignored and is only a local checklist.

---

## 1. Product & Architecture Thesis

**ZORA** is an evidence-led AI Social Media Strategist and marketing decision workspace.

- **NestJS owns product workflows and business authority.**
- **Deterministic TypeScript owns all metrics, cohorts, and statistical findings.**
- **AI generates hypotheses, explanations, and proposals only** — never authoritative metric findings, database mutations, or approvals.
- **Honest uncertainty:** ZORA must comfortably surface `INSUFFICIENT` evidence (`"There is not enough comparable data to recommend a change."`) rather than fabricating certainty.

---

## 2. Current Repository State vs. Target Architecture

### Implemented Today
1. **Frontend Prototype (`src/`)** — Vite + React 19 + TypeScript + Tailwind CSS v4:
   - [src/App.tsx](src/App.tsx) — Main shell, in-memory session state, workspace/brand lifecycle, and 8-screen navigation.
   - [src/types/zora.ts](src/types/zora.ts) — Domain types aligned with v1.0 PDF enums & state machines.
   - [src/lib/api-client.ts](src/lib/api-client.ts) — In-memory auth session (never `localStorage`), `Idempotency-Key` generator, SHA-256 helpers, allowlisted models, §4.4–§4.5 RBAC/approval policy, §9.4 (9a) AI prose validator, and `simulatedRequest` mock transport.
   - [src/data/seed.ts](src/data/seed.ts) — Synthetic `DEMO` (`Vespera Skincare`) and `CUSTOMER` (`Atelier Solis`) seed data.
   - `src/components/screens/` — `OverviewScreen.tsx`, `BrandIntelligenceScreen.tsx`, `StrategyStudioScreen.tsx`, `AnalyticsScreen.tsx`, `RecommendationsScreen.tsx`, `ExperimentsScreen.tsx`, `ApprovalsScreen.tsx`, `SettingsScreen.tsx`.
   - `src/components/overlays/` — `CsvImportModal.tsx`, `EvidenceDrawer.tsx`.
   - `src/components/auth/` — `AuthGateway.tsx`.
   - `src/components/ui/` — `Badges.tsx` (`ConfidenceBadge`, `MockOutputBadge`, `StatusTag`, `RoleTag`, `EvidenceRoleTag`).
2. **Monorepo & Deterministic Domain Package (`packages/domain/`):**
   - [pnpm-workspace.yaml](pnpm-workspace.yaml), [turbo.json](turbo.json).
   - `packages/domain/src/` (`@zora/domain`) — Pure TypeScript deterministic library implementing:
     - `maturity.ts` (`maturity-policy-v2`: 30 complete days at `observed_at`)
     - `exploratory-location-shift.ts` (`exploratory-location-shift-v1`: Hodges–Lehmann shift, Mann–Whitney U exact DP & 100k seeded Monte Carlo permutation, classical HL rank-sum 95% CI, Wilson 95% proportion CI, `NOT_COMPUTED` vs `INSUFFICIENT`)
     - `rbac.ts` (§4.4–§4.5 permission matrix & solo/two-person approval rules)
     - `recommendations.ts` (§9.4 deterministic finding templates & 9a allowlist validator)
     - `experiments.ts` (§7 deterministic sample-size & duration planner)
   - `packages/domain/tests/domain.test.ts` — Boundary unit tests.
3. **Engineering Checklist:** `TODO.md` (gitignored in `.gitignore`) tracks Phase 0 through Phase 5 & production readiness.
4. **Backend foundation (local implementation; runtime acceptance incomplete):**
   - `apps/api/` — NestJS API with Clerk JWT/JWKS auth, workspace/brand/member and immutable memory routes, strategy/approval workflows, CSV and analytics/recommendation workflows, experiments, provider credentials, guarded BYOK strategy/recommendation proposals, workspace deletion fencing, and centralized idempotency/usage reservations. The Next.js page configures the in-memory API client, but most Vite screens still use prototype state.
   - `packages/domain/` — deterministic CSV parser, metric definitions, maturity/exploratory engine, recommendation validator, and experiment planner. Build this workspace package before compiling or running the API.
   - `packages/db/` + `prisma/` — Prisma 7 Neon adapter, tenant schema, local SQL migrations, restricted `zora_app` runtime connection, transaction-local actor/workspace context, and an operator erasure path retaining usage/audit tombstones. Local migrations 004–007 remain unapplied to Neon. Migration 003 has a recorded checksum mismatch; reconcile it before any remote migration and never use an unverified direct URL.
   - `packages/contracts/` — Zod request/response schemas with generated OpenAPI and JSON Schema artifacts under `dist/`; keep new API request schemas and paths in sync.
   - BYOK is implemented locally with fixed provider endpoints, DNS/IP validation and pinning, bounded requests, explicit confirmation, and nonzero workspace caps. No live provider request has been made. Production Secret Manager delivery and privileged erasure-role verification remain open. CSV preview needs `CSV_PREVIEW_SIGNING_KEY` (at least 32 bytes).

### Target Production Stack (§0, §16 — Not Yet Built)
- **Monorepo:** `apps/web` (Next.js App Router on Vercel — non-commercial Hobby only during private dev), `apps/api` (NestJS on GCP Cloud Run `zora-api`), `packages/{db,domain,contracts,api-client,ui,design-tokens,observability}`, `prisma/` (Neon PostgreSQL Free + Prisma + reviewed raw SQL migrations), `infra/`, `.github/workflows/`. The app and shared package shells exist locally; customer screens are not fully API-backed, full integration/E2E suites are unfinished, and CI/deployment have not been accepted.
- **Contracts:** Canonical TypeScript/Zod schemas in `packages/contracts`, publishing OpenAPI / JSON Schema.

---

## 3. Visual Design System (Do Not Alter)

Keep the existing **warm paper & ink** UI/UX style across both `DEMO` and `CUSTOMER` workspaces:
- **Background (`--color-med-stone`):** `#F6EFE6`
- **Cards (`--color-med-card`):** `#FFFBF5`
- **Primary Ink (`--color-med-ink`):** `#2C2621`
- **Muted Ink (`--color-med-muted`):** `#6B5F55`
- **Borders (`--color-med-border`):** `#E4D8C8`
- **Accent / Terracotta (`--color-med-terra`):** `#A8442A`
- **Olive / Positive (`--color-med-olive` / `-ink`):** `#E3EAD8` / `#263B1E`
- **Honey / Amber (`--color-med-honey` / `-ink`):** `#F5E2B8` / `#593E0A`
- **Typography:** `Fraunces` (serif display/numbers), `Plus Jakarta Sans` (UI sans), `Space Mono` (hashes/codes), `.tabular-nums`.
- **Demo UI rule:** Do **not** build a separate theme/layout for `DEMO` workspaces — keep the same warm paper & ink layout while displaying `SAMPLE DATA — NOT A REAL BRAND` and `MOCK OUTPUT` labels clearly.

---

## 4. Non-Negotiable Engineering Rules (v1.0 Spec)

### Execution & Cost Controls (§0.1, §2.1, §3, §18)
1. **Zero-budget target (`₹0/month`):** Never provision paid cloud resources or enable paid AI defaults without an explicit owner decision.
2. **Synchronous bounded MVP handlers only:** Never return `202 Accepted` and continue CPU-bound work after the response (Cloud Run throttles post-response CPU). Persist `RUNNING` / `PROCESSING` state *before* work and recover disconnects via `GET /api/v1/brands/:brandId/ai-runs/:runId` (`1s, 2s, 3s, 5s` polling backoff, **no SSE**) and `GET /api/v1/brands/:brandId/analytics/imports/:id`.
3. **No async infrastructure in MVP:** No Cloud Tasks, `outbox_events`, `tasks`, `task_attempts`, Redis, BullMQ, pg-boss, Cloud SQL, GCS object storage, or LangGraph until Phase 4/5 ADRs and benchmarks justify them.

### Auth, Tenant Isolation & RBAC (§4, §5.1–§5.4, §12.1, §14.1)
4. **Clerk JWT/JWKS + In-Memory Tokens:** Browser sends `Authorization: Bearer <token>`. Never store tokens in `localStorage`/`sessionStorage` or secrets in `NEXT_PUBLIC_*`.
5. **Single-path authorization:** Every tenant-owned row carries `workspace_id NOT NULL`; every brand-scoped row carries `brand_id NOT NULL` with composite FKs. Access to a brand comes exclusively from `workspace_members` (`OWNER | ADMIN | EDITOR | VIEWER`); no brand-level ACLs in MVP.
6. **Demo isolation:** `workspaces.kind` (`CUSTOMER | DEMO`) is immutable via DB trigger. `DEMO` data must never enter `CUSTOMER` queries or analytics.
7. **Approval policy (§4.5, §5.12):**
   - `OWNER` & `ADMIN` may approve `STRATEGY_VERSION`, `RECOMMENDATION`, and `EXPERIMENT` (self-approval permitted **only** in 1-member solo workspaces for low-risk non-executing drafts; multi-member workspaces enforce 2-person review).
   - `EDITOR` may approve **only** non-authored low-risk `STRATEGY_VERSION` / `RECOMMENDATION` in multi-member workspaces — **never** `EXPERIMENT`.
   - `VIEWER` cannot mutate, request approval, or invoke AI.
   - Approvals bind to `(subject_type, subject_id, subject_version, payload_hash SHA-256)`.
8. **Immutable Brand Memory (§5.4):** AI cannot write `brand_facts`. AI writes `brand_fact_proposals`; human confirmation atomically creates a `CONFIRMED` fact and a new `brand_memory_versions` snapshot.
9. **Controlled erasure (§14.1):** Workspace deletion transitions `ACTIVE → DELETING → DELETED`, increments `write_generation`, fences in-flight final commits, revokes BYOK keys, deletes tenant content in FK-safe order, and retains minimal `usage_reservations` billing metadata on a workspace tombstone until retention expiry.

### AI, BYOK, SSRF & Idempotency (§5.15, §8, §12.2–§12.3)
10. **BYOK + Mock only:** No free hosted AI default in MVP. External LLM calls require `workspaces.ai_enabled = true`, an active BYOK credential, allowlisted model, and explicit user cost confirmation. Local model endpoints (e.g., Ollama) are **development-only and disabled in production**. Mock outputs must always display `MOCK OUTPUT`.
11. **BYOK encryption & SSRF:** Envelope-encrypt keys with per-credential DEK (`AES-256-GCM`, AAD `zora|provider_credential|workspace_id|credential_id|provider`, wrapped by KMS or Secret Manager `PROVIDER_ENCRYPTION_MASTER_KEY`). Production provider endpoints use a strict HTTPS allowlist with DNS/IP pinning blocking loopback/private/link-local/metadata IPs. Never log or return keys.
12. **Idempotency & Fail-Closed AI (§5.15):** `lease_duration = route_hard_timeout + 30s`; provider timeout strictly below `route_hard_timeout`. Imports may be safely reclaimed via `lease_generation` CAS. **AI calls never auto-reclaim/retry** after ambiguous timeouts — fail closed to `ai_runs.status=FAILED`, `error_code=PROVIDER_OUTCOME_UNKNOWN`, and `usage_reservations.status=OUTCOME_UNKNOWN` (token/request accounting only, no currency gating).

### Analytics, Statistical Policy & Evidence Truth Rule (§5.7–§5.11, §6, §7, §9.4, §10)
13. **CSV Import:** Hard **5 MB** and **50,000-row** synchronous limit; formula cells (`=`, `+`, `-`, `@`) treated as plain text; mandatory user-entered `observed_at` (never defaulted to import time); short-lived signed preview token bound to file SHA-256 + `observed_at` + `mapping_version` + workspace/brand/actor (`409 PREVIEW_FILE_MISMATCH` on mismatch); corrections use archive-and-reimport (`ARCHIVED`), no supersession chains.
14. **Maturity & Comparability (`maturity-policy-v2`):** Mature = ≥ 30 complete days old at `observed_at`. `TOO_NEW`, `AGE_UNKNOWN`, `WINDOW_UNKNOWN`, and unconfirmed AI tags (`SUGGESTED`/`PENDING`) are excluded from comparisons. Never sum cumulative snapshots across different `observed_at` values; always distinguish missing (`null`) from `0`.
15. **Exploratory Method (`exploratory-location-shift-v1`):** Requires ≥ 20 distinct mature posts per group, same platform/metric/window, explicit denominator, and human-confirmed tags. Uses bounded-chunk Hodges–Lehmann location shift, two-sided Mann–Whitney U (exact DP or 100k seeded Monte Carlo permutation), and classical finite-sample rank-sum 95% CI. Confidence is only `LOW` or `INSUFFICIENT` — never `MODERATE`/`HIGH`, never causal, never confirmatory significance badges.
16. **`NOT_COMPUTED` vs `INSUFFICIENT`:** Compute/grid budget exhaustion sets `computation_status = NOT_COMPUTED` (`ANALYSIS_BUDGET_EXCEEDED`), never `INSUFFICIENT`.
17. **Evidence Truth Rule (§9.4 9a):** `analysis_results` → `evidence_items` must exist before `recommendations`. NestJS fills `finding` deterministically from stored values. Model-authored `hypothesis`, `rationale`, and `suggested_action` are rejected if they contain unallowlisted numbers/dates, unsupported evidence IDs, or comparative/causal language (`higher`, `lower`, `outperforms`, `better`, `worse`, `increased`, `decreased`, `caused`).

---

## 5. Explicit MVP Exclusions (§0.2 — Do Not Build in Phases 1–3)

- Social account OAuth integrations or automated publishing (`social_accounts` & `webhook_events` schemas are reserved only).
- Document upload, PDF parsing, OCR, malware scanning, or `pgvector` RAG pipelines.
- `content_items` / Content Studio endpoints or `CONTENT_ITEM` approval subjects.
- Confirmatory comparison families, `analysis_plans`, `analysis_plan_families`, manifest hashes, Holm correction, or blocked inference tests (Phase 5 only, requires ADR).
- Cloud Tasks, `outbox_events`, `tasks`, `task_attempts`, Redis, BullMQ, pg-boss, Cloud SQL, GCS, or LangGraph (Phase 4/5 only).

---

## 6. Common Commands

```bash
# Root frontend (Vite + React prototype)
npm run dev       # Starts Vite dev server on http://localhost:3000
npm run lint      # TypeScript check (tsc --noEmit)
npm run build     # Production Vite bundle

# Deterministic domain package (@zora/domain)
./node_modules/.bin/tsc -p packages/domain/tsconfig.json
./node_modules/.bin/tsx --test packages/domain/tests/domain.test.ts
```

---

## 7. Next Engineering Milestones

Follow `TODO.md` strictly in order and keep `docs/AGENT_HANDOFF.md` current:
1. **Phase 0:** Close live Clerk, Neon checksum/recovery, pooled concurrency, production-path CSV, and region/latency release gates. Spikes 4 and 5 are hard release gates.
2. **Phase 1:** Validate local workflows and the privileged erasure path; finish production Secret Manager/key operations and migration reconciliation before remote deployment.
3. **Phase 2–3:** Complete API-backed frontend workflows, recommendation/experiment integration acceptance, and deterministic evidence boundary checks.
4. **Verification & Launch:** Remaining integration scenarios, prompt-injection fixtures, Playwright E2E (12 flows), CI execution/secret scanning, operational recovery, Cloud Run and cost controls only after owner approval, and India DPDP Act readiness.
5. **Phase 4/5:** Keep deferred until measured need, a dedicated ADR, and required owner decisions are in place.
