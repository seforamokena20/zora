import { computeDescriptiveSummary, type DescriptiveSummary } from './exploratory-location-shift.ts';
import { evaluatePostMaturity, type PostEligibility } from './maturity.ts';

export const METRIC_DEFINITION_VERSION = 'metric-def-v2' as const;
export type MetricDenominator = 'REACH' | 'IMPRESSIONS' | 'SOURCE_PROVIDED' | 'NONE';
export type MetricSnapshotKind = 'CUMULATIVE' | 'PER_POST';

export interface EngagementMetrics {
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  reach: number | null;
  impressions: number | null;
}

export interface EngagementRateResult {
  value: number | null;
  numerator: number | null;
  denominator: number | null;
  denominatorKind: MetricDenominator;
  definitionVersion: typeof METRIC_DEFINITION_VERSION;
}

export function computeEngagementRate(
  metrics: EngagementMetrics,
  denominatorKind: 'REACH' | 'IMPRESSIONS',
): EngagementRateResult {
  const numeratorParts = [metrics.likes, metrics.comments, metrics.shares, metrics.saves];
  const denominator = denominatorKind === 'REACH' ? metrics.reach : metrics.impressions;
  if (numeratorParts.some((value) => value === null || !Number.isFinite(value) || value < 0) ||
      denominator === null || !Number.isFinite(denominator) || denominator <= 0) {
    return {
      value: null,
      numerator: null,
      denominator: denominator ?? null,
      denominatorKind: denominator === null ? 'NONE' : denominatorKind,
      definitionVersion: METRIC_DEFINITION_VERSION,
    };
  }
  const numerator = numeratorParts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  return {
    value: Number((numerator / denominator).toFixed(8)),
    numerator,
    denominator,
    denominatorKind,
    definitionVersion: METRIC_DEFINITION_VERSION,
  };
}

export interface AnalyticsSnapshotInput {
  postId: string;
  platform: string;
  format: string;
  pillarKey: string | null;
  pillarConfirmed: boolean;
  publishedAt: string | null;
  observedAt: string;
  windowKey: string | null;
  denominatorKind?: 'REACH' | 'IMPRESSIONS' | null;
  metricKind: MetricSnapshotKind;
  reach: number | null;
  impressions: number | null;
  saves: number | null;
  interactions: number | null;
}

export interface MetricGroupSummary {
  platform: string;
  format: string;
  pillarKey: string | null;
  pillarConfirmed: boolean;
  observedAt: string;
  windowKey: string | null;
  denominatorKind: 'REACH' | 'IMPRESSIONS' | null;
  metricKind: MetricSnapshotKind;
  postCount: number;
  matureCount: number;
  eligibilityCounts: Record<PostEligibility, number>;
  reach: DescriptiveSummary & { total: number | null };
  impressions: DescriptiveSummary & { total: number | null };
  saves: DescriptiveSummary & { total: number | null };
  interactions: DescriptiveSummary & { total: number | null };
  dataQuality: { missingReach: number; missingImpressions: number; missingSaves: number; missingInteractions: number };
}

function summarizeMetric(values: Array<number | null>): DescriptiveSummary & { total: number | null } {
  const summary = computeDescriptiveSummary(values);
  const valid = values.filter((value): value is number => value !== null && Number.isFinite(value));
  return { ...summary, total: valid.length === 0 ? null : Number(valid.reduce((a, b) => a + b, 0).toFixed(6)) };
}

/**
 * Deterministic summary grouped by exact platform/format/pillar/observation/window shape.
 * Cumulative snapshots at different observed_at values never share a total.
 */
export function computeGroupedDescriptiveAnalytics(
  snapshots: AnalyticsSnapshotInput[],
): MetricGroupSummary[] {
  const groups = new Map<string, AnalyticsSnapshotInput[]>();
  for (const snapshot of snapshots) {
    const key = JSON.stringify([
      snapshot.platform,
      snapshot.format,
      snapshot.pillarConfirmed ? snapshot.pillarKey : null,
      snapshot.pillarConfirmed,
      snapshot.observedAt,
      snapshot.windowKey,
      snapshot.denominatorKind ?? null,
      snapshot.metricKind,
    ]);
    const group = groups.get(key) ?? [];
    group.push(snapshot);
    groups.set(key, group);
  }

  return [...groups.values()].map((group) => {
    const first = group[0];
    const eligibilityCounts: Record<PostEligibility, number> = {
      MATURE: 0,
      TOO_NEW: 0,
      AGE_UNKNOWN: 0,
      WINDOW_UNKNOWN: 0,
    };
    for (const post of group) {
      const denominator = post.denominatorKind === 'REACH'
        ? post.reach
        : post.denominatorKind === 'IMPRESSIONS'
          ? post.impressions
          : post.reach ?? post.impressions;
      const maturity = evaluatePostMaturity({
        publishedAt: post.publishedAt,
        observedAt: post.observedAt,
        hasRequiredDenominator: denominator !== null && Number.isFinite(denominator) && denominator > 0,
        isWindowKnown: post.windowKey !== null,
      });
      eligibilityCounts[maturity.eligibility] += 1;
    }
    const reach = group.map((item) => item.reach);
    const impressions = group.map((item) => item.impressions);
    const saves = group.map((item) => item.saves);
    const interactions = group.map((item) => item.interactions);
    return {
      platform: first.platform,
      format: first.format,
      pillarKey: first.pillarConfirmed ? first.pillarKey : null,
      pillarConfirmed: first.pillarConfirmed,
      observedAt: first.observedAt,
      windowKey: first.windowKey,
      denominatorKind: first.denominatorKind ?? null,
      metricKind: first.metricKind,
      postCount: new Set(group.map((item) => item.postId)).size,
      matureCount: eligibilityCounts.MATURE,
      eligibilityCounts,
      reach: summarizeMetric(reach),
      impressions: summarizeMetric(impressions),
      saves: summarizeMetric(saves),
      interactions: summarizeMetric(interactions),
      dataQuality: {
        missingReach: reach.filter((value) => value === null).length,
        missingImpressions: impressions.filter((value) => value === null).length,
        missingSaves: saves.filter((value) => value === null).length,
        missingInteractions: interactions.filter((value) => value === null).length,
      },
    };
  }).sort((a, b) => JSON.stringify([a.platform, a.format, a.pillarKey, a.observedAt, a.windowKey, a.denominatorKind])
    .localeCompare(JSON.stringify([b.platform, b.format, b.pillarKey, b.observedAt, b.windowKey, b.denominatorKind])));
}
