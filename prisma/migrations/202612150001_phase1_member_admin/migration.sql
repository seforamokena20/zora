-- Phase 1 workspace membership administration. This migration is local only;
-- reconcile the Neon migration history before applying anything remotely.

CREATE OR REPLACE FUNCTION zora_active_workspace_member(target_workspace_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_members m
    WHERE m.workspace_id = target_workspace_id
      AND m.user_id = zora_context_actor_id()
      AND m.status = 'ACTIVE'
  )
$$;

CREATE OR REPLACE FUNCTION zora_workspace_admin(target_workspace_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_members m
    WHERE m.workspace_id = target_workspace_id
      AND m.user_id = zora_context_actor_id()
      AND m.status = 'ACTIVE'
      AND m.role IN ('OWNER','ADMIN')
  )
$$;

REVOKE ALL ON FUNCTION zora_active_workspace_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION zora_workspace_admin(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zora_active_workspace_member(uuid) TO zora_app;
GRANT EXECUTE ON FUNCTION zora_workspace_admin(uuid) TO zora_app;

CREATE OR REPLACE FUNCTION zora_invitee_user_id(target_workspace_id uuid, target_clerk_subject text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT zora_workspace_admin(target_workspace_id) THEN
    RETURN NULL;
  END IF;
  RETURN (SELECT id FROM users WHERE clerk_subject = target_clerk_subject LIMIT 1);
END;
$$;

REVOKE ALL ON FUNCTION zora_invitee_user_id(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zora_invitee_user_id(uuid, text) TO zora_app;

CREATE OR REPLACE FUNCTION zora_lock_invited_workspace_context(target_workspace_id uuid)
RETURNS TABLE(kind text, write_generation bigint)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  SELECT w.kind::text, w.write_generation
  FROM workspaces w
  JOIN workspace_members m ON m.workspace_id = w.id
  WHERE w.id = target_workspace_id
    AND w.status = 'ACTIVE'
    AND m.user_id = zora_context_actor_id()
    AND m.status = 'INVITED'
  LIMIT 1
  FOR UPDATE OF w;
END;
$$;

REVOKE ALL ON FUNCTION zora_lock_invited_workspace_context(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zora_lock_invited_workspace_context(uuid) TO zora_app;

CREATE POLICY workspace_members_admin_select ON workspace_members FOR SELECT
  USING (workspace_id = zora_context_workspace_id() AND zora_workspace_admin(workspace_id));

CREATE POLICY workspace_members_admin_insert ON workspace_members FOR INSERT
  WITH CHECK (
    workspace_id = zora_context_workspace_id()
    AND role <> 'OWNER'
    AND status IN ('ACTIVE', 'INVITED')
    AND zora_workspace_admin(workspace_id)
  );

CREATE POLICY workspace_members_admin_update ON workspace_members FOR UPDATE
  USING (
    workspace_id = zora_context_workspace_id()
    AND role <> 'OWNER'
    AND zora_workspace_admin(workspace_id)
  )
  WITH CHECK (
    workspace_id = zora_context_workspace_id()
    AND role <> 'OWNER'
    AND zora_workspace_admin(workspace_id)
  );

CREATE POLICY workspace_members_admin_delete ON workspace_members FOR DELETE
  USING (
    workspace_id = zora_context_workspace_id()
    AND role <> 'OWNER'
    AND zora_workspace_admin(workspace_id)
  );

CREATE POLICY workspace_members_self_accept ON workspace_members FOR UPDATE
  USING (
    workspace_id = zora_context_workspace_id()
    AND user_id = zora_context_actor_id()
    AND status = 'INVITED'
  )
  WITH CHECK (
    workspace_id = zora_context_workspace_id()
    AND user_id = zora_context_actor_id()
    AND status = 'ACTIVE'
  );

CREATE OR REPLACE FUNCTION guard_workspace_member_self_accept()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.user_id = zora_context_actor_id()
    AND OLD.status = 'INVITED'
    AND NOT zora_workspace_admin(OLD.workspace_id)
    AND (
      NEW.status <> 'ACTIVE'
      OR NEW.role IS DISTINCT FROM OLD.role
      OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
      OR NEW.user_id IS DISTINCT FROM OLD.user_id
    ) THEN
    RAISE EXCEPTION 'invitees may only activate their own unchanged membership';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER workspace_members_self_accept_guard
  BEFORE UPDATE ON workspace_members
  FOR EACH ROW EXECUTE FUNCTION guard_workspace_member_self_accept();
