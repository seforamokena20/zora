\set ON_ERROR_STOP on
DROP SCHEMA IF EXISTS zora_spike2_rls_probe CASCADE;
SELECT (to_regnamespace('zora_spike2_rls_probe') IS NULL) AS probe_schema_removed;
