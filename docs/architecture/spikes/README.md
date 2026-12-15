# Phase 0 Spike Status

| Spike | Status | Current gate |
|---|---|---|
| 1. Clerk JWT verification | Partial | Generated-key NestJS/JWKS tests pass; live Clerk issuer/audience and deployed measurements remain. |
| 2. Neon + Prisma + SQL migrations | Partial | Neon dev endpoint, restricted runtime role, three recorded migrations, pooled API health, SQL rollback, RLS scratch probe, transaction/FK/trigger smoke, and pgvector availability pass. Product RLS passed a rollback-only pooled-role isolation/context-reset smoke; context-aware API routes build. Live policies lack `users_self_update`; migration 004 is local and unapplied. Reconcile migration 003's checksum mismatch before future deploys. Recovery and concurrent-load measurements remain. |
| 3. Inline LLM on Cloud Run | Blocked | Needs GCP project/region; any paid resource or hosted model requires explicit owner decision. |
| 4. 50k-row CSV + analytics compute | Partial | Local synthetic parser/compute checks pass and the Phase 2 import/analytics routes plus worker are implemented; Neon batch/write and deployed worker/load measurements remain. |
| 5. Neon transaction-pooling controls | Partial (release gate remains open) | Repeated pooled row-lock, CAS, deletion-fence SQL races pass and concurrent backend distribution is observed; single-client reassignment and API workflow tests remain. |
| Latency/region baseline | Partial | Local pooled Neon query latency measured; deployed Browser→API, Cloud Run cold start, and model timings need approved deployment/provider access. |

Spike reports and the Spike 4 harness are in this directory. The Phase 0 TODO items remain unchecked until their reports contain the live measurements and release-gate evidence required by the project guide.
