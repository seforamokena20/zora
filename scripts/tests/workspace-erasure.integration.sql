BEGIN;

INSERT INTO users (id, clerk_subject, display_name)
VALUES ('30000000-0000-4000-8000-000000000001', 'erasure-test-owner', 'Erasure Test Owner');
INSERT INTO workspaces (id, name, slug, created_by, kind, status, write_generation, deletion_started_at)
VALUES ('30000000-0000-4000-8000-000000000002', 'Erase me', 'erase-me-integration', '30000000-0000-4000-8000-000000000001', 'CUSTOMER', 'DELETING', 2, now());
INSERT INTO workspace_members (workspace_id, user_id, role, status)
VALUES ('30000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001', 'OWNER', 'ACTIVE');
INSERT INTO brands (id, workspace_id, name, industry, description)
VALUES ('30000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000002', 'Private Brand', 'Test', 'Must be erased');
INSERT INTO brand_facts (id, workspace_id, brand_id, fact_key, value_json, provenance, created_by)
VALUES ('30000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000003', 'private_fact', '{"secret":"erase"}', 'USER_PROFILE', '30000000-0000-4000-8000-000000000001');
INSERT INTO brand_memory_versions (id, workspace_id, brand_id, version, source, change_summary, created_by)
VALUES ('30000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000003', 1, 'USER_PROFILE', 'Private snapshot', '30000000-0000-4000-8000-000000000001');
INSERT INTO memory_version_facts (workspace_id, brand_id, memory_version_id, fact_id)
VALUES ('30000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000004');
INSERT INTO content_pillars (id, workspace_id, brand_id, name, normalized_name)
VALUES ('30000000-0000-4000-8000-000000000006', '30000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000003', 'Private pillar', 'private pillar');
INSERT INTO usage_reservations (workspace_id, actor_id, provider, model, reserved_input_tokens, reserved_output_tokens, reserved_requests, status, lease_generation, workspace_write_generation)
VALUES ('30000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001', 'OPENAI', 'gpt-4o-mini', 12, 8, 1, 'RESERVED', 1, 2);
INSERT INTO audit_events (workspace_id, brand_id, actor_type, actor_id, action, resource_type, resource_id, metadata_json)
VALUES ('30000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000003', 'USER', '30000000-0000-4000-8000-000000000001', 'PRIVATE_ACTION', 'BRAND', '30000000-0000-4000-8000-000000000003', '{"private":"value"}');

DO $$
DECLARE target_workspace uuid := '30000000-0000-4000-8000-000000000002';
DECLARE purge_table text;
BEGIN
  UPDATE usage_reservations
  SET actor_id = NULL, ai_run_id = NULL, idempotency_record_id = NULL,
      estimated_cost_display = NULL,
      status = CASE WHEN status = 'RESERVED' THEN 'OUTCOME_UNKNOWN'::usage_reservation_status ELSE status END,
      settled_at = COALESCE(settled_at, now())
  WHERE workspace_id = target_workspace;

  FOREACH purge_table IN ARRAY ARRAY[
    'experiment_assignments', 'experiment_planned_slots', 'experiment_variants', 'experiments',
    'recommendation_evidence', 'recommendations', 'evidence_items', 'analysis_results',
    'post_pillar_tags', 'metric_snapshots', 'csv_import_rows', 'csv_imports',
    'published_posts', 'content_pillars', 'strategy_versions', 'approvals', 'strategies',
    'ai_run_events', 'ai_runs', 'brand_fact_proposals', 'memory_version_facts', 'brand_memory_versions',
    'brand_facts', 'provider_credentials', 'webhook_events', 'social_accounts'
  ] LOOP
    EXECUTE format('DELETE FROM %I WHERE workspace_id = $1', purge_table) USING target_workspace;
  END LOOP;

  PERFORM zora_scrub_workspace_audit(target_workspace);
  DELETE FROM brands WHERE workspace_id = target_workspace;
  DELETE FROM idempotency_records WHERE workspace_id = target_workspace;
  DELETE FROM workspace_members WHERE workspace_id = target_workspace;
  INSERT INTO audit_events (workspace_id, actor_type, action, resource_type, resource_id, metadata_json)
  VALUES (target_workspace, 'OPERATOR', 'WORKSPACE_ERASURE_COMPLETED', 'WORKSPACE', target_workspace, '{"operator":"integration","reason":"erasure integration test"}');
  UPDATE workspaces SET status = 'DELETED', ai_enabled = false, name = 'Deleted workspace',
    slug = 'deleted-' || target_workspace::text, created_by = NULL, deleted_at = now()
    WHERE id = target_workspace AND status = 'DELETING';

  IF EXISTS (SELECT 1 FROM brands WHERE workspace_id = target_workspace)
    OR EXISTS (SELECT 1 FROM brand_facts WHERE workspace_id = target_workspace)
    OR EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = target_workspace)
    OR NOT EXISTS (SELECT 1 FROM workspaces WHERE id = target_workspace AND status = 'DELETED')
    OR NOT EXISTS (SELECT 1 FROM usage_reservations WHERE workspace_id = target_workspace AND status = 'OUTCOME_UNKNOWN' AND reserved_input_tokens = 12 AND reserved_output_tokens = 8 AND actor_id IS NULL)
    OR EXISTS (SELECT 1 FROM audit_events WHERE workspace_id = target_workspace AND metadata_json ? 'private')
  THEN RAISE EXCEPTION 'Workspace erasure invariant failed.'; END IF;
END $$;

ROLLBACK;
