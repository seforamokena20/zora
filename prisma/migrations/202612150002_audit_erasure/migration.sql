-- Controlled audit minimization for the §14.1 workspace erasure flow.
-- This helper is owner-only; it must be called through a privileged maintenance connection.
-- Keep RLS enabled for application roles; the table owner (the SECURITY DEFINER owner) may bypass it for this operation.
ALTER TABLE audit_events NO FORCE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION zora_scrub_workspace_audit(target_workspace_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM workspaces
    WHERE id = target_workspace_id AND status = 'DELETING'
  ) THEN
    RAISE EXCEPTION 'workspace must be DELETING before audit minimization';
  END IF;

  PERFORM set_config('zora.audit_erasure_workspace_id', target_workspace_id::text, true);
  UPDATE audit_events
  SET brand_id = NULL,
      actor_id = NULL,
      action = 'WORKSPACE_ERASURE_TOMBSTONE',
      resource_type = 'WORKSPACE',
      resource_id = NULL,
      metadata_json = '{}'::jsonb
  WHERE workspace_id = target_workspace_id;
  PERFORM set_config('zora.audit_erasure_workspace_id', '', true);
END;
$$;

REVOKE ALL ON FUNCTION zora_scrub_workspace_audit(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE erasure_workspace_id text := current_setting('zora.audit_erasure_workspace_id', true);
BEGIN
  IF TG_OP = 'UPDATE'
     AND erasure_workspace_id = OLD.workspace_id::text
     AND NEW.workspace_id = OLD.workspace_id
     AND (NEW.id, NEW.actor_type, NEW.request_id, NEW.created_at)
       IS NOT DISTINCT FROM (OLD.id, OLD.actor_type, OLD.request_id, OLD.created_at)
     AND NEW.brand_id IS NULL
     AND NEW.actor_id IS NULL
     AND NEW.action = 'WORKSPACE_ERASURE_TOMBSTONE'
     AND NEW.resource_type = 'WORKSPACE'
     AND NEW.resource_id IS NULL
     AND NEW.metadata_json = '{}'::jsonb
     AND EXISTS (SELECT 1 FROM workspaces WHERE id = OLD.workspace_id AND status = 'DELETING')
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'audit_events are append only outside controlled workspace erasure';
END;
$$;
