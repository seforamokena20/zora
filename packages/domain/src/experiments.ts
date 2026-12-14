export type ExperimentDesignStatus =
  | 'ESTIMABLE'
  | 'DESIGN_NOT_ESTIMABLE'
  | 'INCONCLUSIVE';

export interface ExperimentSamplePlanInput {
  baselineRateFraction: number | null;
  mdeRelativePct: number;
  weeklySlots: number;
  alpha?: number;
  power?: number;
  maxWeeksHorizon?: number;
}

export interface ExperimentSamplePlanOutput {
  designStatus: ExperimentDesignStatus;
  requiredNPerArm: number | null;
  totalRequiredN: number | null;
  estimatedWeeks: number | null;
  alpha: number;
  power: number;
  methodVersion: 'two-proportion-z-v2';
  reason: string;
}

function normalQuantile(p: number): number {
  // Acklam's rational approximation, deterministic to double precision.
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lower = 0.02425;
  const upper = 1 - lower;
  if (p < lower) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > upper) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * §7 Deterministic experiment sample-size & duration planner.
 */
export function planExperimentSampleSize(
  input: ExperimentSamplePlanInput
): ExperimentSamplePlanOutput {
  const alpha = input.alpha ?? 0.05;
  const power = input.power ?? 0.8;
  const maxWeeks = input.maxWeeksHorizon ?? 26;

  if (
    input.baselineRateFraction === null ||
    !Number.isFinite(input.baselineRateFraction) ||
    input.baselineRateFraction <= 0 ||
    input.baselineRateFraction >= 1 ||
    !Number.isFinite(input.mdeRelativePct) ||
    input.mdeRelativePct <= 0 ||
    input.baselineRateFraction * (1 + input.mdeRelativePct / 100) >= 1 ||
    !Number.isInteger(input.weeklySlots) ||
    input.weeklySlots <= 0 ||
    !Number.isFinite(alpha) || alpha <= 0 || alpha >= 1 ||
    !Number.isFinite(power) || power <= 0.5 || power >= 1 ||
    !Number.isFinite(maxWeeks) || maxWeeks <= 0
  ) {
    return {
      designStatus: 'DESIGN_NOT_ESTIMABLE',
      requiredNPerArm: null,
      totalRequiredN: null,
      estimatedWeeks: null,
      alpha,
      power,
      methodVersion: 'two-proportion-z-v2',
      reason: 'Baseline rate, relative MDE, alpha, power, or posting cadence is outside the estimable range.',
    };
  }

  const p1 = input.baselineRateFraction;
  const p2 = p1 * (1 + input.mdeRelativePct / 100);
  const pooled = (p1 + p2) / 2;
  const zAlpha = normalQuantile(1 - alpha / 2);
  const zPower = normalQuantile(power);
  const numerator = zAlpha * Math.sqrt(2 * pooled * (1 - pooled)) +
    zPower * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2));
  const rawN = Math.ceil((numerator ** 2) / ((p2 - p1) ** 2));
  const nPerArm = Math.max(20, rawN);
  const totalN = nPerArm * 2;
  const weeks = Math.ceil(totalN / input.weeklySlots);

  if (weeks > maxWeeks || nPerArm > 1500) {
    return {
      designStatus: 'INCONCLUSIVE',
      requiredNPerArm: nPerArm,
      totalRequiredN: totalN,
      estimatedWeeks: weeks,
      alpha,
      power,
      methodVersion: 'two-proportion-z-v2',
      reason: `Estimated duration (~${weeks} weeks) exceeds ${maxWeeks}-week horizon; small accounts default to INCONCLUSIVE if sample requirements cannot be reached.`,
    };
  }

  return {
    designStatus: 'ESTIMABLE',
    requiredNPerArm: nPerArm,
    totalRequiredN: totalN,
    estimatedWeeks: weeks,
    alpha,
    power,
    methodVersion: 'two-proportion-z-v2',
    reason: `Requires ${nPerArm} mature posts per arm (${totalN} total) over ~${weeks} weeks.`,
  };
}
