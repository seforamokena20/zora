\set ON_ERROR_STOP on

-- This fixture runs only against a disposable PostgreSQL database after all local
-- migrations have been applied. The test role intentionally has no BYPASSRLS.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO zora_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO zora_app;

INSERT INTO users (id, clerk_subject) VALUES
  ('10000000-0000-4000-8000-000000000001', 'test-owner'),
  ('10000000-0000-4000-8000-000000000002', 'test-invitee');

INSERT INTO workspaces (id, name, slug, created_by, kind) VALUES
  ('20000000-0000-4000-8000-000000000001', 'Test Customer', 'test-customer', '10000000-0000-4000-8000-000000000001', 'CUSTOMER'),
  ('20000000-0000-4000-8000-000000000002', 'Test Demo', 'test-demo', '10000000-0000-4000-8000-000000000001', 'DEMO');

INSERT INTO workspace_members (workspace_id, user_id, role, status) VALUES
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'OWNER', 'ACTIVE'),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'EDITOR', 'INVITED'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'OWNER', 'ACTIVE');

INSERT INTO brands (id, workspace_id, name, industry, description) VALUES
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Customer Brand', 'Retail', 'Synthetic RLS fixture.'),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'Demo Brand', 'Retail', 'Synthetic RLS fixture.');

BEGIN;
SET LOCAL ROLE zora_app;
SELECT set_config('zora.clerk_subject', 'test-invitee', true);
SELECT set_config('zora.actor_user_id', '10000000-0000-4000-8000-000000000002', true);
DO $$
DECLARE
  context_row record;
  saved_role member_role;
BEGIN
  SELECT * INTO context_row FROM zora_lock_invited_workspace_context('20000000-0000-4000-8000-000000000001');
  IF context_row.kind <> 'CUSTOMER' OR context_row.write_generation <> 1 THEN
    RAISE EXCEPTION 'invite context lookup failed';
  END IF;
  PERFORM set_config('zora.workspace_id', '20000000-0000-4000-8000-000000000001', true);
  PERFORM set_config('zora.workspace_kind', context_row.kind, true);

  BEGIN
    UPDATE workspace_members SET role = 'OWNER'
    WHERE workspace_id = '20000000-0000-4000-8000-000000000001'
      AND user_id = '10000000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'invitee role escalation unexpectedly succeeded';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'invitees may only activate their own unchanged membership' THEN
      RAISE;
    END IF;
  END;

  UPDATE workspace_members SET status = 'ACTIVE'
  WHERE workspace_id = '20000000-0000-4000-8000-000000000001'
    AND user_id = '10000000-0000-4000-8000-000000000002'
    AND status = 'INVITED';
  IF NOT FOUND THEN RAISE EXCEPTION 'invitee self-accept failed'; END IF;

  SELECT role INTO saved_role FROM workspace_members
  WHERE workspace_id = '20000000-0000-4000-8000-000000000001'
    AND user_id = '10000000-0000-4000-8000-000000000002';
  IF saved_role <> 'EDITOR' THEN RAISE EXCEPTION 'invited role changed during acceptance'; END IF;
  IF (SELECT count(*) FROM brands WHERE workspace_id = '20000000-0000-4000-8000-000000000002') <> 0 THEN
    RAISE EXCEPTION 'cross-workspace brand rows leaked';
  END IF;
  IF (SELECT count(*) FROM workspace_members WHERE workspace_id = '20000000-0000-4000-8000-000000000001') <> 1 THEN
    RAISE EXCEPTION 'non-admin member listing exposed other members';
  END IF;

  UPDATE workspace_members SET status = 'SUSPENDED'
  WHERE workspace_id = '20000000-0000-4000-8000-000000000001'
    AND user_id = '10000000-0000-4000-8000-000000000001';
  IF FOUND THEN RAISE EXCEPTION 'editor changed another member'; END IF;
END;
$$;
ROLLBACK;

BEGIN;
SET LOCAL ROLE zora_app;
SELECT set_config('zora.clerk_subject', 'test-owner', true);
SELECT set_config('zora.actor_user_id', '10000000-0000-4000-8000-000000000001', true);
SELECT set_config('zora.workspace_id', '20000000-0000-4000-8000-000000000001', true);
SELECT set_config('zora.workspace_kind', 'CUSTOMER', true);
DO $$
BEGIN
  IF (SELECT count(*) FROM workspace_members WHERE workspace_id = '20000000-0000-4000-8000-000000000001') <> 2 THEN
    RAISE EXCEPTION 'workspace admin cannot list all members';
  END IF;
END;
$$;
ROLLBACK;
