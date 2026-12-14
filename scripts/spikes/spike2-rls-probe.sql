-- Run only as the restricted zora_app role through the Neon pooled URL.
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolbypassrls OR rolsuper)) THEN
    RAISE EXCEPTION 'RLS probe requires a non-bypass runtime role';
  END IF;
END $$;

BEGIN;
SELECT set_config('zora.workspace_id','10000000-0000-4000-8000-000000000001',true);
SELECT set_config('zora.workspace_kind','CUSTOMER',true);
DO $$ BEGIN
  IF (SELECT count(*) FROM zora_spike2_rls_probe.rows) <> 1 THEN
    RAISE EXCEPTION 'customer workspace context did not isolate its row';
  END IF;
END $$;
COMMIT;

BEGIN;
SELECT set_config('zora.workspace_id','10000000-0000-4000-8000-000000000002',true);
SELECT set_config('zora.workspace_kind','CUSTOMER',true);
DO $$ BEGIN
  IF (SELECT count(*) FROM zora_spike2_rls_probe.rows) <> 0 THEN
    RAISE EXCEPTION 'DEMO data leaked into CUSTOMER context';
  END IF;
END $$;
COMMIT;

BEGIN;
SELECT set_config('zora.workspace_id','10000000-0000-4000-8000-000000000002',true);
SELECT set_config('zora.workspace_kind','DEMO',true);
DO $$ BEGIN
  IF (SELECT count(*) FROM zora_spike2_rls_probe.rows) <> 1 THEN
    RAISE EXCEPTION 'DEMO workspace did not see its isolated row';
  END IF;
END $$;
COMMIT;

BEGIN;
DO $$ BEGIN
  IF (SELECT count(*) FROM zora_spike2_rls_probe.rows) <> 0 THEN
    RAISE EXCEPTION 'transaction-local workspace context leaked to the next transaction';
  END IF;
END $$;
COMMIT;

BEGIN;
SELECT set_config('zora.workspace_id','10000000-0000-4000-8000-000000000001',true);
SELECT set_config('zora.workspace_kind','CUSTOMER',true);
DO $$ BEGIN
  INSERT INTO zora_spike2_rls_probe.rows VALUES
    ('10000000-0000-4000-8000-000000000002','DEMO','forbidden-write');
  RAISE SQLSTATE 'ZX001' USING MESSAGE='RLS WITH CHECK allowed a cross-tenant write';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
COMMIT;
