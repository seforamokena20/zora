-- Complete the workspace/brand links represented by the Prisma relations.
-- These constraints are redundant with the tenant composite keys in places,
-- but make workspace deletion and direct workspace lookups explicit.
ALTER TABLE approvals
  ADD CONSTRAINT approvals_workspace_id_fkey
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE social_accounts
  ADD CONSTRAINT social_accounts_workspace_id_fkey
  FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
  ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE strategy_versions
  ADD CONSTRAINT strategy_versions_workspace_brand_fkey
  FOREIGN KEY (workspace_id, brand_id) REFERENCES brands(workspace_id, id)
  ON DELETE RESTRICT ON UPDATE NO ACTION;
