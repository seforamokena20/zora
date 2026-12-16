import { createHash } from 'node:crypto';

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
}

export function canonicalPayloadHash(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

export function recommendationApprovalPayload(rec: {
  id: string;
  analysisResultId: string;
  finding: unknown;
  hypothesis: string | null;
  rationale: string | null;
  suggestedAction: string | null;
}) {
  return {
    id: rec.id,
    analysisResultId: rec.analysisResultId,
    finding: rec.finding,
    hypothesis: rec.hypothesis,
    rationale: rec.rationale,
    suggestedAction: rec.suggestedAction,
  };
}

export function experimentApprovalPayload(experiment: {
  id: string;
  name: string;
  primaryMetric: string;
  designStatus: string;
  plannerJson: unknown;
  guardrailsJson: unknown;
  variants: Array<{ name: string; isControl: boolean; treatmentJson: unknown }>;
  slots: Array<{ slotNumber: number; plannedAt: Date; variantId: string }>;
}) {
  return {
    id: experiment.id,
    name: experiment.name,
    primaryMetric: experiment.primaryMetric,
    designStatus: experiment.designStatus,
    planner: experiment.plannerJson,
    guardrails: experiment.guardrailsJson,
    variants: experiment.variants.map((item) => ({
      name: item.name,
      isControl: item.isControl,
      treatment: item.treatmentJson,
    })),
    slots: experiment.slots.map((item) => ({
      number: item.slotNumber,
      at: item.plannedAt.toISOString(),
      variantId: item.variantId,
    })),
  };
}
