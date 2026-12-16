import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { apiRequest, clearApiClient, configureApiClient } from '../dist/index.js';

afterEach(() => clearApiClient());

test('API client attaches the in-memory Clerk token and idempotency key to writes', async () => {
  let observed;
  configureApiClient({
    baseUrl: 'https://api.example.test/api/v1/',
    getToken: async () => 'short-lived-session-token',
    fetcher: async (url, init) => {
      observed = { url, headers: new Headers(init.headers) };
      return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { 'content-type': 'application/json' } });
    },
  });

  assert.deepEqual(await apiRequest('/workspaces', { method: 'POST', body: JSON.stringify({ name: 'Test' }) }), { ok: true });
  assert.equal(observed.url, 'https://api.example.test/api/v1/workspaces');
  assert.equal(observed.headers.get('Authorization'), 'Bearer short-lived-session-token');
  assert.match(observed.headers.get('Idempotency-Key'), /^[a-f0-9-]{36}$/i);
});

test('API client preserves a caller-supplied idempotency key for retries', async () => {
  let observedKey;
  configureApiClient({
    baseUrl: 'https://api.example.test',
    getToken: async () => 'token',
    fetcher: async (_url, init) => {
      observedKey = new Headers(init.headers).get('Idempotency-Key');
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  await apiRequest('/resource', { method: 'PATCH', headers: { 'Idempotency-Key': 'retry-stable-key' }, body: '{}' });
  assert.equal(observedKey, 'retry-stable-key');
});
