-- Phase 2 analytics/import persistence and Phase 3 controlled experiment design.
-- Tenant rows carry workspace_id and brand_id and are protected by composite FKs + RLS.

CREATE TYPE csv_import_status AS ENUM ('PREVIEWED','PROCESSING','CONFIRMED','FAILED','ARCHIVED');
CREATE TYPE pillar_tag_status AS ENUM ('PENDING','CONFIRMED','REJECTED');
CREATE TYPE analysis_computation_status AS ENUM ('RUNNING','COMPLETED','INSUFFICIENT','NOT_COMPUTED');
CREATE TYPE recommendation_status AS ENUM ('DRAFT','PENDING_APPROVAL','APPROVED','REJECTED','SUPERSEDED');
CREATE TYPE experiment_status AS ENUM ('DRAFT','PENDING_APPROVAL','APPROVED','RUNNING','COMPLETED','INCONCLUSIVE','CANCELLED');
CREATE TYPE experiment_design_status AS ENUM ('ESTIMABLE','DESIGN_NOT_ESTIMABLE','INCONCLUSIVE');
CREATE TYPE planned_slot_status AS ENUM ('PLANNED','BOUND','SKIPPED');

-- RLS on workspace_members intentionally exposes each member's own row only.
-- This safe helper reveals the active-member count only to an active workspace member,
-- for enforcing the solo versus multi-member approval rule.
CREATE FUNCTION zora_workspace_active_member_count(target_workspace_id uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*)::bigint
  FROM workspace_members m
  WHERE m.workspace_id = target_workspace_id
    AND m.status = 'ACTIVE'
    AND EXISTS (
      SELECT 1 FROM workspace_members self
      WHERE self.workspace_id = target_workspace_id
        AND self.user_id = zora_context_actor_id()
        AND self.status = 'ACTIVE'
    )
$$;
REVOKE ALL ON FUNCTION zora_workspace_active_member_count(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zora_workspace_active_member_count(uuid) TO zora_app;

CREATE TABLE content_pillars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  brand_id uuid NOT NULL,
  name text NOT NULL,
  normalized_name text NOT NULL,
  description text,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  updated_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT content_pillars_workspace_brand_fkey FOREIGN KEY (workspace_id, brand_id)
    REFERENCES brands(workspace_id, id) ON DELETE RESTRICT,
  CONSTRAINT content_pillars_workspace_brand_id_key UNIQUE (workspace_id, brand_id, id),
  CONSTRAINT content_pillars_name_key UNIQUE (workspace_id, brand_id, normalized_name)
);

CREATE TABLE published_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  brand_id uuid NOT NULL,
  platform text NOT NULL,
  external_post_id text,
  dedup_key text NOT NULL,
  post_url text,
  caption text,
  format text,
  published_at timestamptz(6),
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT published_posts_workspace_brand_fkey FOREIGN KEY (workspace_id, brand_id)
    REFERENCES brands(workspace_id, id) ON DELETE RESTRICT,
  CONSTRAINT published_posts_workspace_brand_id_key UNIQUE (workspace_id, brand_id, id),
  CONSTRAINT published_posts_dedup_key UNIQUE (workspace_id, brand_id, dedup_key)
);
CREATE UNIQUE INDEX published_posts_external_id_unique
  ON published_posts(workspace_id, brand_id, platform, external_post_id)
  WHERE external_post_id IS NOT NULL;

