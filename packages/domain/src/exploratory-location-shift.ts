export type ConfidenceLabel = 'LOW' | 'INSUFFICIENT';
export type ComputationStatus = 'COMPLETED' | 'NOT_COMPUTED';
export type NotComputedReason = 'ANALYSIS_BUDGET_EXCEEDED';

export interface DescriptiveSummary {
  n: number;
  median: number | null;
  iqrLow: number | null;
  iqrHigh: number | null;
  min: number | null;
  max: number | null;
  missingCount: number;
}

export interface ExploratoryComparisonInput {
  groupAValues: (number | null)[];
  groupBValues: (number | null)[];
  groupAUnconfirmedCount?: number;
  groupBUnconfirmedCount?: number;
  samePlatformAndWindow: boolean;
  hasRequiredDenominator: boolean;
  hasValidObservationDates: boolean;
  minRequiredPerGroup?: number;
  maxPairwiseGrid?: number;
  exactNullMaxSumN?: number;
  monteCarloPermutations?: number;
  seed?: number;
}

export interface ExploratoryComparisonResult {
  methodVersion: 'exploratory-location-shift-v1';
  eligible: boolean;
  computationStatus: ComputationStatus;
  notComputedReason: NotComputedReason | null;
  confidenceLabel: ConfidenceLabel;
  ineligibilityReasons: string[];
  descriptiveA: DescriptiveSummary;
  descriptiveB: DescriptiveSummary;
  hodgesLehmannShift: number | null;
  ci95Low: number | null;
  ci95High: number | null;
  criticalRankLower: number | null;
  criticalRankUpper: number | null;
  testMode: 'EXACT_RANK_SUM' | 'MONTE_CARLO_PERMUTATION' | 'NONE';
  pValueExploratory: number | null;
  permutationsUsed: number | null;
  seedUsed: number | null;
  tieCount: number;
  commonShapeCredible: boolean;
}

export interface WilsonInterval {
  proportion: number;
  ci95Low: number;
  ci95High: number;
  numerator: number;
  denominator: number;
}

function sortedQuantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1];
  if (next !== undefined) {
    return sorted[base] + rest * (next - sorted[base]);
  }
  return sorted[base];
}

export function computeDescriptiveSummary(
  values: (number | null)[]
): DescriptiveSummary {
  let missingCount = 0;
  const valid: number[] = [];
  for (const v of values) {
    if (v === null || v === undefined || Number.isNaN(v)) {
      missingCount += 1;
    } else {
      valid.push(v);
    }
  }
  if (valid.length === 0) {
    return {
      n: 0,
      median: null,
      iqrLow: null,
      iqrHigh: null,
      min: null,
      max: null,
      missingCount,
    };
  }
  const sorted = [...valid].sort((a, b) => a - b);
  return {
    n: sorted.length,
    median: Number(sortedQuantile(sorted, 0.5).toFixed(6)),
    iqrLow: Number(sortedQuantile(sorted, 0.25).toFixed(6)),
    iqrHigh: Number(sortedQuantile(sorted, 0.75).toFixed(6)),
    min: sorted[0],
    max: sorted[sorted.length - 1],
    missingCount,
  };
}

/**
 * Deterministic 32-bit PRNG (Mulberry32) for seeded Monte Carlo permutation tests.
 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Exact null distribution of Mann-Whitney U via dynamic programming:
 * dp[k][u] = number of subsets of size k from {1..N} with U-statistic equal to u,
 * computed without ties (standard exact Wilcoxon-Mann-Whitney distribution).
 */
function exactMannWhitneyNullCounts(nA: number, nB: number): Float64Array {
  const maxU = nA * nB;
  const N = nA + nB;
  const dp: Float64Array[] = Array.from(
    { length: nA + 1 },
    () => new Float64Array(maxU + 1)
  );
  dp[0][0] = 1;

  for (let i = 1; i <= N; i += 1) {
    const kMax = Math.min(i, nA);
    for (let k = kMax; k >= 1; k -= 1) {
      const shift = i - k;
      const prevRow = dp[k - 1];
      const curRow = dp[k];
      for (let u = maxU; u >= shift; u -= 1) {
        curRow[u] += prevRow[u - shift];
      }
    }
  }
  return dp[nA];
}

function computeMidRanks(combined: number[]): {
  ranks: number[];
  tieCount: number;
} {
  const indexed = combined.map((val, idx) => ({ val, idx })).sort((a, b) => a.val - b.val);
  const ranks = new Array<number>(combined.length);
  let tieCount = 0;
  let i = 0;
  while (i < indexed.length) {
    let j = i + 1;
    while (j < indexed.length && indexed[j].val === indexed[i].val) {
      j += 1;
    }
    const groupSize = j - i;
    if (groupSize > 1) tieCount += groupSize - 1;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k += 1) {
      ranks[indexed[k].idx] = avgRank;
    }
    i = j;
  }
  return { ranks, tieCount };
}

/**
 * Classical finite-sample Wilcoxon rank-sum two-sided critical U bound at alpha = 0.05:
 * returns largest k >= 1 such that P(U <= k - 1) <= alpha/2 (so lower order index is k - 1,
 * 0-based in sorted pairwise differences B_j - A_i, and upper order index is nA*nB - k).
 */
