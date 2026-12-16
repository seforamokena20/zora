const operator = process.env.OPERATOR_IDENTITY?.trim();
const reason = process.env.OPERATOR_REASON?.trim();
const apply = process.argv.includes('--apply');
const staleBefore = new Date(Date.now() - 5 * 60_000);

if (!operator || !reason || reason.length < 8) {
  throw new Error('Set OPERATOR_IDENTITY and OPERATOR_REASON (at least 8 characters).');
}

const maintenanceUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!maintenanceUrl) {
  throw new Error('DIRECT_URL (or direct maintenance DATABASE_URL) is required.');
}
const parsedUrl = new URL(maintenanceUrl);
if (parsedUrl.hostname.includes('-pooler.') || parsedUrl.username === 'zora_app') {
  throw new Error('Stale AI run maintenance must use a dedicated direct privileged maintenance connection, never the pooled zora_app runtime URL.');
}
process.env.DATABASE_URL = maintenanceUrl;

const { database } = await import('../../packages/db/src/index.js');

try {
  if (!apply) {
    const stale = await database.aiRun.findMany({
      where: { status: 'RUNNING', startedAt: { lt: staleBefore } },
      select: { id: true, workspaceId: true, brandId: true, startedAt: true },
      orderBy: { startedAt: 'asc' },
    });
    process.stdout.write(`${JSON.stringify(stale, null, 2)}\nReview this list, then rerun with --apply. No rows were changed.\n`);
    process.exitCode = 0;
  } else {
  const result = await database.$transaction(async (tx) => {
    const stale = await tx.aiRun.findMany({
      where: { status: 'RUNNING', startedAt: { lt: staleBefore } },
      select: { id: true, workspaceId: true, brandId: true },
    });
    for (const run of stale) {
      const changed = await tx.aiRun.updateMany({
        where: { id: run.id, workspaceId: run.workspaceId, status: 'RUNNING', startedAt: { lt: staleBefore } },
        data: { status: 'FAILED', errorCode: 'PROVIDER_OUTCOME_UNKNOWN', errorSummary: 'Operator marked stale after bounded request window.', completedAt: new Date() },
      });
      if (changed.count !== 1) continue;
      await tx.usageReservation.updateMany({
        where: { workspaceId: run.workspaceId, aiRunId: run.id, status: 'RESERVED' },
        data: { status: 'OUTCOME_UNKNOWN', settledAt: new Date() },
      });
      await tx.auditEvent.create({
        data: {
          workspaceId: run.workspaceId,
          brandId: run.brandId,
          actorType: 'OPERATOR',
          actorId: null,
          action: 'STALE_AI_RUN_FAILED',
          resourceType: 'AI_RUN',
          resourceId: run.id,
          metadata: { operator, reason, outcome: 'PROVIDER_OUTCOME_UNKNOWN' },
        },
      });
    }
    return stale.length;
  });
  process.stdout.write(`Marked ${result} stale AI run(s) failed.\n`);
  }
} finally {
  await database.$disconnect();
}