CREATE TABLE post_pillar_tags (
  workspace_id uuid NOT NULL,
  brand_id uuid NOT NULL,
  post_id uuid NOT NULL,
  pillar_id uuid NOT NULL,
  status pillar_tag_status NOT NULL DEFAULT 'PENDING',
  source text NOT NULL DEFAULT 'USER',
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  decided_at timestamptz(6),
  PRIMARY KEY (post_id, pillar_id),
  CONSTRAINT post_pillar_tags_post_fkey FOREIGN KEY (workspace_id, brand_id, post_id)
    REFERENCES published_posts(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT post_pillar_tags_pillar_fkey FOREIGN KEY (workspace_id, brand_id, pillar_id)
    REFERENCES content_pillars(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT post_pillar_tags_tenant_key UNIQUE (workspace_id, brand_id, post_id, pillar_id)
);

CREATE TABLE csv_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  brand_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status csv_import_status NOT NULL DEFAULT 'PREVIEWED',
  observed_at timestamptz(6) NOT NULL,
  mapping_version text NOT NULL,
  file_sha256 text NOT NULL,
  preview_token_id text NOT NULL,
  row_count integer NOT NULL CHECK (row_count >= 0 AND row_count <= 50000),
  lease_generation bigint NOT NULL DEFAULT 0,
  lease_expires_at timestamptz(6),
  error_code text,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  confirmed_at timestamptz(6),
  CONSTRAINT csv_imports_workspace_brand_fkey FOREIGN KEY (workspace_id, brand_id)
    REFERENCES brands(workspace_id, id) ON DELETE RESTRICT,
  CONSTRAINT csv_imports_workspace_brand_id_key UNIQUE (workspace_id, brand_id, id),
  CONSTRAINT csv_imports_preview_token_key UNIQUE (workspace_id, brand_id, preview_token_id)
);

CREATE TABLE csv_import_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  brand_id uuid NOT NULL,
  import_id uuid NOT NULL,
  row_number integer NOT NULL CHECK (row_number > 0),
  row_hash text NOT NULL,
  raw_row_json jsonb NOT NULL,
  post_id uuid,
  error_code text,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT csv_import_rows_import_fkey FOREIGN KEY (workspace_id, brand_id, import_id)
    REFERENCES csv_imports(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT csv_import_rows_post_fkey FOREIGN KEY (workspace_id, brand_id, post_id)
    REFERENCES published_posts(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT csv_import_rows_import_row_key UNIQUE (import_id, row_number),
  CONSTRAINT csv_import_rows_workspace_brand_id_key UNIQUE (workspace_id, brand_id, id)
);

CREATE TABLE metric_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  brand_id uuid NOT NULL,
  post_id uuid NOT NULL,
  import_id uuid NOT NULL,
  observed_at timestamptz(6) NOT NULL,
  window_days integer CHECK (window_days IS NULL OR window_days > 0),
  snapshot_kind text NOT NULL CHECK (snapshot_kind IN ('CUMULATIVE','PER_POST')),
  metric_kind text NOT NULL,
  metric_value numeric(24,6),
  numerator numeric(24,6),
  denominator numeric(24,6),
  raw_metric_json jsonb NOT NULL,
  definition_version text NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT metric_snapshots_workspace_brand_fkey FOREIGN KEY (workspace_id, brand_id)
    REFERENCES brands(workspace_id, id) ON DELETE RESTRICT,
  CONSTRAINT metric_snapshots_post_fkey FOREIGN KEY (workspace_id, brand_id, post_id)
    REFERENCES published_posts(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT metric_snapshots_import_fkey FOREIGN KEY (workspace_id, brand_id, import_id)
    REFERENCES csv_imports(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT metric_snapshots_workspace_brand_id_key UNIQUE (workspace_id, brand_id, id)
);
CREATE INDEX metric_snapshots_metric_time_idx ON metric_snapshots(workspace_id, brand_id, metric_kind, observed_at);

CREATE TABLE analysis_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  brand_id uuid NOT NULL,
  analysis_kind text NOT NULL,
  method_version text NOT NULL,
  computation_status analysis_computation_status NOT NULL,
  confidence_label text NOT NULL,
  result_json jsonb NOT NULL,
  diagnostics_json jsonb NOT NULL,
  input_hash text NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT analysis_results_workspace_brand_fkey FOREIGN KEY (workspace_id, brand_id)
    REFERENCES brands(workspace_id, id) ON DELETE RESTRICT,
  CONSTRAINT analysis_results_workspace_brand_id_key UNIQUE (workspace_id, brand_id, id)
);

CREATE FUNCTION zora_guard_analysis_result_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.computation_status <> 'RUNNING' THEN
    RAISE EXCEPTION 'finalized analysis results are immutable';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
     OR NEW.brand_id IS DISTINCT FROM OLD.brand_id OR NEW.analysis_kind IS DISTINCT FROM OLD.analysis_kind
     OR NEW.method_version IS DISTINCT FROM OLD.method_version OR NEW.input_hash IS DISTINCT FROM OLD.input_hash
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'analysis result identity fields are immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER analysis_results_update_guard BEFORE UPDATE ON analysis_results
  FOR EACH ROW EXECUTE FUNCTION zora_guard_analysis_result_update();

CREATE TABLE evidence_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  brand_id uuid NOT NULL,
  analysis_result_id uuid NOT NULL,
  evidence_key text NOT NULL,
  payload_json jsonb NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT evidence_items_workspace_brand_fkey FOREIGN KEY (workspace_id, brand_id)
    REFERENCES brands(workspace_id, id) ON DELETE RESTRICT,
  CONSTRAINT evidence_items_analysis_fkey FOREIGN KEY (workspace_id, brand_id, analysis_result_id)
    REFERENCES analysis_results(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT evidence_items_workspace_brand_id_key UNIQUE (workspace_id, brand_id, id),
  CONSTRAINT evidence_items_analysis_key UNIQUE (workspace_id, brand_id, analysis_result_id, evidence_key)
);

CREATE TABLE recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  brand_id uuid NOT NULL,
  analysis_result_id uuid NOT NULL,
  status recommendation_status NOT NULL DEFAULT 'DRAFT',
  finding_json jsonb NOT NULL,
  hypothesis text,
  rationale text,
  suggested_action text,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT recommendations_workspace_brand_fkey FOREIGN KEY (workspace_id, brand_id)
    REFERENCES brands(workspace_id, id) ON DELETE RESTRICT,
  CONSTRAINT recommendations_analysis_fkey FOREIGN KEY (workspace_id, brand_id, analysis_result_id)
    REFERENCES analysis_results(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT recommendations_workspace_brand_id_key UNIQUE (workspace_id, brand_id, id)
);

CREATE TABLE recommendation_evidence (
  workspace_id uuid NOT NULL,
  brand_id uuid NOT NULL,
  recommendation_id uuid NOT NULL,
  evidence_item_id uuid NOT NULL,
  PRIMARY KEY (recommendation_id, evidence_item_id),
  CONSTRAINT recommendation_evidence_recommendation_fkey FOREIGN KEY (workspace_id, brand_id, recommendation_id)
    REFERENCES recommendations(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT recommendation_evidence_item_fkey FOREIGN KEY (workspace_id, brand_id, evidence_item_id)
    REFERENCES evidence_items(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT recommendation_evidence_tenant_key UNIQUE (workspace_id, brand_id, recommendation_id, evidence_item_id)
);

CREATE TABLE experiments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  brand_id uuid NOT NULL,
  name text NOT NULL,
  status experiment_status NOT NULL DEFAULT 'DRAFT',
  design_status experiment_design_status NOT NULL,
  primary_metric text NOT NULL,
  guardrails_json jsonb NOT NULL,
  planner_json jsonb NOT NULL,
  outcome_json jsonb,
  randomization_method text NOT NULL,
  randomization_seed bigint NOT NULL,
  planned_start_at timestamptz(6),
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  CONSTRAINT experiments_workspace_brand_fkey FOREIGN KEY (workspace_id, brand_id)
    REFERENCES brands(workspace_id, id) ON DELETE RESTRICT,
  CONSTRAINT experiments_workspace_brand_id_key UNIQUE (workspace_id, brand_id, id)
);

CREATE TABLE experiment_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  brand_id uuid NOT NULL,
  experiment_id uuid NOT NULL,
  name text NOT NULL,
  is_control boolean NOT NULL DEFAULT false,
  treatment_json jsonb NOT NULL,
  CONSTRAINT experiment_variants_experiment_fkey FOREIGN KEY (workspace_id, brand_id, experiment_id)
    REFERENCES experiments(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT experiment_variants_workspace_brand_id_key UNIQUE (workspace_id, brand_id, id),
  CONSTRAINT experiment_variants_experiment_id_key UNIQUE (workspace_id, brand_id, experiment_id, id)
);
CREATE UNIQUE INDEX experiment_variants_one_control ON experiment_variants(workspace_id, brand_id, experiment_id)
  WHERE is_control;

CREATE TABLE experiment_planned_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  brand_id uuid NOT NULL,
  experiment_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  slot_number integer NOT NULL CHECK (slot_number > 0),
  planned_at timestamptz(6) NOT NULL,
  status planned_slot_status NOT NULL DEFAULT 'PLANNED',
  bound_post_id uuid,
  CONSTRAINT experiment_planned_slots_experiment_fkey FOREIGN KEY (workspace_id, brand_id, experiment_id)
    REFERENCES experiments(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT experiment_planned_slots_variant_fkey FOREIGN KEY (workspace_id, brand_id, experiment_id, variant_id)
    REFERENCES experiment_variants(workspace_id, brand_id, experiment_id, id) ON DELETE RESTRICT,
  CONSTRAINT experiment_planned_slots_post_fkey FOREIGN KEY (workspace_id, brand_id, bound_post_id)
    REFERENCES published_posts(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT experiment_planned_slots_workspace_brand_id_key UNIQUE (workspace_id, brand_id, id),
  CONSTRAINT experiment_planned_slots_number_key UNIQUE (workspace_id, brand_id, experiment_id, slot_number)
);

CREATE TABLE experiment_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  brand_id uuid NOT NULL,
  experiment_id uuid NOT NULL,
  slot_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  post_id uuid NOT NULL,
  assigned_at timestamptz(6) NOT NULL DEFAULT now(),
  method text NOT NULL DEFAULT 'PREPLANNED_SLOT',
  CONSTRAINT experiment_assignments_experiment_fkey FOREIGN KEY (workspace_id, brand_id, experiment_id)
    REFERENCES experiments(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT experiment_assignments_slot_fkey FOREIGN KEY (workspace_id, brand_id, slot_id)
    REFERENCES experiment_planned_slots(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT experiment_assignments_variant_fkey FOREIGN KEY (workspace_id, brand_id, experiment_id, variant_id)
    REFERENCES experiment_variants(workspace_id, brand_id, experiment_id, id) ON DELETE RESTRICT,
  CONSTRAINT experiment_assignments_post_fkey FOREIGN KEY (workspace_id, brand_id, post_id)
    REFERENCES published_posts(workspace_id, brand_id, id) ON DELETE RESTRICT,
  CONSTRAINT experiment_assignments_workspace_brand_id_key UNIQUE (workspace_id, brand_id, id),
  CONSTRAINT experiment_assignments_workspace_brand_slot_key UNIQUE (workspace_id, brand_id, slot_id),
  CONSTRAINT experiment_assignments_post_key UNIQUE (workspace_id, brand_id, experiment_id, post_id)
);

-- Import rows and product records stay inside tenant RLS even if a route forgets a filter.
DO $$
DECLARE
  table_name text;
  append_only text[] := ARRAY['metric_snapshots','evidence_items','recommendation_evidence'];
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'content_pillars','published_posts','post_pillar_tags','csv_imports','csv_import_rows',
    'metric_snapshots','analysis_results','evidence_items','recommendations','recommendation_evidence',
    'experiments','experiment_variants','experiment_planned_slots'
    ,'experiment_assignments'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY phase_member_select ON %I FOR SELECT USING (
         workspace_id = zora_context_workspace_id()
         AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
         AND zora_active_workspace_member(workspace_id)
       )', table_name
    );
    EXECUTE format(
      'CREATE POLICY phase_writer_insert ON %I FOR INSERT WITH CHECK (
         workspace_id = zora_context_workspace_id()
         AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
         AND zora_workspace_writer(workspace_id)
       )', table_name
    );
    IF NOT table_name = ANY(append_only) THEN
      EXECUTE format(
        'CREATE POLICY phase_writer_update ON %I FOR UPDATE USING (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_workspace_writer(workspace_id)
         ) WITH CHECK (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_workspace_writer(workspace_id)
         )', table_name
      );
      EXECUTE format(
        'CREATE POLICY phase_writer_delete ON %I FOR DELETE USING (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_workspace_writer(workspace_id)
         )', table_name
      );
    END IF;
  END LOOP;
END $$;
