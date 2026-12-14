# Spike 5 — Neon Transaction-Pooling Concurrency Controls

**Status:** PARTIAL — concurrent lock/CAS/deletion-fence checks passed; backend reassignment and application workflow evidence remain
**Decision:** Do not yet approve the full transaction-pooling concurrency design.
**Last checked:** 2026-12-14

## Question

Do `SELECT ... FOR UPDATE`, database triggers, `write_generation` deletion fencing, `lease_generation` compare-and-swap, and final fenced commits behave correctly under Neon transaction pooling and forced pooler connection reassignment without session-level advisory locks or session variables?

## Environment and evidence

| Check | Result | Evidence |
|---|---|---|
| Neon pooled connection | PASS | Used the pooled URL for Prisma adapter runtime and a `psql` explicit-transaction smoke test on dev branch `dev-neon-spike`. |
| `SELECT ... FOR UPDATE` | PASS | A row lock was acquired within an explicit pooled transaction; the competing-client wait is measured in the row below. |
| Database triggers | PASS (primitive) | Workspace kind immutability and append-only audit trigger rejected forbidden writes. |
| Composite tenant FK | PASS | Cross-workspace/brand mismatch was rejected by the composite FK. |
| Transaction rollback | PASS | Smoke fixture writes were rolled back and left no data behind. |
| Competing-client row-lock wait | PASS (4 runs) | `scripts/spikes/spike5-pooler-concurrency.ts` observed 1,580–1,738 ms wait while a competing pooled update waited for a transaction holding `FOR UPDATE`. |
| Lease generation CAS | PASS (4 runs) | Simultaneous updates from two transactions admitted exactly one claimant (`1` then `0` rows affected) in each run. |
| `write_generation` deletion fence | PASS (4 runs, SQL-level) | Deletion changed workspace to `DELETING`, generation 2; a delayed final-write predicate using expected generation 1 affected zero rows. |
| Pooled backend distribution | PASS (concurrent) | 32 concurrent independent queries observed 10 backend PIDs in each run. |
| Sequential backend reassignment | NOT OBSERVED | 40 sequential one-query transactions on one Prisma client all reported the same backend PID. Reassignment between transactions was not demonstrated. |
| Concurrent API deletion workflow | NOT RUN | The database-level stale commit race passed, but NestJS has no workspace deletion/final-commit service yet. |
| Session-level state dependency | PARTIAL | The spike SQL uses no advisory locks or session variables. Application-wide absence cannot be established until the services exist. |

Run the repeatable check after building `@zora/db` and exporting the pooled development `DATABASE_URL`:

```bash
pnpm --filter @zora/db build
pnpm --filter @zora/db spike5:pooler
```

## Result and remaining work

Neon's pooled endpoint passed repeated two-client row-lock, lease-CAS, and SQL-level deletion-fence races. Concurrent queries distributed across ten pool backends, but a sequential single-client probe stayed on one backend. No test established reassignment between transactions for the same client, and the application-level deletion workflow does not exist yet.

This is still a hard release gate. Once idempotency and deletion fencing services exist, rerun the races through those services, provoke reassignment for a single client across transactions or document a reliable pooler reassignment mechanism, and verify no stale commits, duplicate lease owners, or session-level state assumptions. Keep Spike 5 unchecked until then.
