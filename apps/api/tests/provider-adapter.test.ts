import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  extractTextAndUsage,
  isAllowedProviderModel,
  isPublicProviderAddress,
  isRedirectStatus,
  resolvePinnedProviderAddress,
} from '../src/security/provider-adapter.service.js';

test('provider address policy accepts public IPv4 and IPv6 and rejects special-use addresses', () => {
  assert.equal(isPublicProviderAddress('8.8.8.8'), true);
  assert.equal(isPublicProviderAddress('2606:4700:4700::1111'), true);
  for (const address of [
    '127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.1.2', '100.64.0.1',
    '224.0.0.1', '0.0.0.0', '::1', 'fe80::1', 'fc00::1', 'ff02::1',
    '::ffff:127.0.0.1', '2001:db8::1', '2002:7f00:1::1', '64:ff9b::7f00:1',
  ]) assert.equal(isPublicProviderAddress(address), false, address);
});

test('DNS pinning rejects mixed public and private answers and empty answers', async () => {
  await assert.rejects(resolvePinnedProviderAddress('provider.test', async () => [
    { address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 },
  ]), /restricted address/);
  await assert.rejects(resolvePinnedProviderAddress('provider.test', async () => []), /restricted address/);
  assert.deepEqual(await resolvePinnedProviderAddress('provider.test', async () => [
    { address: '8.8.8.8', family: 4 },
  ]), { address: '8.8.8.8', family: 4 });
});

test('provider redirects are rejected and allowlist admits only configured models', () => {
  assert.equal(isRedirectStatus(301), true);
  assert.equal(isRedirectStatus(307), true);
  assert.equal(isRedirectStatus(200), false);
  assert.equal(isAllowedProviderModel('OPENAI', 'gpt-4o-mini'), true);
  assert.equal(isAllowedProviderModel('OPENAI', 'unlisted-model'), false);
});

test('provider response extraction returns proposal text and actual token usage', () => {
  assert.deepEqual(extractTextAndUsage('OPENAI', {
    output: [{ content: [{ type: 'output_text', text: '{"hypothesis":"Try a new format."}' }] }],
    usage: { input_tokens: 23, output_tokens: 11 },
  }), { text: '{"hypothesis":"Try a new format."}', usage: { inputTokens: 23, outputTokens: 11 } });
  assert.deepEqual(extractTextAndUsage('ANTHROPIC', {
    content: [{ type: 'text', text: 'proposal' }], usage: { input_tokens: 12, output_tokens: 4 },
  }), { text: 'proposal', usage: { inputTokens: 12, outputTokens: 4 } });
  assert.deepEqual(extractTextAndUsage('GOOGLE_GEMINI', {
    candidates: [{ content: { parts: [{ text: 'proposal' }] } }],
    usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 5 },
  }), { text: 'proposal', usage: { inputTokens: 9, outputTokens: 5 } });
});
