import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  apiResultSchema,
  createBrandRequestSchema,
  createWorkspaceRequestSchema,
  jsonSchemas,
  recommendationGenerateRequestSchema,
  updateBrandRequestSchema,
  updateWorkspaceRequestSchema,
} from '../dist/index.js';

test('workspace contract trims valid names and rejects unknown fields', () => {
  assert.deepEqual(createWorkspaceRequestSchema.parse({ name: '  Studio  ' }), { name: 'Studio' });
  assert.equal(createWorkspaceRequestSchema.safeParse({ name: 'Studio', kind: 'DEMO' }).success, false);
  assert.equal(createWorkspaceRequestSchema.safeParse({ name: '  ' }).success, false);
});

test('brand contract preserves nullable website URL and rejects malformed fields', () => {
  const parsed = createBrandRequestSchema.parse({
    name: 'Brand',
    industry: 'Beauty',
    description: 'A brand description.',
    websiteUrl: null,
  });
  assert.equal(parsed.websiteUrl, null);
  assert.equal(createBrandRequestSchema.safeParse({
    name: 'Brand', industry: 'Beauty', description: 'Description', websiteUrl: 'not-a-url',
  }).success, false);
  assert.equal(createBrandRequestSchema.safeParse({
    name: 'Brand', industry: 'Beauty', description: 'Description', extra: true,
  }).success, false);
});

test('discriminated API result accepts either matching branch and rejects mismatched payloads', () => {
  assert.equal(apiResultSchema.safeParse({ result: 'ok', data: { ready: true } }).success, true);
  assert.equal(apiResultSchema.safeParse({ result: 'error', code: 'BAD_INPUT', message: 'Invalid.' }).success, true);
  assert.equal(apiResultSchema.safeParse({ result: 'error', data: {} }).success, false);
});

test('patch contracts require a change and keep unknown fields out', () => {
  assert.equal(updateWorkspaceRequestSchema.safeParse({}).success, false);
  assert.equal(updateWorkspaceRequestSchema.safeParse({ name: 'Renamed' }).success, true);
  assert.equal(updateBrandRequestSchema.safeParse({ description: 'Updated description' }).success, true);
  assert.equal(updateBrandRequestSchema.safeParse({ unsupported: true }).success, false);
});

test('generated JSON schemas expose strict objects and nullable website values', () => {
  assert.equal(jsonSchemas.CreateWorkspaceRequest.additionalProperties, false);
  const brandProperties = jsonSchemas.CreateBrandRequest.properties;
  assert.deepEqual(brandProperties.websiteUrl.anyOf.map((variant) => variant.type), ['string', 'null']);
});

test('recommendation generation defaults to deterministic and requires full confirmation for BYOK', () => {
  const analysisResultId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  assert.equal(recommendationGenerateRequestSchema.parse({ analysisResultId }).mode, 'DETERMINISTIC');
  assert.equal(recommendationGenerateRequestSchema.safeParse({ analysisResultId, mode: 'BYOK' }).success, false);
  assert.equal(recommendationGenerateRequestSchema.safeParse({
    analysisResultId, mode: 'BYOK', provider: 'OPENAI', model: 'gpt-4o-mini',
    credentialId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', costConfirmed: true,
  }).success, true);
});
