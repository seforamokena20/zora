import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDeterministicFindingText,
  computeEngagementRate,
  computeGroupedDescriptiveAnalytics,
  computeWilsonScoreInterval,
  computeWilcoxonCriticalOrderIndex,
  evaluateApprovalAuthority,
  evaluatePostMaturity,
  planExperimentSampleSize,
  parseCsvMetricNumber,
  parseCsvText,
  resolveCsvColumnMapping,
  runExploratoryLocationShift,
  validateRecommendationModelOutput,
} from '../src/index.ts';

test('maturity-policy-v2 enforces day 29 vs day 30 boundary and unknown gates', () => {
  const day29 = evaluatePostMaturity({
    publishedAt: '2026-11-13',
    observedAt: '2026-12-12',
    hasRequiredDenominator: true,
    isWindowKnown: true,
  });
  assert.equal(day29.eligibility, 'TOO_NEW');
  assert.equal(day29.ageCompleteDays, 29);

  const day30 = evaluatePostMaturity({
    publishedAt: '2026-11-12',
    observedAt: '2026-12-12',
    hasRequiredDenominator: true,
    isWindowKnown: true,
  });
  assert.equal(day30.eligibility, 'MATURE');
  assert.equal(day30.ageCompleteDays, 30);

  const missingDate = evaluatePostMaturity({
    publishedAt: null,
    observedAt: '2026-12-12',
    hasRequiredDenominator: true,
    isWindowKnown: true,
  });
  assert.equal(missingDate.eligibility, 'AGE_UNKNOWN');

  const missingDenom = evaluatePostMaturity({
    publishedAt: '2026-11-01',
    observedAt: '2026-12-12',
    hasRequiredDenominator: false,
    isWindowKnown: true,
  });
  assert.equal(missingDenom.eligibility, 'WINDOW_UNKNOWN');
});

test('exploratory-location-shift-v1 enforces n=19 vs n=20, unconfirmed tags, and NOT_COMPUTED budget cap', () => {
  const arr19 = Array.from({ length: 19 }, (_, i) => 2 + i * 0.1);
  const arr20 = Array.from({ length: 20 }, (_, i) => 4 + i * 0.1);

  const n19 = runExploratoryLocationShift({
    groupAValues: arr19,
    groupBValues: arr20,
    samePlatformAndWindow: true,
    hasRequiredDenominator: true,
    hasValidObservationDates: true,
  });
  assert.equal(n19.eligible, false);
  assert.equal(n19.confidenceLabel, 'INSUFFICIENT');
  assert.equal(n19.computationStatus, 'COMPLETED');
  assert.equal(n19.hodgesLehmannShift, null);

  const unconfirmed = runExploratoryLocationShift({
    groupAValues: arr20,
    groupBValues: arr20,
    groupAUnconfirmedCount: 1,
    samePlatformAndWindow: true,
    hasRequiredDenominator: true,
    hasValidObservationDates: true,
  });
  assert.equal(unconfirmed.confidenceLabel, 'INSUFFICIENT');

  // n=20 vs n=20 exact null + classical HL rank-sum interval
  const n20 = runExploratoryLocationShift({
    groupAValues: Array.from({ length: 20 }, (_, i) => 1.5 + i * 0.08),
    groupBValues: arr20,
    samePlatformAndWindow: true,
    hasRequiredDenominator: true,
    hasValidObservationDates: true,
    exactNullMaxSumN: 45,
  });
  assert.equal(n20.eligible, true);
  assert.equal(n20.computationStatus, 'COMPLETED');
  assert.equal(n20.confidenceLabel, 'LOW');
  assert.equal(n20.testMode, 'EXACT_RANK_SUM');
  assert.ok(n20.hodgesLehmannShift !== null && n20.hodgesLehmannShift > 2);
  assert.ok(n20.ci95Low !== null && n20.ci95High !== null && n20.hodgesLehmannShift !== null);
  assert.ok(n20.ci95Low <= n20.hodgesLehmannShift && n20.hodgesLehmannShift <= n20.ci95High);

  // Compute budget exhaustion must return NOT_COMPUTED, never INSUFFICIENT
  const budgetExceeded = runExploratoryLocationShift({
    groupAValues: arr20,
    groupBValues: arr20,
    samePlatformAndWindow: true,
    hasRequiredDenominator: true,
    hasValidObservationDates: true,
    maxPairwiseGrid: 100,
  });
  assert.equal(budgetExceeded.eligible, true);
  assert.equal(budgetExceeded.computationStatus, 'NOT_COMPUTED');
  assert.equal(budgetExceeded.notComputedReason, 'ANALYSIS_BUDGET_EXCEEDED');
  assert.notEqual(budgetExceeded.confidenceLabel, 'INSUFFICIENT');
});

