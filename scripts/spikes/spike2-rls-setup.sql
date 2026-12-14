-- Run as a migration owner. The runtime probes run through zora_app, which is
-- deliberately not the table owner and has NOBYPASSRLS.
\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA zora_spike2_rls_probe;
CREATE TABLE zora_spike2_rls_probe.rows (
  workspace_id uuid NOT NULL,
  workspace_kind text NOT NULL,
  label text NOT NULL
);
INSERT INTO zora_spike2_rls_probe.rows VALUES
  ('10000000-0000-4000-8000-000000000001','CUSTOMER','customer-a'),
  ('10000000-0000-4000-8000-000000000002','DEMO','demo-b'),
  ('10000000-0000-4000-8000-000000000003','CUSTOMER','customer-c');
ALTER TABLE zora_spike2_rls_probe.rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE zora_spike2_rls_probe.rows FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_context_only ON zora_spike2_rls_probe.rows
  USING (
    workspace_id = NULLIF(current_setting('zora.workspace_id', true), '')::uuid
    AND workspace_kind = current_setting('zora.workspace_kind', true)
  )
  WITH CHECK (
    workspace_id = NULLIF(current_setting('zora.workspace_id', true), '')::uuid
    AND workspace_kind = current_setting('zora.workspace_kind', true)
  );
GRANT USAGE ON SCHEMA zora_spike2_rls_probe TO zora_app;
GRANT SELECT, INSERT ON zora_spike2_rls_probe.rows TO zora_app;
COMMIT;
