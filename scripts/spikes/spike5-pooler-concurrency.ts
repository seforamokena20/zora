import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { database } from '../../packages/db/dist/index.js';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const id = randomUUID();
const userId = randomUUID();
const workspaceId = randomUUID();
const idempotencyId = randomUUID();
const clerkSubject = `spike5-${id}`;
const assert = (value: boolean, message: string): void => {
  if (!value) throw new Error(message);
};

try {
  await database.$connect();

  // Provoke concurrent transactions so the Neon pooler can distribute work
  // across backends. Each query is independent; no session state is set.
  const backendRows = await Promise.all(Array.from({ length: 32 }, () =>
    database.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid()::int AS pid, 1::int AS held FROM pg_sleep(0.05)`,
  ));
  const distinctBackendPids = new Set(backendRows.map((rows) => rows[0].pid)).size;

  await database.$executeRaw`INSERT INTO users (id, clerk_subject) VALUES (${userId}::uuid, ${clerkSubject})`;
  await database.$executeRaw`INSERT INTO workspaces (id, name, slug, created_by, kind) VALUES (${workspaceId}::uuid, 'Spike 5 fixture', ${`spike5-${id}`}, ${userId}::uuid, 'CUSTOMER')`;
  await database.$executeRaw`INSERT INTO idempotency_records (id, workspace_id, actor_id, route, key, workspace_write_generation, request_hash, expires_at) VALUES (${idempotencyId}::uuid, ${workspaceId}::uuid, ${userId}::uuid, '/spike5', ${id}, 1, 'fixture', now() + interval '1 hour')`;

  const lockHolder = database.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM workspaces WHERE id = ${workspaceId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT 1::int AS held FROM pg_sleep(1.4)`;
  });
  await pause(200);
  const lockStart = performance.now();
  await database.$executeRaw`UPDATE workspaces SET name = 'Spike 5 lock verified' WHERE id = ${workspaceId}::uuid`;
  const lockWaitMs = +(performance.now() - lockStart).toFixed(0);
  await lockHolder;
  assert(lockWaitMs >= 700, `row lock did not make competing update wait (${lockWaitMs}ms)`);

  const firstClaim = database.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`UPDATE idempotency_records SET lease_generation = 1 WHERE id = ${idempotencyId}::uuid AND lease_generation = 0 RETURNING id`;
    await tx.$queryRaw`SELECT 1::int AS held FROM pg_sleep(1.1)`;
    return rows.length;
  });
  await pause(200);
  const secondClaim = await database.$queryRaw<Array<{ id: string }>>`UPDATE idempotency_records SET lease_generation = 1 WHERE id = ${idempotencyId}::uuid AND lease_generation = 0 RETURNING id`;
  const firstClaimCount = await firstClaim;
  assert(firstClaimCount === 1 && secondClaim.length === 0, 'lease_generation CAS did not yield exactly one claimant');

  const staleFinalWrite = database.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT write_generation FROM workspaces WHERE id = ${workspaceId}::uuid`;
    await tx.$queryRaw`SELECT 1::int AS held FROM pg_sleep(1.1)`;
    return tx.$queryRaw<Array<{ id: string }>>`UPDATE idempotency_records AS i SET status = 'COMPLETED' WHERE i.id = ${idempotencyId}::uuid AND i.workspace_write_generation = 1 AND EXISTS (SELECT 1 FROM workspaces AS w WHERE w.id = i.workspace_id AND w.status = 'ACTIVE' AND w.write_generation = 1) RETURNING i.id`;
  });
  await pause(200);
  await database.$executeRaw`UPDATE workspaces SET status = 'DELETING', write_generation = 2, deletion_started_at = now() WHERE id = ${workspaceId}::uuid`;
  const staleRows = await staleFinalWrite;
  assert(staleRows.length === 0, 'stale final commit was not fenced after deletion began');

  const final = await database.$queryRaw<Array<{ lease_generation: number; idem_status: string; workspace_status: string; write_generation: number }>>`SELECT i.lease_generation::int AS lease_generation, i.status::text AS idem_status, w.status::text AS workspace_status, w.write_generation::int AS write_generation FROM idempotency_records i JOIN workspaces w ON w.id = i.workspace_id WHERE i.id = ${idempotencyId}::uuid`;
  assert(final[0]?.lease_generation === 1 && final[0]?.idem_status === 'IN_PROGRESS' && final[0]?.workspace_status === 'DELETING' && final[0]?.write_generation === 2, 'unexpected final state');

  console.log(JSON.stringify({
    pooled: true,
    backendPidsObserved: distinctBackendPids,
    lockWaitMs,
    firstCasClaimCount: firstClaimCount,
    secondCasClaimCount: secondClaim.length,
    staleFinalCommitRows: staleRows.length,
    finalState: final[0],
  }));
} finally {
  // All fixtures use unique IDs and are removed even if an assertion fails.
  await database.$executeRaw`DELETE FROM idempotency_records WHERE id = ${idempotencyId}::uuid`.catch(() => undefined);
  await database.$executeRaw`DELETE FROM workspaces WHERE id = ${workspaceId}::uuid`.catch(() => undefined);
  await database.$executeRaw`DELETE FROM users WHERE id = ${userId}::uuid`.catch(() => undefined);
  await database.$disconnect();
}
