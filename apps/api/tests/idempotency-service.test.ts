import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { IdempotencyService } from '../src/idempotency/idempotency.service.js';
import { resolveRoutePolicy } from '../src/idempotency/route-policy.js';

function fakeAuthorization() {
  const records = new Map<string, Record<string, any>>();
  let queue = Promise.resolve();
  const tx = {
    idempotencyRecord: {
      async findUnique({ where }: any) {
        if (where.id) return records.get(where.id) ?? null;
        const key = where.workspaceId_actorId_route_key;
        return [...records.values()].find((record) =>
          record.workspaceId === key.workspaceId && record.actorId === key.actorId
          && record.route === key.route && record.key === key.key) ?? null;
      },
      async create({ data }: any) {
        const record = { id: randomUUID(), ...data };
        records.set(record.id, record);
        return record;
      },
      async updateMany({ where, data }: any) {
        const current = records.get(where.id);
        if (!current || current.leaseGeneration !== where.leaseGeneration) return { count: 0 };
        if (where.leaseOwner && current.leaseOwner !== where.leaseOwner) return { count: 0 };
        if (where.status && current.status !== where.status) return { count: 0 };
        if (where.OR && !where.OR.some((condition: any) =>
          (condition.expiresAt?.lte && current.expiresAt <= condition.expiresAt.lte)
          || condition.status === current.status && (!condition.leaseExpiresAt?.lte || current.leaseExpiresAt <= condition.leaseExpiresAt.lte))) return { count: 0 };
        for (const [name, value] of Object.entries(data)) {
          if (value && typeof value === 'object' && 'increment' in value) current[name] += (value as any).increment;
          else current[name] = value;
        }
        return { count: 1 };
      },
    },
  };
  return {
    records,
    authorization: {
      withWorkspaceWrite: async (_actor: string, _workspace: string, run: (context: any) => Promise<unknown>) => {
        const previous = queue;
        let release!: () => void;
        queue = new Promise<void>((resolve) => { release = resolve; });
        await previous;
        try {
          return await run({ tx, user: { id: 'actor-id' }, workspace: { writeGeneration: 1n } });
        } finally { release(); }
      },
    },
  };
}

const route = 'POST /api/v1/workspaces/:id/brands/:id/strategies/generate';
const policy = resolveRoutePolicy(route)!;

function request(auth: ReturnType<typeof fakeAuthorization>, key: string, body: unknown, run: () => Promise<unknown>) {
  const service = new IdempotencyService(auth.authorization as never);
  return service.execute({
    actorSubject: 'clerk-user', workspaceId: 'workspace-id', route, key, body, policy, run,
  }, () => 201, () => undefined);
}

test('stores a completed result once and replays it with the original HTTP status', async () => {
  const auth = fakeAuthorization();
  let calls = 0;
  const first = await request(auth, 'strategy-key-1', { objective: 'sample' }, async () => {
    calls += 1;
    return { runId: 'run-1' };
  });
  const second = await request(auth, 'strategy-key-1', { objective: 'sample' }, async () => {
    calls += 1;
    throw new Error('must replay');
  });
  assert.deepEqual(first, { runId: 'run-1' });
  assert.deepEqual(second, first);
  assert.equal(calls, 1);
});

test('rejects payload reuse and never reclaims an ambiguous provider outcome', async () => {
  const auth = fakeAuthorization();
  await request(auth, 'strategy-key-2', { objective: 'first' }, async () => ({ ok: true }));
  await assert.rejects(
    request(auth, 'strategy-key-2', { objective: 'second' }, async () => ({ ok: false })),
    /IDEMPOTENCY_KEY_REUSED/,
  );

  await assert.rejects(
    request(auth, 'strategy-key-3', { objective: 'provider' }, async () => {
      throw Object.assign(new Error('The provider outcome is unknown.'), { code: 'PROVIDER_OUTCOME_UNKNOWN' });
    }),
    /provider outcome is unknown/,
  );
  let retried = false;
  await assert.rejects(
    request(auth, 'strategy-key-3', { objective: 'provider' }, async () => { retried = true; return null; }),
    /PROVIDER_OUTCOME_UNKNOWN/,
  );
  assert.equal(retried, false);
});
