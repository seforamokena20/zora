const workspaceId = process.env.WORKSPACE_ID?.trim();
const operator = process.env.OPERATOR_IDENTITY?.trim();
const reason = process.env.OPERATOR_REASON?.trim();
const apply = process.argv.includes('--apply');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

if (!workspaceId || !UUID.test(workspaceId) || !operator || !reason || reason.length < 8) {
  throw new Error('Set a valid WORKSPACE_ID, OPERATOR_IDENTITY, and OPERATOR_REASON (at least 8 characters).');
}

const maintenanceUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!maintenanceUrl) {
  throw new Error('DIRECT_URL (or direct maintenance DATABASE_URL) is required.');
}
const parsedUrl = new URL(maintenanceUrl);
if (parsedUrl.hostname.includes('-pooler.') || parsedUrl.username === 'zora_app') {
  throw new Error('Workspace erasure must use a dedicated direct privileged maintenance connection, never the pooled zora_app runtime URL.');
}
process.env.DATABASE_URL = maintenanceUrl;

const { database } = await import('../../packages/db/src/index.js');

// Static identifiers only. Child tables are removed before their referenced parents.
const purgeOrder = [
  'experiment_assignments', 'experiment_planned_slots', 'experiment_variants', 'experiments',
  'recommendation_evidence', 'recommendations', 'evidence_items', 'analysis_results',
  'post_pillar_tags', 'metric_snapshots', 'csv_import_rows', 'csv_imports',
  'published_posts', 'content_pillars', 'strategy_versions', 'approvals', 'strategies',
  'ai_run_events', 'ai_runs', 'brand_fact_proposals', 'memory_version_facts', 'brand_memory_versions',
  'brand_facts', 'provider_credentials', 'webhook_events', 'social_accounts',
] as const;

try {
  const workspace = await database.workspace.findUnique({
    where: { id: workspaceId }, select: { id: true, name: true, status: true },
  });
  if (!workspace || workspace.status !== 'DELETING') {
    throw new Error('Workspace must exist in DELETING state before content erasure.');
  }
  if (!apply) {
    process.stdout.write(`Workspace ${workspace.id} (${workspace.name}) is DELETING.\n`);
    process.stdout.write(`Would purge tenant rows from: ${purgeOrder.join(', ')}.\n`);
    process.stdout.write('Would retain scrubbed audit history and token/request usage metadata. No rows were changed. Rerun with --apply to erase.\n');
  } else {
    await database.$transaction(async (tx) => {
      const current = await tx.workspace.findUnique({ where: { id: workspaceId }, select: { status: true } });
      if (current?.status !== 'DELETING') throw new Error('Workspace deletion state changed before the erasure transaction.');

      await tx.$executeRaw`
        UPDATE usage_reservations
        SET actor_id = NULL, ai_run_id = NULL, idempotency_record_id = NULL,
            estimated_cost_display = NULL,
            status = CASE WHEN status = 'RESERVED' THEN 'OUTCOME_UNKNOWN'::usage_reservation_status ELSE status END,
            settled_at = COALESCE(settled_at, now())
        WHERE workspace_id = ${workspaceId}::uuid
      `;

      // Break self-referential RESTRICT FKs before deleting brand_facts / strategies.
      await tx.$executeRaw`
        UPDATE brand_facts SET supersedes_fact_id = NULL
        WHERE workspace_id = ${workspaceId}::uuid AND supersedes_fact_id IS NOT NULL
      `;
      await tx.$executeRaw`
        UPDATE strategies SET current_version_id = NULL
        WHERE workspace_id = ${workspaceId}::uuid AND current_version_id IS NOT NULL
      `;

      for (const table of purgeOrder) {
        await tx.$executeRawUnsafe(`DELETE FROM ${table} WHERE workspace_id = $1::uuid`, workspaceId);
      }

      await tx.$executeRaw`SELECT zora_scrub_workspace_audit(${workspaceId}::uuid)`;
      await tx.$executeRaw`DELETE FROM brands WHERE workspace_id = ${workspaceId}::uuid`;
      await tx.idempotencyRecord.deleteMany({ where: { workspaceId } });
      await tx.workspaceMember.deleteMany({ where: { workspaceId } });
      await tx.auditEvent.create({ data: {
        workspaceId, actorType: 'OPERATOR', actorId: null, action: 'WORKSPACE_ERASURE_COMPLETED',
        resourceType: 'WORKSPACE', resourceId: workspaceId, metadata: { operator, reason },
      } });
      await tx.workspace.update({ where: { id: workspaceId }, data: {
        status: 'DELETED', aiEnabled: false, name: 'Deleted workspace', slug: `deleted-${workspaceId}`, createdBy: null, deletedAt: new Date(),
      } });
    });
    process.stdout.write(`Erased tenant content for workspace ${workspaceId}; retained only scrubbed audit history and usage metadata.\n`);
  }
} finally {
  await database.$disconnect();
}
