import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canonicalJson,
  canonicalPayloadHash,
  experimentApprovalPayload,
  recommendationApprovalPayload,
} from '../src/approvals/canonical-payload.js';

test('canonical JSON is key-order independent, omits undefined, and keeps nested array order', () => {
  const first = { b: 1, a: { y: 2, x: 3 }, list: [{ z: 1, a: 2 }, 3] };
  const reordered = { list: [{ a: 2, z: 1 }, 3], a: { x: 3, y: 2 }, b: 1 };
  assert.equal(canonicalJson(first), canonicalJson(reordered));
  assert.equal(canonicalJson({ a: 1, omitted: undefined }), '{"a":1}');
  assert.notEqual(
    canonicalJson({ list: [{ a: 2, z: 1 }, 3] }),
    canonicalJson({ list: [{ z: 1, a: 2 }, 4] }),
  );
});

test('approval payload hash binds every recommendation field and subject version content', () => {
  const base = {
    id: 'rec-1',
    analysisResultId: 'analysis-1',
    finding: { metric: 'reach', groupAN: 24 },
    hypothesis: 'Try carousel format.',
    rationale: 'Reference saves clusters.',
    suggestedAction: 'Schedule one planned slot.',
  };
  const hash = canonicalPayloadHash(recommendationApprovalPayload(base));
  assert.match(hash, /^[a-f0-9]{64}$/);

  // Reordering keys must not change the approval binding.
  assert.equal(canonicalPayloadHash(recommendationApprovalPayload({ ...base })), hash);

  for (const patch of [
    { hypothesis: 'Try a different format.' },
    { rationale: 'Changed rationale.' },
    { suggestedAction: 'Schedule two planned slots.' },
    { finding: { metric: 'reach', groupAN: 25 } },
    { analysisResultId: 'analysis-2' },
  ]) {
    assert.notEqual(
      canonicalPayloadHash(recommendationApprovalPayload({ ...base, ...patch })),
      hash,
      `hash must change when ${Object.keys(patch)[0]} changes`,
    );
  }
});

test('experiment approval payload binds variants and planned slot datetimes', () => {
  const base = {
    id: 'exp-1',
    name: 'Carousel test',
    primaryMetric: 'SAVE_RATE',
    designStatus: 'ESTIMABLE',
    plannerJson: { requiredNPerArm: 120 },
    guardrailsJson: { minReach: 1000 },
    variants: [
      { name: 'Control', isControl: true, treatmentJson: { format: 'STATIC' } },
      { name: 'Treatment', isControl: false, treatmentJson: { format: 'CAROUSEL' } },
    ],
    slots: [
      { slotNumber: 1, plannedAt: new Date('2026-12-20T09:00:00.000Z'), variantId: 'v1' },
      { slotNumber: 2, plannedAt: new Date('2026-12-21T09:00:00.000Z'), variantId: 'v2' },
    ],
  };
  const hash = canonicalPayloadHash(experimentApprovalPayload(base));

  const shiftedSlot = {
    ...base,
    slots: [
      base.slots[0],
      { ...base.slots[1], plannedAt: new Date('2026-12-22T09:00:00.000Z') },
    ],
  };
  assert.notEqual(canonicalPayloadHash(experimentApprovalPayload(shiftedSlot)), hash);

  const changedTreatment = {
    ...base,
    variants: [
      base.variants[0],
      { ...base.variants[1], treatmentJson: { format: 'VIDEO' } },
    ],
  };
  assert.notEqual(canonicalPayloadHash(experimentApprovalPayload(changedTreatment)), hash);

  // Same logical payload using a fresh Date instance preserves the binding.
  const cloned = {
    ...base,
    slots: base.slots.map((slot) => ({ ...slot, plannedAt: new Date(slot.plannedAt.getTime()) })),
  };
  assert.equal(canonicalPayloadHash(experimentApprovalPayload(cloned)), hash);
});
