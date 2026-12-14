# Spike 3 — Inline LLM Call on Cloud Run

**Status:** BLOCKED — no GCP project, Cloud Run service, or provider credentials are configured
**Decision:** Do not lock Cloud Run request/CPU assumptions or enable any hosted model.
**Last checked:** 2026-12-14

## Question

Can the MVP safely perform a bounded synchronous model request on Cloud Run while persisting `RUNNING` before work, respecting request-based CPU throttling, and recovering client disconnects or process termination through the run-status endpoint?

## Environment check

| Check | Result | Evidence |
|---|---|---|
| GCP CLI / project | NOT AVAILABLE | Rechecked 2026-12-14: `gcloud` executable is not installed and no project ID is configured. |
| Cloud Run service / region | NOT AVAILABLE | No service or deployment exists. |
| Hosted provider credentials | NOT AVAILABLE | No provider credentials are configured; no paid AI defaults are allowed. |
| Cold/warm latency and CPU/memory | NOT RUN | Requires a deployed service in a selected region. |
| CPU throttling after response | NOT RUN | Requires an actual Cloud Run request-based CPU instance. |
| Disconnect/process termination recovery | NOT RUN | Requires a deployed endpoint plus persisted run state in the target database. |

## Required experiment when access is available

1. Obtain an explicit owner decision for any non-zero-cost GCP/provider resources. Until then, do not provision them.
2. Select and record the target GCP region and allowed test provider/model; use mock output if external inference is not approved.
3. Measure cold and warm API latency, provider time-to-first-token/total time, CPU/memory, and timeout behavior.
4. Force a client disconnect and process termination during a bounded synchronous run. Verify `RUNNING` was persisted before work and `GET /api/v1/brands/:brandId/ai-runs/:runId` reports/reconciles the outcome without SSE or post-response CPU work.
5. Record timeout margins, route hard timeout, provider timeout, recovery outcomes, and resulting cost.

No paid resource or provider call is authorized by this spike report.