test('exploratory-location-shift-v1 handles ties with seeded Monte Carlo permutation and Wilcoxon critical bounds', () => {
  const tiedA = Array.from({ length: 20 }, (_, i) => (i < 10 ? 2.0 : 2.5));
  const tiedB = Array.from({ length: 20 }, (_, i) => (i < 10 ? 3.5 : 4.0));
  const res = runExploratoryLocationShift({
    groupAValues: tiedA,
    groupBValues: tiedB,
    samePlatformAndWindow: true,
    hasRequiredDenominator: true,
    hasValidObservationDates: true,
    monteCarloPermutations: 1000,
    seed: 42,
  });
  assert.equal(res.testMode, 'MONTE_CARLO_PERMUTATION');
  assert.ok(res.tieCount > 0);
  assert.equal(res.permutationsUsed, 1000);
  assert.ok(res.pValueExploratory !== null && res.pValueExploratory < 0.05);

  const crit = computeWilcoxonCriticalOrderIndex(20, 20, 0.05);
  assert.ok(crit !== null);
  assert.equal(crit!.lowerIdx, 127); // classical WMW critical U(20,20, alpha=0.05 two-sided) = 127
});

test('Wilson score interval computes bounded 95% proportion interval', () => {
  const w = computeWilsonScoreInterval(30, 100);
  assert.equal(w.proportion, 0.3);
  assert.ok(w.ci95Low > 0.21 && w.ci95Low < 0.23);
  assert.ok(w.ci95High > 0.39 && w.ci95High < 0.41);
});

test('RBAC & §4.5 solo vs multi-member approval policy', () => {
  // Solo OWNER self-approval allowed
  assert.equal(
    evaluateApprovalAuthority({
      role: 'OWNER',
      subjectType: 'STRATEGY_VERSION',
      isLowRisk: true,
      activeMemberCount: 1,
      requesterUserId: 'u1',
      actorUserId: 'u1',
    }).allowed,
    true
  );

  // Multi-member OWNER self-approval blocked
  assert.equal(
    evaluateApprovalAuthority({
      role: 'OWNER',
      subjectType: 'STRATEGY_VERSION',
      isLowRisk: true,
      activeMemberCount: 3,
      requesterUserId: 'u1',
      actorUserId: 'u1',
    }).allowed,
    false
  );

  // EDITOR can approve non-authored low-risk recommendation in multi-member workspace
  assert.equal(
    evaluateApprovalAuthority({
      role: 'EDITOR',
      subjectType: 'RECOMMENDATION',
      isLowRisk: true,
      activeMemberCount: 3,
      requesterUserId: 'u1',
      actorUserId: 'u2',
    }).allowed,
    true
  );

  // EDITOR cannot approve experiments
  assert.equal(
    evaluateApprovalAuthority({
      role: 'EDITOR',
      subjectType: 'EXPERIMENT',
      isLowRisk: true,
      activeMemberCount: 3,
      requesterUserId: 'u1',
      actorUserId: 'u2',
    }).allowed,
    false
  );
});

