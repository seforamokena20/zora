# Infrastructure

Deployment manifests are intentionally not provisioned yet. The MVP target is zero monthly cost, so do not create paid GCP, Vercel, or Neon resources. Keep future environment-specific definitions under `gcp/`, `vercel/`, and `docker/` and require an owner decision before enabling billable services.
