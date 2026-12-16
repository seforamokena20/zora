CREATE UNIQUE INDEX IF NOT EXISTS csv_imports_confirmed_dedup_idx
  ON csv_imports(workspace_id, brand_id, file_sha256, observed_at, mapping_version)
  WHERE status = 'CONFIRMED';
