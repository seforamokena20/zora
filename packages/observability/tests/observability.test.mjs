import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redactSensitive } from '../src/index.ts';

test('structured log redaction removes secret-named fields recursively', () => {
  const safe = redactSensitive({
    workspaceId: 'workspace-1',
    authorization: 'Bearer abc.def.ghi',
    nested: {
      apiKey: 'sk-live-secret-value',
      api_key: 'secret',
      token: 'xyz',
      password: 'hunter2',
      keyCiphertext: 'cipher',
      wrappedDek: 'dek',
      authTag: 'tag',
      credentialId: 'credential-1',
      provider: 'OPENAI',
    },
    list: [{ secret: 'hidden', label: 'visible' }],
  });

  assert.deepEqual(safe, {
    workspaceId: 'workspace-1',
    authorization: '[REDACTED]',
    nested: {
      apiKey: '[REDACTED]',
      api_key: '[REDACTED]',
      token: '[REDACTED]',
      password: '[REDACTED]',
      keyCiphertext: '[REDACTED]',
      wrappedDek: '[REDACTED]',
      authTag: '[REDACTED]',
      credentialId: '[REDACTED]',
      provider: 'OPENAI',
    },
    list: [{ secret: '[REDACTED]', label: 'visible' }],
  });
});

test('string redaction strips bearer headers and provider key prefixes', () => {
  assert.equal(redactSensitive('Authorization: Bearer session.jwt.value'), 'Authorization: Bearer [REDACTED]');
  assert.equal(redactSensitive('key sk_live_1234567890abcdef leaked'), 'key [REDACTED] leaked');
  assert.equal(redactSensitive('key sk_test_1234567890abcdef leaked'), 'key [REDACTED] leaked');
  assert.equal(redactSensitive('key pk_test_1234567890abcdef leaked'), 'key [REDACTED] leaked');
  assert.equal(redactSensitive('key napi_1234567890abcdef leaked'), 'key [REDACTED] leaked');
  assert.equal(redactSensitive('key sk-proj-1234567890abcdef leaked'), 'key [REDACTED] leaked');
  assert.equal(redactSensitive('key AIzaSyABCDEFGHIJKLMNOPQRSTUVWX leaked'), 'key [REDACTED] leaked');
});

test('non-sensitive primitives and arrays pass through unchanged', () => {
  assert.equal(redactSensitive(42), 42);
  assert.equal(redactSensitive(null), null);
  assert.equal(redactSensitive('plain caption text'), 'plain caption text');
  assert.deepEqual(redactSensitive([1, 'ok', { label: 'x' }]), [1, 'ok', { label: 'x' }]);
});
