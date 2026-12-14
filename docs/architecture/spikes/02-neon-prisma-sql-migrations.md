# Spike 2 — Neon + Prisma + SQL Migrations

**Status:** PARTIAL — Neon connectivity, schema alignment, and core migration behavior passed; rollback/recovery and pooled load behavior remain open
**Decision:** Neon Free in `aws-ap-southeast-1` is viable for continued development. Keep this release gate unchecked until the remaining checks are complete.
**Last checked:** 2026-12-14

## Question

Does the selected zero-budget Neon plan and region support pooled Prisma connections and reviewed SQL features required by ZORA, including explicit transactions, composite tenant foreign keys, triggers, partial unique indexes, and `pgvector` availability?

## Environment

| Check | Result | Evidence |
|---|---|---|
| Neon project | PASS | Owner-selected project `small-fog-31655806` (`zora`), organization `org-lively-dawn-76700013`. |
| Plan and region | PASS | Free `free_v3`; `aws-ap-southeast-1`; PostgreSQL 18.7. No paid resource was provisioned. |
| Development database | PASS | Disposable Neon branch `dev-neon-spike` (`br-empty-snow-biw46ltg`), created from the project branch. Production was not migrated. |
| Connection modes | PASS | Direct owner URL used only for migration tooling; pooled restricted-role URL used for API runtime and pooled checks. No URLs or credentials are stored in this report. |
| Runtime role | PASS | `zora_app` is `NOSUPERUSER`, `NOCREATEROLE`, and `NOBYPASSRLS`; it has app CRUD grants and no schema-creation rights. Its dev URL is stored in ignored `apps/api/.env.neon.local`. |
| Prisma schema | PASS | Prisma CLI 7.10.1 validates `prisma/schema.prisma`; client generated with the Neon adapter. |
| Migration history | PARTIAL | Three migrations, including tenant RLS, are recorded on the restricted runtime endpoint. The recorded checksum for migration 003 differs from the current local SQL file; migration 004 is authored locally to add the missing user self-update policy, but remains unapplied. Reconcile migration provenance before any later Prisma migration deploy. |
| Core DDL | PASS | Phase 1 core and reserved tables, workspace-kind immutability, strategy-payload immutability, proposal transition guard, append-only audit trigger, tenant composite FKs, and partial confirmed-fact uniqueness are applied on the dev branch. |
| Pooled API startup | PASS | NestJS API connected to Neon through Prisma's pooled adapter before listening, then `GET /health` returned only `{"status":"ok"}`. The public health response reveals no database details. |
| Pooled transaction/concurrency checks | PASS (database primitives) | Explicit transaction, `SELECT ... FOR UPDATE`, workspace-kind trigger, cross-tenant composite-FK rejection, audit append-only trigger, rollback, lease CAS, and stale-write fencing passed on the pooled connection. Concurrent backend distribution observed 10 backend PIDs; see [Spike 5](05-neon-transaction-pooling-concurrency.md). |
| `pgvector` | PASS (available) | Neon reports extension version 0.8.7 available. It was not installed because MVP does not require it. |
| Prisma schema diff | PASS | `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` reports no difference after adding the relational-alignment migration. |
| Migration DDL rollback | PASS (SQL transaction) | Both migrations created 19 tables in an isolated schema inside one transaction; `ROLLBACK` removed the schema. Prisma migration-engine recovery after a partial failure was not tested. |
| Neon query latency | PARTIAL | Local Node process, pooled endpoint, 50 sequential warm `SELECT 1` queries: cold first query 516.6 ms; warm p50 85.4 ms; warm p95 166.5 ms. This is not a deployed API or region baseline. |
| RLS behavior under pooler | PASS (isolated prototype) | A scratch table with `FORCE ROW LEVEL SECURITY` passed workspace isolation, `CUSTOMER`/`DEMO` separation, transaction-local context reset, and cross-tenant write rejection using the restricted `zora_app` role. The probe schema was removed. |
| App-table RLS policies | PARTIAL (pooled role smoke) | `zora_app` has `rolsuper=false`, `rolbypassrls=false`; the product tables and named tenant policies are present. A rollback-only transaction verified CUSTOMER workspace and brand creation, cross-tenant SELECT suppression, cross-tenant INSERT rejection, and transaction-local context reset. The broader scratch-table CUSTOMER/DEMO isolation probe also passed. The live policy set lacks `users_self_update`; the API now uses insert-if-absent followed by a self-select, and migration 004 adds the missing update policy. The migration 003 checksum mismatch remains unresolved. |
| Migration recovery | NOT RUN | No partial-failure recovery drill was performed with Prisma Migrate. |
| Pool limits and latency | NOT MEASURED | No bounded connection-load or latency benchmark was performed. |

## Result and remaining work

The selected Neon Free plan and region support the app's development connection path and the tested PostgreSQL primitives. Runtime uses the pooled Neon adapter; Prisma migrations use a direct URL. Three migrations are recorded on the development endpoint, but migration 003's stored checksum differs from the current local SQL file, so the migration history is not yet reconciled.

This does not close the release gate. Reconcile the migration 003 checksum discrepancy, then apply migration 004 and reconfirm Prisma migration status/schema diff using a dev-only direct URL. Test Prisma Migrate recovery after a partial failure, measure connection behavior under expected concurrency, and finish the transaction-pooling race tests in [Spike 5](05-neon-transaction-pooling-concurrency.md). Do not run these migrations against production as a substitute for a reviewed rollout.
