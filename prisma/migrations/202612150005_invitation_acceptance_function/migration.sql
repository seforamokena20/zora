-- Invitation acceptance is a controlled lifecycle action that also records an
-- audit event. VIEWER invitees cannot satisfy the generic writer audit policy,
-- so the transition and audit append happen inside one definer function scoped
-- to the current actor's own INVITED membership.
CREATE OR REPLACE FUNCTION zora_accept_workspace_invitation(target_workspace_id uuid)
RETURNS TABLE(role text, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  member_id uuid;
  member_role text;
BEGIN
  SELECT m.id, m.role::text
  INTO member_id, member_role
  FROM workspace_members m
  WHERE m.workspace_id = target_workspace_id
    AND m.user_id = zora_context_actor_id()
    AND m.status = 'INVITED'
  FOR UPDATE;

  IF member_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE workspace_members
  SET status = 'ACTIVE'
  WHERE id = member_id AND workspace_members.status = 'INVITED';

  INSERT INTO audit_events (
    workspace_id, actor_type, actor_id, action, resource_type, resource_id, metadata_json
  ) VALUES (
    target_workspace_id, 'USER', zora_context_actor_id(), 'WORKSPACE_INVITATION_ACCEPTED',
    'WORKSPACE_MEMBER', zora_context_actor_id(), jsonb_build_object('role', member_role)
  );

  RETURN QUERY SELECT member_role, 'ACTIVE'::text;
END;
$$;

REVOKE ALL ON FUNCTION zora_accept_workspace_invitation(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zora_accept_workspace_invitation(uuid) TO zora_app;