test('§9.4 (9a) Evidence Truth Rule validates AI prose and builds deterministic template', () => {
  const finding = buildDeterministicFindingText({
    metricLabel: 'reach',
    groupALabel: 'Carousels',
    groupAMedian: '4.62%',
    groupAN: 24,
    groupBLabel: 'Static',
    groupBMedian: '1.94%',
    groupBN: 22,
  });
  assert.ok(finding.includes('4.62%'));
  assert.ok(finding.includes('24 and 22 posts were included'));

  const bad = validateRecommendationModelOutput({
    hypothesis: 'Carousels showed 15% higher reach than static.',
    rationale: 'Because format increased saves.',
    suggestedAction: 'Test 1 slot.',
    citedEvidenceIds: ['ev_1'],
    allowedNumericTokens: ['1'],
    allowedEvidenceIds: ['ev_1'],
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.violations.length >= 2);

  const good = validateRecommendationModelOutput({
    hypothesis: 'Scheduling 1 weekly carousel slot may align with reference saving behavior.',
    rationale: 'Audience bookmarks ingredient tables.',
    suggestedAction: 'Assign 1 planned slot for evaluation.',
    citedEvidenceIds: ['ev_1'],
    allowedNumericTokens: ['1'],
    allowedEvidenceIds: ['ev_1'],
  });
  assert.equal(good.valid, true);

  const supportedUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const unsupportedUuid = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  assert.equal(validateRecommendationModelOutput({
    hypothesis: `Review evidence ${supportedUuid}.`, rationale: 'Explore one cautious option.',
    suggestedAction: 'Collect another comparable sample.', citedEvidenceIds: [],
    allowedNumericTokens: [], allowedEvidenceIds: [supportedUuid],
  }).valid, true);
  assert.equal(validateRecommendationModelOutput({
    hypothesis: `Review evidence ${unsupportedUuid}.`, rationale: 'Explore one cautious option.',
    suggestedAction: 'Collect another comparable sample.', citedEvidenceIds: [],
    allowedNumericTokens: [], allowedEvidenceIds: [supportedUuid],
  }).valid, false);
});

test('§7 deterministic experiment planner covers ESTIMABLE, DESIGN_NOT_ESTIMABLE, and INCONCLUSIVE', () => {
  assert.equal(
    planExperimentSampleSize({
      baselineRateFraction: null,
      mdeRelativePct: 20,
      weeklySlots: 4,
    }).designStatus,
    'DESIGN_NOT_ESTIMABLE'
  );

  const estimable = planExperimentSampleSize({
    baselineRateFraction: 0.4,
    mdeRelativePct: 50,
    weeklySlots: 10,
  });
  assert.equal(estimable.designStatus, 'ESTIMABLE');

  const tooLong = planExperimentSampleSize({
    baselineRateFraction: 0.02,
    mdeRelativePct: 10,
    weeklySlots: 2,
  });
  assert.equal(tooLong.designStatus, 'INCONCLUSIVE');
  assert.equal(estimable.methodVersion, 'two-proportion-z-v2');
  assert.ok(estimable.requiredNPerArm! > 20);

  const higherPower = planExperimentSampleSize({
    baselineRateFraction: 0.4,
    mdeRelativePct: 50,
    weeklySlots: 10,
    power: 0.9,
  });
  assert.ok(higherPower.requiredNPerArm! > estimable.requiredNPerArm!);
  assert.equal(planExperimentSampleSize({
    baselineRateFraction: 0.8,
    mdeRelativePct: 50,
    weeklySlots: 10,
  }).designStatus, 'DESIGN_NOT_ESTIMABLE');
});

test('CSV parser preserves formula cells as text and handles quoted commas, quotes, and newlines', () => {
  const parsed = parseCsvText('id,caption,reach\r\n1,"line one, ""quote""\nline two",=1+2\r\n');
  assert.deepEqual(parsed.headers, ['id', 'caption', 'reach']);
  assert.deepEqual(parsed.rows, [['1', 'line one, "quote"\nline two', '=1+2']]);
  assert.deepEqual(parseCsvMetricNumber(parsed.rows[0][2]), { value: null, issue: 'FORMULA_TEXT' });
  assert.deepEqual(parseCsvMetricNumber('0'), { value: 0, issue: null });
  assert.deepEqual(parseCsvMetricNumber('not-a-number'), { value: null, issue: 'INVALID_NUMBER' });
});

test('CSV parser enforces size, row, quote, header, and mapping boundaries', () => {
  assert.throws(() => parseCsvText('a\n1234', { maxBytes: 4 }), RangeError);
  assert.throws(() => parseCsvText('a\n1\n2', { maxRows: 1 }), RangeError);
  assert.throws(() => parseCsvText('a,b\n"broken,1'), SyntaxError);
  assert.throws(() => parseCsvText('a,A\n1,2'), /headers must be unique/);
  assert.deepEqual(resolveCsvColumnMapping(['Platform', 'Published At'], {
    platform: 'platform', publishedAt: 'PUBLISHED AT',
  }), { platform: 0, publishedAt: 1 });
  assert.throws(() => resolveCsvColumnMapping(['a', 'b'], { first: 'a', second: 'A' }), /more than one/);
});

test('metric-def-v2 keeps denominators explicit and descriptive totals separate by observed_at', () => {
  const rate = computeEngagementRate({
    likes: 10, comments: 2, shares: 3, saves: 5, reach: 100, impressions: 200,
  }, 'REACH');
  assert.equal(rate.value, 0.2);
  assert.equal(rate.denominatorKind, 'REACH');
  assert.equal(computeEngagementRate({
    likes: 10, comments: null, shares: 3, saves: 5, reach: 100, impressions: 200,
  }, 'REACH').value, null);

  const common = {
    postId: 'post-1', platform: 'INSTAGRAM', format: 'REEL', pillarKey: 'EDUCATION',
    pillarConfirmed: true, publishedAt: '2026-10-01', windowKey: 'lifetime', metricKind: 'CUMULATIVE' as const,
    impressions: 200, saves: 5, interactions: 20,
  };
  const groups = computeGroupedDescriptiveAnalytics([
    { ...common, observedAt: '2026-12-01', reach: 100 },
    { ...common, observedAt: '2026-12-02', reach: 120 },
  ]);
  assert.equal(groups.length, 2, 'cumulative observations from different dates stay in separate groups');
  assert.deepEqual(groups.map((group) => group.reach.total).sort(), [100, 120]);
  assert.equal(groups[0].matureCount, 1);
});
