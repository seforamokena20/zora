# Phase 4/5 readiness decision

**Date:** 2026-12-15  
**Status:** Defer; no implementation approval  
**Scope:** Appendix C asynchronous execution and Phase 5 confirmatory/commercial expansion

## Decision

Keep the MVP synchronous and bounded. Do not add Cloud Tasks, Cloud Scheduler, GCS, malware scanning, a paid/default hosted model, OCR/document ingestion, social OAuth/publishing, or confirmatory inference in this repository at this time.

## Evidence and constraints

- The v1.0 project guide requires measured need and a dedicated ADR before Phase 4/5 and sets a ₹0/month target. No deployed Cloud Run measurements or production-scale workload evidence are available.
- The refreshed Spike 4 run is local and synthetic. It completed the 50k-row parse in 51.41 ms and the 100k permutation worker in 76.30 ms, with 11.03 ms maximum event-loop delay and 89.3 MB end-of-run RSS. This does not demonstrate an asynchronous execution need or production service capacity.
- Phase 0 hard gates remain open: live Clerk verification, Neon migration checksum reconciliation/recovery, pooled concurrency races through API workflows, Neon batch-write measurements, and deployed latency/region measurements.
- Phase 5 requires decisions and external work that are not evidenced here: funded model spend and hard caps, platform OAuth/app review, legal/privacy review, and staging/restore drills.

## Revisit criteria

Open a scoped ADR when a completed workload benchmark shows synchronous route limits are insufficient, or when a Phase 5 product requirement is approved with its funding, data protection, provider/app review, and operational owners. The ADR must identify the exact feature, zero-cost impact, rollback path, and acceptance measurements. Until then, the deferred-phase checklist remains open.
