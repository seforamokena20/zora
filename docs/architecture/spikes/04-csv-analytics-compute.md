# Spike 4 — 50,000-Row CSV + Analytics Compute

**Status:** PARTIAL — Phase 2 CSV import and analytics routes plus a bounded analysis worker are implemented; Neon batch/write and deployed-load measurements remain open
**Decision:** Do not accept the CSV/analytics execution architecture until batched Neon writes, worker isolation under service load, and deployed memory/lag limits are measured.
**Last checked:** 2026-12-15

## Refresh run (2026-12-15)

Re-ran the synthetic harness with `node --import tsx scripts/spikes/spike4-analytics.ts` on Node v22.23.2 / macOS arm64. It again processed 50,000 synthetic rows (4,444,496 bytes) and confirmed the formula-cell, worker-budget, and concurrency guards. The refreshed readings were 51.41 ms parsing (~972,523 rows/s), 5.68 ms descriptive summary, 2.10 ms exact rank-sum DP, 76.30 ms for the 100,000-permutation worker, 11.03 ms observed maximum event-loop delay, and 89,325,568 bytes process RSS at the end of the run. These are single-run local synthetic measurements, not peak RSS or service-load measurements; the release gate remains open.

## Local experiment

Ran `tsx scripts/spikes/spike4-analytics.ts` on 2026-12-14 using Node v22.23.2, macOS arm64. The generated fixture contains 50,000 rows and is 4,444,496 bytes (under the 5 MiB hard limit). It is synthetic and created only for this benchmark; the harness removed its temporary fixture after the run.

| Check | Result | Measurement |
|---|---|---|
| Streaming CSV parse at 50k rows | PASS (synthetic fixture) | 53.30 ms; ~938,042 rows/s. |
| Formula-looking cell treated as plain text | PASS | First `views` cell `=2+3` was retained as text and excluded as a numeric measurement. |
| Quoted commas and escaped quotes | PASS (single-line records) | Quoted comma and doubled quote returned as field content. The spike parser does not implement multiline quoted fields and is not production code. |
| Descriptive summary on 50k values | PASS | 6.01 ms; n=49,999, missingCount=1, preserving missing separately from zero. |
| Exact rank-sum critical-value DP | PASS | n=20/group in 2.47 ms; lower index 127, upper 272. |
| 100k seeded Monte Carlo | PASS | Worker-thread execution in 105.66 ms; 100,000 permutations, deterministic p-value 0.610804 for the fixture. |
| Worker-thread event-loop delay | PARTIAL | Monitor maximum 11.05 ms at 10 ms resolution in this short run; repeat under service load. |
| Pairwise budget behavior | PASS | 501 × 500 grid exceeds 250,000 cap and returned `NOT_COMPUTED / ANALYSIS_BUDGET_EXCEEDED`. |
| Simulated concurrency limits | PASS (harness only) | Six jobs yielded max 2 active request slots and max 1 heavy slot. This is not an API load test. |
| Memory / CPU sample | PARTIAL | Final process RSS 89,849,856 bytes (~85.7 MiB), heap used 18.5 MB. CPU time and peak RSS are not measured by this run. |
| Batched parameterized inserts | NOT RUN | Requires an actual PostgreSQL/Neon database; no local server or database URL is available. |
| Confirm pipeline, import CAS, and 500–1,000 row batches | IMPLEMENTED, NOT MEASURED | `POST .../analytics/imports` persists `PROCESSING`, claims/reclaims with `lease_generation`, and writes parameterized `createMany` batches of 500; database duration/concurrency still need measurements. |
| 5 MB boundary | PARTIAL | The production preview handler checks the exact UTF-8 byte length against 5 MiB and the parser enforces 50,000 rows; exact-boundary HTTP requests have not been exercised. |

## Limitations

- The benchmark values below come from a synthetic parser harness. The production strict parser supports escaped quotes, quoted commas, and multiline quoted fields; it has not yet been benchmarked against this fixture.
- Phase 2 now runs `exploratory-location-shift-v1` inside a worker with a 20-second compute budget. The API worker, full cohort handling, cancellation, overall API concurrency, CPU quota behavior, and persistence have not been measured under load.
- No GCP/Cloud Run resource measurements were available.

## Next experiment

With an approved zero-budget-compatible Neon test database, benchmark the implemented confirmation route's 500-row parameterized batches, transaction duration, and import confirmation under concurrency. Then run the analytics route with concurrency 2 and heavy-route semaphore 1, recording peak RSS and event-loop lag under sustained/repeated load. Spike 4 remains a hard release gate.
