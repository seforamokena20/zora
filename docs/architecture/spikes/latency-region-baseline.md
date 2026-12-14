# Latency and Region Baseline

**Status:** PARTIAL — local API-to-Neon measurements are available; deployed regional measurements remain blocked
**Last checked:** 2026-12-14

The checklist requires Browser → API p50/p95, API → Neon query latency, hosted-model TTFT/total latency, and cold-start latency for candidate regions such as `asia-south1` and `us-central1`.

No Cloud Run deployment or approved hosted model credentials are configured, and no paid resource was created. A local Node process queried the Neon project in `aws-ap-southeast-1` for 50 sequential warm pooled `SELECT 1` queries: first query 516.6 ms, warm p50 85.4 ms, warm p95 166.5 ms. These numbers include this machine's network path and are not a deployed regional baseline. Browser → API, deployed cold starts, and model TTFT/total latency remain unmeasured. Once a project and cost decision are available, run probes in each candidate region and record sample count, warm/cold conditions, database plan, and model/provider settings.
