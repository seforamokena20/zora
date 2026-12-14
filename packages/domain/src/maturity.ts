export type PostEligibility =
  | 'MATURE'
  | 'TOO_NEW'
  | 'AGE_UNKNOWN'
  | 'WINDOW_UNKNOWN';

export interface MaturityEvaluationInput {
  publishedAt: string | null | undefined;
  observedAt: string;
  hasRequiredDenominator: boolean;
  isWindowKnown: boolean;
}

export interface MaturityEvaluationResult {
  eligibility: PostEligibility;
  ageCompleteDays: number | null;
  reason?: string;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * §5.8 maturity-policy-v2:
 * - A post is MATURE when it is at least 30 complete days old at user-confirmed observed_at.
 * - < 30 complete days -> TOO_NEW.
 * - Missing or invalid publication timestamp -> AGE_UNKNOWN.
 * - Missing denominator / unknown metric window -> WINDOW_UNKNOWN.
 */
export function evaluatePostMaturity(
  input: MaturityEvaluationInput
): MaturityEvaluationResult {
  const obsMs = Date.parse(input.observedAt);
  if (Number.isNaN(obsMs)) {
    return {
      eligibility: 'AGE_UNKNOWN',
      ageCompleteDays: null,
      reason: 'Invalid export observation date (observed_at)',
    };
  }

  if (!input.publishedAt) {
    return {
      eligibility: 'AGE_UNKNOWN',
      ageCompleteDays: null,
      reason: 'Missing published_at timestamp',
    };
  }

  const pubMs = Date.parse(input.publishedAt);
  if (Number.isNaN(pubMs)) {
    return {
      eligibility: 'AGE_UNKNOWN',
      ageCompleteDays: null,
      reason: 'Invalid published_at timestamp',
    };
  }

  const completeDays = Math.floor((obsMs - pubMs) / MS_PER_DAY);
  if (completeDays < 0) {
    return {
      eligibility: 'AGE_UNKNOWN',
      ageCompleteDays: completeDays,
      reason: 'published_at occurs after observed_at',
    };
  }

  if (!input.isWindowKnown || !input.hasRequiredDenominator) {
    return {
      eligibility: 'WINDOW_UNKNOWN',
      ageCompleteDays: completeDays,
      reason: 'Metric observation window or required denominator is missing',
    };
  }

  if (completeDays < 30) {
    return {
      eligibility: 'TOO_NEW',
      ageCompleteDays: completeDays,
      reason: `Post is ${completeDays} complete days old (< 30-day maturity threshold)`,
    };
  }

  return {
    eligibility: 'MATURE',
    ageCompleteDays: completeDays,
  };
}
