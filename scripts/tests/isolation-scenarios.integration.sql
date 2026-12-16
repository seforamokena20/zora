\set ON_ERROR_STOP on

-- Disposable-database scenario checks for tenant isolation, revocation, evidence
-- constraints, idempotency uniqueness, and immutability guards beyond the RLS
-- smoke fixtures. Every mutation scenario rolls back; only the fixture rows at
-- the top of this file are committed for this throwaway database run.

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO zora_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO zora_app;

INSERT INTO users (id, clerk_subject, display_name) VALUES
  ('40000000-0000-4000-8000-000000000001', 'scenario-owner', 'Scenario Owner'),
  ('40000000-0000-4000-8000-000000000002', 'scenario-viewer', 'Scenario Viewer');

INSERT INTO workspaces (id, name, slug, created_by, kind) VALUES
  ('41000000-0000-4000-8000-000000000001', 'Scenario Customer', 'scenario-customer', '40000000-0000-4000-8000-000000000001', 'CUSTOMER'),
  ('41000000-0000-4000-8000-000000000002', 'Scenario Demo', 'scenario-demo', '40000000-0000-4000-8000-000000000001', 'DEMO');

INSERT INTO workspace_members (workspace_id, user_id, role, status) VALUES
  ('41000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'OWNER', 'ACTIVE'),
  ('41000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', 'VIEWER', 'ACTIVE'),
  ('41000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000001', 'OWNER', 'ACTIVE');

INSERT INTO brands (id, workspace_id, name, industry, description) VALUES
  ('42000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000001', 'Customer Brand A', 'Retail', 'Scenario fixture.'),
  ('42000000-0000-4000-8000-000000000003', '41000000-0000-4000-8000-000000000001', 'Customer Brand B', 'Retail', 'Scenario fixture.'),
  ('42000000-0000-4000-8000-000000000002', '41000000-0000-4000-8000-000000000002', 'Demo Brand', 'Retail', 'Scenario fixture.');

-- 1. VIEWER may read but cannot mutate brand rows or insert facts.
BEGIN;
SET LOCAL ROLE zora_app;
SELECT set_config('zora.clerk_subject', 'scenario-viewer', true);
SELECT set_config('zora.actor_user_id', '40000000-0000-4000-8000-000000000002', true);
SELECT set_config('zora.workspace_id', '41000000-0000-4000-8000-000000000001', true);
SELECT set_config('zora.workspace_kind', 'CUSTOMER', true);
DO $$
DECLARE changed integer;
BEGIN
  IF (SELECT count(*) FROM brands WHERE workspace_id = '41000000-0000-4000-8000-000000000001') <> 2 THEN
    RAISE EXCEPTION 'viewer should read both customer brands';
  END IF;

  UPDATE brands SET name = 'Viewer Edit' WHERE id = '42000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 0 THEN
    RAISE EXCEPTION 'viewer brand update unexpectedly matched rows' USING ERRCODE = 'P0002';
  END IF;
  IF (SELECT name FROM brands WHERE id = '42000000-0000-4000-8000-000000000001') <> 'Customer Brand A' THEN
    RAISE EXCEPTION 'viewer brand update persisted' USING ERRCODE = 'P0002';
  END IF;

  BEGIN
    INSERT INTO brand_facts (workspace_id, brand_id, fact_key, value_json, provenance, created_by)
    VALUES ('41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', 'viewer_fact', '{"x":1}'::jsonb, 'USER_PROFILE', '40000000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'viewer fact insert unexpectedly succeeded' USING ERRCODE = 'P0002';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
ROLLBACK;

-- 2. Membership revocation immediately removes brand access.
BEGIN;
SET LOCAL ROLE zora_app;
SELECT set_config('zora.clerk_subject', 'scenario-owner', true);
SELECT set_config('zora.actor_user_id', '40000000-0000-4000-8000-000000000001', true);
SELECT set_config('zora.workspace_id', '41000000-0000-4000-8000-000000000001', true);
SELECT set_config('zora.workspace_kind', 'CUSTOMER', true);
DO $$
BEGIN
  UPDATE workspace_members SET status = 'SUSPENDED'
  WHERE workspace_id = '41000000-0000-4000-8000-000000000001'
    AND user_id = '40000000-0000-4000-8000-000000000002';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'owner could not suspend viewer' USING ERRCODE = 'P0002';
  END IF;

  PERFORM set_config('zora.clerk_subject', 'scenario-viewer', true);
  PERFORM set_config('zora.actor_user_id', '40000000-0000-4000-8000-000000000002', true);
  IF (SELECT count(*) FROM brands WHERE workspace_id = '41000000-0000-4000-8000-000000000001') <> 0 THEN
    RAISE EXCEPTION 'suspended member retained brand access' USING ERRCODE = 'P0002';
  END IF;
  IF (SELECT count(*) FROM brands WHERE id = '42000000-0000-4000-8000-000000000001') <> 0 THEN
    RAISE EXCEPTION 'suspended member retained direct brand access' USING ERRCODE = 'P0002';
  END IF;
END $$;
ROLLBACK;

-- 3. DEMO and CUSTOMER workspaces never expose each other's brands, and a
-- workspace-kind mismatch yields no brand rows.
BEGIN;
SET LOCAL ROLE zora_app;
SELECT set_config('zora.clerk_subject', 'scenario-owner', true);
SELECT set_config('zora.actor_user_id', '40000000-0000-4000-8000-000000000001', true);
SELECT set_config('zora.workspace_id', '41000000-0000-4000-8000-000000000002', true);
SELECT set_config('zora.workspace_kind', 'DEMO', true);
DO $$
BEGIN
  IF (SELECT count(*) FROM brands WHERE id = '42000000-0000-4000-8000-000000000002') <> 1 THEN
    RAISE EXCEPTION 'demo workspace cannot read its own brand' USING ERRCODE = 'P0002';
  END IF;
  IF (SELECT count(*) FROM brands WHERE id = '42000000-0000-4000-8000-000000000001') <> 0 THEN
    RAISE EXCEPTION 'demo context exposed a customer brand' USING ERRCODE = 'P0002';
  END IF;
  IF (SELECT count(*) FROM brands WHERE workspace_id = '41000000-0000-4000-8000-000000000001') <> 0 THEN
    RAISE EXCEPTION 'demo context exposed customer workspace brands' USING ERRCODE = 'P0002';
  END IF;
END $$;
ROLLBACK;

BEGIN;
SET LOCAL ROLE zora_app;
SELECT set_config('zora.clerk_subject', 'scenario-owner', true);
SELECT set_config('zora.actor_user_id', '40000000-0000-4000-8000-000000000001', true);
SELECT set_config('zora.workspace_id', '41000000-0000-4000-8000-000000000001', true);
SELECT set_config('zora.workspace_kind', 'CUSTOMER', true);
DO $$
BEGIN
  IF (SELECT count(*) FROM brands WHERE id = '42000000-0000-4000-8000-000000000002') <> 0 THEN
    RAISE EXCEPTION 'customer context exposed a demo brand' USING ERRCODE = 'P0002';
  END IF;
  IF (SELECT count(*) FROM brands WHERE workspace_id = '41000000-0000-4000-8000-000000000001') <> 2 THEN
    RAISE EXCEPTION 'customer context did not expose its own brands' USING ERRCODE = 'P0002';
  END IF;

  PERFORM set_config('zora.workspace_kind', 'DEMO', true);
  IF (SELECT count(*) FROM brands WHERE workspace_id = '41000000-0000-4000-8000-000000000001') <> 0 THEN
    RAISE EXCEPTION 'mismatched workspace kind leaked customer brands' USING ERRCODE = 'P0002';
  END IF;
END $$;
ROLLBACK;

-- 4. Composite tenant FKs reject cross-workspace child rows.
BEGIN;
SET LOCAL ROLE zora_app;
SELECT set_config('zora.clerk_subject', 'scenario-owner', true);
SELECT set_config('zora.actor_user_id', '40000000-0000-4000-8000-000000000001', true);
SELECT set_config('zora.workspace_id', '41000000-0000-4000-8000-000000000001', true);
SELECT set_config('zora.workspace_kind', 'CUSTOMER', true);
DO $$
BEGIN
  BEGIN
    INSERT INTO brand_facts (workspace_id, brand_id, fact_key, value_json, provenance, created_by)
    VALUES ('41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000002', 'cross_tenant', '{}'::jsonb, 'USER_PROFILE', '40000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'cross-tenant brand fact insert succeeded' USING ERRCODE = 'P0002';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO content_pillars (workspace_id, brand_id, name, normalized_name)
    VALUES ('41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000002', 'Cross', 'cross');
    RAISE EXCEPTION 'cross-tenant content pillar insert succeeded' USING ERRCODE = 'P0002';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
END $$;
ROLLBACK;

-- 5. Evidence constraints, immutability triggers, idempotency uniqueness, and
-- approval hash binding.
BEGIN;
SET LOCAL ROLE zora_app;
SELECT set_config('zora.clerk_subject', 'scenario-owner', true);
SELECT set_config('zora.actor_user_id', '40000000-0000-4000-8000-000000000001', true);
SELECT set_config('zora.workspace_id', '41000000-0000-4000-8000-000000000001', true);
SELECT set_config('zora.workspace_kind', 'CUSTOMER', true);
DO $$
DECLARE changed integer;
BEGIN
  INSERT INTO analysis_results (id, workspace_id, brand_id, analysis_kind, method_version, computation_status, confidence_label, result_json, diagnostics_json, input_hash)
  VALUES
    ('43000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', 'EXPLORATORY_LOCATION_SHIFT', 'exploratory-location-shift-v1', 'RUNNING', 'INSUFFICIENT', '{"status":"pending"}'::jsonb, '{}'::jsonb, 'input-a'),
    ('43000000-0000-4000-8000-000000000002', '41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000003', 'EXPLORATORY_LOCATION_SHIFT', 'exploratory-location-shift-v1', 'RUNNING', 'INSUFFICIENT', '{"status":"pending"}'::jsonb, '{}'::jsonb, 'input-b');
  UPDATE analysis_results SET computation_status = 'COMPLETED', result_json = '{"status":"done"}'::jsonb
  WHERE id = '43000000-0000-4000-8000-000000000001';

  BEGIN
    UPDATE analysis_results SET result_json = '{"status":"tampered"}'::jsonb
    WHERE id = '43000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'finalized analysis result update succeeded' USING ERRCODE = 'P0002';
  EXCEPTION WHEN raise_exception THEN NULL;
  END;

  INSERT INTO evidence_items (id, workspace_id, brand_id, analysis_result_id, evidence_key, payload_json)
  VALUES
    ('44000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', '43000000-0000-4000-8000-000000000001', 'finding', '{"median":"4.62%"}'::jsonb),
    ('44000000-0000-4000-8000-000000000002', '41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000003', '43000000-0000-4000-8000-000000000002', 'finding', '{"median":"1.94%"}'::jsonb);

  -- evidence_items is append-only: RLS exposes no update/delete policy.
  UPDATE evidence_items SET payload_json = '{"median":"999%"}'::jsonb
  WHERE id = '44000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 0 THEN
    RAISE EXCEPTION 'evidence item update unexpectedly matched rows' USING ERRCODE = 'P0002';
  END IF;
  DELETE FROM evidence_items WHERE id = '44000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 0 THEN
    RAISE EXCEPTION 'evidence item delete unexpectedly matched rows' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO recommendations (id, workspace_id, brand_id, analysis_result_id, finding_json, created_by)
  VALUES ('45000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', '43000000-0000-4000-8000-000000000001', '{"finding":"deterministic"}'::jsonb, '40000000-0000-4000-8000-000000000001');

  BEGIN
    INSERT INTO evidence_items (workspace_id, brand_id, analysis_result_id, evidence_key, payload_json)
    VALUES ('41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', '43000000-0000-4000-8000-000000000002', 'cross_brand', '{}'::jsonb);
    RAISE EXCEPTION 'cross-brand evidence insert succeeded' USING ERRCODE = 'P0002';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;

  BEGIN
    INSERT INTO recommendation_evidence (workspace_id, brand_id, recommendation_id, evidence_item_id)
    VALUES ('41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', '45000000-0000-4000-8000-000000000001', '44000000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'cross-brand recommendation evidence insert succeeded' USING ERRCODE = 'P0002';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;

  INSERT INTO recommendation_evidence (workspace_id, brand_id, recommendation_id, evidence_item_id)
  VALUES ('41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', '45000000-0000-4000-8000-000000000001', '44000000-0000-4000-8000-000000000001');

  -- Idempotency records are unique per (workspace, actor, route, key).
  INSERT INTO idempotency_records (workspace_id, actor_id, route, key, workspace_write_generation, request_hash, expires_at)
  VALUES ('41000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'POST /api/v1/workspaces/:id/brands/:id/analytics/imports', 'import-key-1', 1, 'hash-1', now() + interval '1 hour');
  BEGIN
    INSERT INTO idempotency_records (workspace_id, actor_id, route, key, workspace_write_generation, request_hash, expires_at)
    VALUES ('41000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'POST /api/v1/workspaces/:id/brands/:id/analytics/imports', 'import-key-1', 1, 'hash-2', now() + interval '1 hour');
    RAISE EXCEPTION 'duplicate idempotency key insert succeeded' USING ERRCODE = 'P0002';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;

  -- Strategy versions bind an approval subject to an immutable payload hash.
  INSERT INTO brand_memory_versions (id, workspace_id, brand_id, version, source, change_summary, created_by)
  VALUES ('46000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', 1, 'USER_PROFILE', 'Scenario snapshot', '40000000-0000-4000-8000-000000000001');
  INSERT INTO ai_runs (id, workspace_id, brand_id, workflow, input_json, model_provider, model_name, prompt_hash, contract_version, initiated_by)
  VALUES ('47000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', 'STRATEGY_GENERATION', '{}'::jsonb, 'MOCK', 'mock-v1', 'prompt-hash', 'v1', '40000000-0000-4000-8000-000000000001');
  INSERT INTO strategies (id, workspace_id, brand_id, name)
  VALUES ('48000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', 'Scenario Strategy');
  INSERT INTO strategy_versions (id, workspace_id, brand_id, strategy_id, version, strategy_json, brand_memory_version_id, ai_run_id, model_provider, model_name, prompt_hash, created_by, canonical_payload_hash)
  VALUES ('49000000-0000-4000-8000-000000000001', '41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', '48000000-0000-4000-8000-000000000001', 1, '{"plan":"v1"}'::jsonb, '46000000-0000-4000-8000-000000000001', '47000000-0000-4000-8000-000000000001', 'MOCK', 'mock-v1', 'prompt-hash', '40000000-0000-4000-8000-000000000001', 'hash-v1');

  BEGIN
    UPDATE strategy_versions SET canonical_payload_hash = 'hash-tampered'
    WHERE id = '49000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'strategy version payload hash update succeeded' USING ERRCODE = 'P0002';
  EXCEPTION WHEN raise_exception THEN NULL;
  END;

  INSERT INTO approvals (workspace_id, brand_id, subject_type, subject_id, subject_version, payload_hash, requested_by)
  VALUES ('41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', 'STRATEGY_VERSION', '49000000-0000-4000-8000-000000000001', 'v1', 'hash-v1', '40000000-0000-4000-8000-000000000001');
  IF NOT EXISTS (
    SELECT 1 FROM approvals
    WHERE workspace_id = '41000000-0000-4000-8000-000000000001'
      AND subject_id = '49000000-0000-4000-8000-000000000001'
      AND subject_version = 'v1'
      AND payload_hash = 'hash-v1'
  ) THEN
    RAISE EXCEPTION 'approval version/hash binding was not recorded' USING ERRCODE = 'P0002';
  END IF;

  BEGIN
    UPDATE workspaces SET kind = 'DEMO' WHERE id = '41000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'workspace kind change succeeded' USING ERRCODE = 'P0002';
  EXCEPTION WHEN raise_exception THEN NULL;
  END;
END $$;
ROLLBACK;

-- 6. Audit events are append-only even for a maintenance-capable connection.
BEGIN;
INSERT INTO audit_events (workspace_id, brand_id, actor_type, actor_id, action, resource_type, resource_id, metadata_json)
VALUES ('41000000-0000-4000-8000-000000000001', '42000000-0000-4000-8000-000000000001', 'USER', '40000000-0000-4000-8000-000000000001', 'SCENARIO_ACTION', 'BRAND', '42000000-0000-4000-8000-000000000001', '{}'::jsonb);
DO $$
BEGIN
  BEGIN
    UPDATE audit_events SET action = 'TAMPERED'
    WHERE workspace_id = '41000000-0000-4000-8000-000000000001' AND action = 'SCENARIO_ACTION';
    RAISE EXCEPTION 'audit event update succeeded' USING ERRCODE = 'P0002';
  EXCEPTION WHEN raise_exception THEN NULL;
  END;
  BEGIN
    DELETE FROM audit_events
    WHERE workspace_id = '41000000-0000-4000-8000-000000000001' AND action = 'SCENARIO_ACTION';
    RAISE EXCEPTION 'audit event delete succeeded' USING ERRCODE = 'P0002';
  EXCEPTION WHEN raise_exception THEN NULL;
  END;
END $$;
ROLLBACK;
