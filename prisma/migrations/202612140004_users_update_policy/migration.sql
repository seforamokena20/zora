-- Keep user synchronization narrowly scoped to the Clerk identity in context.
-- DROP makes this safe on dev branches whose RLS policy set already includes it.
DROP POLICY IF EXISTS users_self_update ON users;
CREATE POLICY users_self_update ON users FOR UPDATE
  USING (clerk_subject = zora_context_clerk_subject() OR id = zora_context_actor_id())
  WITH CHECK (clerk_subject = zora_context_clerk_subject() OR id = zora_context_actor_id());