export function computeWilcoxonCriticalOrderIndex(
  nA: number,
  nB: number,
  alpha = 0.05
): { lowerIdx: number; upperIdx: number; exactTwoSidedTail: number } | null {
  const maxU = nA * nB;
  const counts = exactMannWhitneyNullCounts(nA, nB);
  let total = 0;
  for (let u = 0; u < counts.length; u += 1) total += counts[u];
  if (total === 0) return null;

  let cum = 0;
  let criticalU = -1;
  for (let u = 0; u <= Math.floor(maxU / 2); u += 1) {
    const nextCum = cum + counts[u];
    if (nextCum / total <= alpha / 2) {
      criticalU = u;
      cum = nextCum;
    } else {
      break;
    }
  }

  if (criticalU < 0) return null;
  const lowerIdx = criticalU;
  const upperIdx = maxU - 1 - criticalU;
  if (lowerIdx >= upperIdx) return null;

  return {
    lowerIdx,
    upperIdx,
    exactTwoSidedTail: (2 * cum) / total,
  };
}

/**
 * §6.4 exploratory-location-shift-v1:
 * - Pure deterministic policy & inferential engine.
 * - Returns eligibility, computationStatus, and confidenceLabel separately (§6.5).
 * - Never labels budget exhaustion as INSUFFICIENT; returns NOT_COMPUTED + ANALYSIS_BUDGET_EXCEEDED.
 */
