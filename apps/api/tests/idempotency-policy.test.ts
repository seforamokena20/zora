import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideIdempotencyClaim } from '../src/idempotency/claim-policy.js';
import { idempotencyRouteKey, resolveRoutePolicy } from '../src/idempotency/route-policy.js';

const now = new Date('2026-12-15T12:00:00.000Z');
const base = {
  requestHash: 'same-payload',
  status: 'IN_PROGRESS' as const,
  expiresAt: new Date(now.getTime() + 60_000),
  leaseExpiresAt: new Date(now.getTime() + 10_000),
  errorCode: null,
};

test('same key with a different body is rejected; completed work is replayed', () => {
  assert.deepEqual(decideIdempotencyClaim(base, 'different-payload', now), {
    kind: 'REJECT', code: 'IDEMPOTENCY_KEY_REUSED',
  });
  assert.deepEqual(decideIdempotencyClaim({ ...base, status: 'COMPLETED' }, 'same-payload', now), { kind: 'REPLAY' });
});

test('active leases reject duplicates while failed and expired leases can be CAS-reclaimed', () => {
  assert.deepEqual(decideIdempotencyClaim(base, 'same-payload', now), {
    kind: 'REJECT', code: 'IDEMPOTENCY_REQUEST_IN_PROGRESS',
  });
  assert.deepEqual(decideIdempotencyClaim({ ...base, status: 'FAILED' }, 'same-payload', now), { kind: 'RECLAIM' });
  assert.deepEqual(decideIdempotencyClaim({ ...base, leaseExpiresAt: new Date(now.getTime() - 1) }, 'same-payload', now), { kind: 'RECLAIM' });
  assert.deepEqual(decideIdempotencyClaim({ ...base, expiresAt: new Date(now.getTime() - 1) }, 'new-payload', now), { kind: 'RECLAIM' });
});

test('ambiguous provider outcomes fail closed and write routes receive bounded route policies', () => {
  assert.deepEqual(decideIdempotencyClaim({ ...base, errorCode: 'PROVIDER_OUTCOME_UNKNOWN' }, 'same-payload', now), {
    kind: 'REJECT', code: 'PROVIDER_OUTCOME_UNKNOWN',
  });
  assert.deepEqual(decideIdempotencyClaim({
    ...base, errorCode: 'PROVIDER_OUTCOME_UNKNOWN', expiresAt: new Date(now.getTime() - 1),
  }, 'new-payload', now), { kind: 'REJECT', code: 'PROVIDER_OUTCOME_UNKNOWN' });
  const route = idempotencyRouteKey(
    'POST',
    '/api/v1/workspaces/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/brands/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/strategies/generate',
  );
  assert.equal(route, 'POST /api/v1/workspaces/:id/brands/:id/strategies/generate');
  const policy = resolveRoutePolicy(route);
  assert.equal(policy?.hardTimeoutMs, 25_000);
  assert.equal(policy?.leaseDurationMs, 55_000);
  assert.equal(resolveRoutePolicy('GET /api/v1/workspaces/:id'), null);
  assert.equal(resolveRoutePolicy('POST /api/v1/workspaces/:id/deletion'), null);
});
