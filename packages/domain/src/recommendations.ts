const FORBIDDEN_AI_COMPARATIVE_OR_CAUSAL =
  /\b(outperforms?|outperformed|outperforming|higher|lower|better|worse|increased?|increases|increasing|decreased?|decreases|decreasing|caused|causes|causing|statistically\s+significant)\b/i;

/**
 * §9.4 (9a) Evidence Truth Rule:
 * AI-authored fields (hypothesis, rationale, suggestedAction) may cite allowlisted
 * evidence IDs/structural numbers, but cannot write unallowlisted numbers,
 * percentages, dates, or comparative/causal performance claims.
 */
export function validateRecommendationModelOutput(params: {
  hypothesis: string;
  rationale: string;
  suggestedAction: string;
  citedEvidenceIds: string[];
  allowedNumericTokens: string[];
  allowedEvidenceIds: string[];
}): { valid: boolean; violations: string[] } {
  const violations: string[] = [];
  const combined = `${params.hypothesis} ${params.rationale} ${params.suggestedAction}`;

  const comp = combined.match(FORBIDDEN_AI_COMPARATIVE_OR_CAUSAL);
  if (comp) {
    violations.push(`Disallowed comparative/causal term in model prose: "${comp[0]}"`);
  }

  const allowedNums = new Set(params.allowedNumericTokens);
  const evidenceIdPattern = /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi;
  const textualEvidenceIds = combined.match(evidenceIdPattern) ?? [];
  const numericText = combined.replace(evidenceIdPattern, ' ');
  const foundNums = numericText.match(/\b\d+(?:\.\d+)?%?\b/g) ?? [];
  for (const num of foundNums) {
    if (!allowedNums.has(num)) {
      violations.push(`Unallowlisted numeric token "${num}" in model prose`);
    }
  }

  const allowedEv = new Set(params.allowedEvidenceIds.map((id) => id.toLowerCase()));
  for (const evId of new Set([...params.citedEvidenceIds, ...textualEvidenceIds])) {
    if (!allowedEv.has(evId.toLowerCase())) {
      violations.push(`Unsupported evidence ID "${evId}" cited by model`);
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}

/**
 * §5.9 / §9.4 deterministic finding template builder.
 */
export function buildDeterministicFindingText(params: {
  metricLabel: string;
  groupALabel: string;
  groupAMedian: string;
  groupAN: number;
  groupBLabel: string;
  groupBMedian: string;
  groupBN: number;
  contradictoryEvidence?: boolean;
}): string {
  const base = `In the eligible matured-post cohort, median observed ${params.metricLabel} was ${params.groupAMedian} for ${params.groupALabel} and ${params.groupBMedian} for ${params.groupBLabel}; ${params.groupAN} and ${params.groupBN} posts were included.`;
  if (params.contradictoryEvidence) {
    return `${base} Contradictory evidence exists in linked analysis records and qualifies this summary.`;
  }
  return base;
}