export function runExploratoryLocationShift(
  input: ExploratoryComparisonInput
): ExploratoryComparisonResult {
  const minN = input.minRequiredPerGroup ?? 20;
  const maxGrid = input.maxPairwiseGrid ?? 250_000;
  const exactMaxSumN = input.exactNullMaxSumN ?? 60;
  const mcPermutations = input.monteCarloPermutations ?? 100_000;
  const seed = input.seed ?? 20261213;

  const descriptiveA = computeDescriptiveSummary(input.groupAValues);
  const descriptiveB = computeDescriptiveSummary(input.groupBValues);

  const ineligibilityReasons: string[] = [];
  if (!input.hasValidObservationDates) {
    ineligibilityReasons.push('Missing or incomparable observation dates');
  }
  if (!input.samePlatformAndWindow) {
    ineligibilityReasons.push('Incompatible platform, metric definition, or observation window');
  }
  if (!input.hasRequiredDenominator) {
    ineligibilityReasons.push('Required metric denominator is absent');
  }
  if ((input.groupAUnconfirmedCount ?? 0) > 0 || (input.groupBUnconfirmedCount ?? 0) > 0) {
    ineligibilityReasons.push('Unconfirmed AI-suggested tags present in comparison groups');
  }
  if (descriptiveA.n < minN) {
    ineligibilityReasons.push(`Group A has ${descriptiveA.n} eligible mature posts (requires ${minN})`);
  }
  if (descriptiveB.n < minN) {
    ineligibilityReasons.push(`Group B has ${descriptiveB.n} eligible mature posts (requires ${minN})`);
  }

  if (ineligibilityReasons.length > 0) {
    return {
      methodVersion: 'exploratory-location-shift-v1',
      eligible: false,
      computationStatus: 'COMPLETED',
      notComputedReason: null,
      confidenceLabel: 'INSUFFICIENT',
      ineligibilityReasons,
      descriptiveA,
      descriptiveB,
      hodgesLehmannShift: null,
      ci95Low: null,
      ci95High: null,
      criticalRankLower: null,
      criticalRankUpper: null,
      testMode: 'NONE',
      pValueExploratory: null,
      permutationsUsed: null,
      seedUsed: null,
      tieCount: 0,
      commonShapeCredible: false,
    };
  }

  const validA = input.groupAValues.filter((v): v is number => v !== null && !Number.isNaN(v));
  const validB = input.groupBValues.filter((v): v is number => v !== null && !Number.isNaN(v));
  const nA = validA.length;
  const nB = validB.length;
  const gridSize = nA * nB;

  if (gridSize > maxGrid) {
    return {
      methodVersion: 'exploratory-location-shift-v1',
      eligible: true,
      computationStatus: 'NOT_COMPUTED',
      notComputedReason: 'ANALYSIS_BUDGET_EXCEEDED',
      confidenceLabel: 'LOW',
      ineligibilityReasons: [],
      descriptiveA,
      descriptiveB,
      hodgesLehmannShift: null,
      ci95Low: null,
      ci95High: null,
      criticalRankLower: null,
      criticalRankUpper: null,
      testMode: 'NONE',
      pValueExploratory: null,
      permutationsUsed: null,
      seedUsed: null,
      tieCount: 0,
      commonShapeCredible: false,
    };
  }

  // Common-shape check: compare IQR spread ratio conservatively
  const iqrA = (descriptiveA.iqrHigh ?? 0) - (descriptiveA.iqrLow ?? 0);
  const iqrB = (descriptiveB.iqrHigh ?? 0) - (descriptiveB.iqrLow ?? 0);
  const maxIqr = Math.max(iqrA, iqrB);
  const minIqr = Math.min(iqrA, iqrB);
  const commonShapeCredible = maxIqr === 0 ? true : minIqr === 0 ? maxIqr < 1e-6 : maxIqr / minIqr <= 4;

  // Compute bounded pairwise differences B_j - A_i in chunks
  const diffs = new Float64Array(gridSize);
  let ptr = 0;
  for (let j = 0; j < nB; j += 1) {
    const bj = validB[j];
    for (let i = 0; i < nA; i += 1) {
      diffs[ptr] = bj - validA[i];
      ptr += 1;
    }
  }
  diffs.sort();

  const hlShift =
    gridSize % 2 === 1
      ? diffs[(gridSize - 1) / 2]
      : (diffs[gridSize / 2 - 1] + diffs[gridSize / 2]) / 2;

  // Mann-Whitney U test with mid-ranks
  const combined = [...validA, ...validB];
  const { ranks, tieCount } = computeMidRanks(combined);
  let rankSumB = 0;
  for (let idx = nA; idx < nA + nB; idx += 1) {
    rankSumB += ranks[idx];
  }
  const uB = rankSumB - (nB * (nB + 1)) / 2;
  const uMinObserved = Math.min(uB, gridSize - uB);

  let testMode: ExploratoryComparisonResult['testMode'] = 'EXACT_RANK_SUM';
  let pValue = 1;
  let permutationsUsed: number | null = null;
  let seedUsed: number | null = null;

  if (nA + nB <= exactMaxSumN && tieCount === 0) {
    const counts = exactMannWhitneyNullCounts(nA, nB);
    let total = 0;
    let extreme = 0;
    for (let u = 0; u < counts.length; u += 1) {
      total += counts[u];
      if (u <= uMinObserved || gridSize - u <= uMinObserved) {
        extreme += counts[u];
      }
    }
    pValue = Math.min(1, extreme / total);
  } else {
    testMode = 'MONTE_CARLO_PERMUTATION';
    permutationsUsed = mcPermutations;
    seedUsed = seed;
    const rng = createSeededRng(seed);
    const rankCopy = new Float64Array(ranks);
    const totalN = rankCopy.length;
    const obsDiffFromMean = Math.abs(uB - gridSize / 2);
    let extremeCount = 0;

    for (let p = 0; p < mcPermutations; p += 1) {
      // Partial Fisher-Yates for the last nB items
      let permRankSumB = 0;
      for (let step = 0; step < nB; step += 1) {
        const swapIdx = Math.floor(rng() * (totalN - step));
        const picked = rankCopy[swapIdx];
        rankCopy[swapIdx] = rankCopy[totalN - 1 - step];
        rankCopy[totalN - 1 - step] = picked;
        permRankSumB += picked;
      }
      const permU = permRankSumB - (nB * (nB + 1)) / 2;
      if (Math.abs(permU - gridSize / 2) >= obsDiffFromMean - 1e-12) {
        extremeCount += 1;
      }
    }
    pValue = (extremeCount + 1) / (mcPermutations + 1);
  }

  const crit = computeWilcoxonCriticalOrderIndex(nA, nB, 0.05);
  const ci95Low = commonShapeCredible && crit ? Number(diffs[crit.lowerIdx].toFixed(6)) : null;
  const ci95High = commonShapeCredible && crit ? Number(diffs[crit.upperIdx].toFixed(6)) : null;

  return {
    methodVersion: 'exploratory-location-shift-v1',
    eligible: true,
    computationStatus: 'COMPLETED',
    notComputedReason: null,
    confidenceLabel: 'LOW',
    ineligibilityReasons: [],
    descriptiveA,
    descriptiveB,
    hodgesLehmannShift: commonShapeCredible ? Number(hlShift.toFixed(6)) : null,
    ci95Low,
    ci95High,
    criticalRankLower: crit ? crit.lowerIdx + 1 : null,
    criticalRankUpper: crit ? crit.upperIdx + 1 : null,
    testMode,
    pValueExploratory: Number(pValue.toFixed(6)),
    permutationsUsed,
    seedUsed,
    tieCount,
    commonShapeCredible,
  };
}

/**
 * §6.4: Two-sided 95% Wilson score interval for proportions.
 */
export function computeWilsonScoreInterval(
  numerator: number,
  denominator: number,
  z = 1.959963984540054
): WilsonInterval {
  if (denominator <= 0) {
    return {
      proportion: 0,
      ci95Low: 0,
      ci95High: 0,
      numerator,
      denominator,
    };
  }
  const p = numerator / denominator;
  const z2 = z * z;
  const denom = 1 + z2 / denominator;
  const center = (p + z2 / (2 * denominator)) / denom;
  const margin =
    (z * Math.sqrt((p * (1 - p) + z2 / (4 * denominator)) / denominator)) / denom;

  return {
    proportion: Number(p.toFixed(6)),
    ci95Low: Number(Math.max(0, center - margin).toFixed(6)),
    ci95High: Number(Math.min(1, center + margin).toFixed(6)),
    numerator,
    denominator,
  };
}
