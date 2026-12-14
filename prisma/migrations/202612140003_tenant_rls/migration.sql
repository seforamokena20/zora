-- Defense-in-depth tenant RLS. API transactions set actor/workspace context
-- with set_config(..., true); transaction-local state is safe with Neon pooling.
CREATE FUNCTION zora_context_actor_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('zora.actor_user_id', true), '')::uuid
$$;

CREATE FUNCTION zora_context_clerk_subject() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('zora.clerk_subject', true), '')
$$;

CREATE FUNCTION zora_context_workspace_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('zora.workspace_id', true), '')::uuid
$$;

CREATE FUNCTION zora_context_workspace_kind() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('zora.workspace_kind', true), '')
$$;

CREATE FUNCTION zora_active_workspace_member(target_workspace_id uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_members m
    WHERE m.workspace_id = target_workspace_id
      AND m.user_id = zora_context_actor_id()
      AND m.status = 'ACTIVE'
  )
$$;

CREATE FUNCTION zora_workspace_writer(target_workspace_id uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_members m
    WHERE m.workspace_id = target_workspace_id
      AND m.user_id = zora_context_actor_id()
      AND m.status = 'ACTIVE'
      AND m.role IN ('OWNER','ADMIN','EDITOR')
  )
$$;

CREATE FUNCTION zora_workspace_admin(target_workspace_id uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_members m
    WHERE m.workspace_id = target_workspace_id
      AND m.user_id = zora_context_actor_id()
      AND m.status = 'ACTIVE'
      AND m.role IN ('OWNER','ADMIN')
  )
$$;

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY users_self_select ON users FOR SELECT
  USING (clerk_subject = zora_context_clerk_subject() OR id = zora_context_actor_id());
CREATE POLICY users_self_insert ON users FOR INSERT
  WITH CHECK (clerk_subject = zora_context_clerk_subject());
CREATE POLICY users_self_update ON users FOR UPDATE
  USING (clerk_subject = zora_context_clerk_subject() OR id = zora_context_actor_id())
  WITH CHECK (clerk_subject = zora_context_clerk_subject() OR id = zora_context_actor_id());

ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces FORCE ROW LEVEL SECURITY;
CREATE POLICY workspaces_member_select ON workspaces FOR SELECT
  USING (
    (zora_context_workspace_id() IS NULL OR id = zora_context_workspace_id())
    AND (zora_context_workspace_kind() IS NULL OR kind::text = zora_context_workspace_kind())
    AND (created_by = zora_context_actor_id() OR zora_active_workspace_member(id))
  );
CREATE POLICY workspaces_owner_insert ON workspaces FOR INSERT
  WITH CHECK (created_by = zora_context_actor_id() AND kind = 'CUSTOMER' AND status = 'ACTIVE');
CREATE POLICY workspaces_admin_update ON workspaces FOR UPDATE
  USING (id = zora_context_workspace_id() AND zora_workspace_admin(id))
  WITH CHECK (id = zora_context_workspace_id() AND zora_workspace_admin(id));

ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_members FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_members_self_select ON workspace_members FOR SELECT
  USING (
    user_id = zora_context_actor_id()
    AND (zora_context_workspace_id() IS NULL OR workspace_id = zora_context_workspace_id())
  );
CREATE POLICY workspace_members_owner_insert ON workspace_members FOR INSERT
  WITH CHECK (
    user_id = zora_context_actor_id() AND role = 'OWNER' AND status = 'ACTIVE'
    AND EXISTS (
      SELECT 1 FROM workspaces w
      WHERE w.id = workspace_id AND w.created_by = zora_context_actor_id()
    )
  );

ALTER TABLE brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE brands FORCE ROW LEVEL SECURITY;
CREATE POLICY brands_member_select ON brands FOR SELECT
  USING (
    workspace_id = zora_context_workspace_id()
    AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
    AND zora_active_workspace_member(workspace_id)
  );
CREATE POLICY brands_writer_insert ON brands FOR INSERT
  WITH CHECK (
    workspace_id = zora_context_workspace_id()
    AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
    AND zora_workspace_writer(workspace_id)
  );
CREATE POLICY brands_writer_update ON brands FOR UPDATE
  USING (
    workspace_id = zora_context_workspace_id()
    AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
    AND zora_workspace_writer(workspace_id)
  )
  WITH CHECK (
    workspace_id = zora_context_workspace_id()
    AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
    AND zora_workspace_writer(workspace_id)
  );
CREATE POLICY brands_writer_delete ON brands FOR DELETE
  USING (
    workspace_id = zora_context_workspace_id()
    AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
    AND zora_workspace_writer(workspace_id)
  );

DO $$
DECLARE
  table_name text;
  append_only_tables text[] := ARRAY[
    'brand_facts','brand_memory_versions','memory_version_facts','ai_run_events','audit_events'
  ];
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'brand_facts','brand_fact_proposals','brand_memory_versions','memory_version_facts','strategies',
    'strategy_versions','ai_runs','ai_run_events','usage_reservations',
    'idempotency_records','provider_credentials','approvals','audit_events','social_accounts'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    IF table_name = 'provider_credentials' THEN
      EXECUTE format(
        'CREATE POLICY tenant_admin_select ON %I FOR SELECT USING (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_workspace_admin(workspace_id)
         )', table_name
      );
      EXECUTE format(
        'CREATE POLICY tenant_admin_insert ON %I FOR INSERT WITH CHECK (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_workspace_admin(workspace_id)
         )', table_name
      );
      EXECUTE format(
        'CREATE POLICY tenant_admin_update ON %I FOR UPDATE USING (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_workspace_admin(workspace_id)
         ) WITH CHECK (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_workspace_admin(workspace_id)
         )', table_name
      );
      EXECUTE format(
        'CREATE POLICY tenant_admin_delete ON %I FOR DELETE USING (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_workspace_admin(workspace_id)
         )', table_name
      );
    ELSIF table_name = 'social_accounts' THEN
      EXECUTE format(
        'CREATE POLICY tenant_member_select ON %I FOR SELECT USING (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_active_workspace_member(workspace_id)
         )', table_name
      );
    ELSIF table_name = ANY(append_only_tables) THEN
      EXECUTE format(
        'CREATE POLICY tenant_member_select ON %I FOR SELECT USING (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_active_workspace_member(workspace_id)
         )', table_name
      );
      EXECUTE format(
        'CREATE POLICY tenant_writer_insert ON %I FOR INSERT WITH CHECK (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_workspace_writer(workspace_id)
         )', table_name
      );
    ELSIF table_name <> 'social_accounts' THEN
      EXECUTE format(
        'CREATE POLICY tenant_member_select ON %I FOR SELECT USING (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_active_workspace_member(workspace_id)
         )', table_name
      );
      EXECUTE format(
        'CREATE POLICY tenant_writer_insert ON %I FOR INSERT WITH CHECK (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_workspace_writer(workspace_id)
         )', table_name
      );
      EXECUTE format(
        'CREATE POLICY tenant_writer_update ON %I FOR UPDATE USING (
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
        'CREATE POLICY tenant_writer_delete ON %I FOR DELETE USING (
           workspace_id = zora_context_workspace_id()
           AND zora_context_workspace_kind() = (SELECT w.kind::text FROM workspaces w WHERE w.id = workspace_id)
           AND zora_workspace_writer(workspace_id)
         )', table_name
      );
    END IF;
  END LOOP;

  ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;
  ALTER TABLE webhook_events FORCE ROW LEVEL SECURITY;
  -- Reserved webhook ingestion is system-only and has no runtime-user policy.
END $$;
