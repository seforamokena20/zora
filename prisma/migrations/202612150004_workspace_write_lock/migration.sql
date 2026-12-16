-- Serializes tenant writes on the workspace row without requiring the caller
-- role to satisfy the admin-only workspaces UPDATE policy for SELECT ... FOR UPDATE.
CREATE OR REPLACE FUNCTION zora_lock_workspace_for_write(target_workspace_id uuid)
RETURNS TABLE(kind text, status text, write_generation bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM workspace_members m
    WHERE m.workspace_id = target_workspace_id
      AND m.user_id = zora_context_actor_id()
      AND m.status = 'ACTIVE'
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
    SELECT w.kind::text, w.status::text, w.write_generation
    FROM workspaces w
    WHERE w.id = target_workspace_id
    FOR UPDATE;
END;
$$;

REVOKE ALL ON FUNCTION zora_lock_workspace_for_write(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zora_lock_workspace_for_write(uuid) TO zora_app;
