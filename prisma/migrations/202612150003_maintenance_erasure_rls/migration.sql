-- Allow the non-superuser table/schema owner (e.g., neondb_owner) and dedicated
-- BYPASSRLS maintenance connections to run cross-tenant erasure, stale-run recovery,
-- and synthetic DEMO seeding without requiring SUPERUSER, while keeping RLS strictly
-- enforced for the non-owner runtime role (zora_app).

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'users', 'workspaces', 'workspace_members', 'brands',
    'brand_facts', 'brand_fact_proposals', 'brand_memory_versions', 'memory_version_facts',
    'strategies', 'strategy_versions', 'ai_runs', 'ai_run_events', 'usage_reservations',
    'idempotency_records', 'provider_credentials', 'approvals', 'audit_events',
    'social_accounts', 'webhook_events',
    'content_pillars', 'published_posts', 'post_pillar_tags', 'csv_imports', 'csv_import_rows',
    'metric_snapshots', 'analysis_results', 'evidence_items', 'recommendations',
    'recommendation_evidence', 'experiments', 'experiment_variants',
    'experiment_planned_slots', 'experiment_assignments'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY', table_name);
  END LOOP;
END $$;
