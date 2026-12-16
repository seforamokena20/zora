import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import {
  exploratoryAnalysisRequestSchema,
  recommendationGenerateRequestSchema,
} from '@zora/contracts';
import {
  buildDeterministicFindingText,
  computeDescriptiveSummary,
  evaluatePostMaturity,
  validateRecommendationModelOutput,
  type ExploratoryComparisonInput,
  type ExploratoryComparisonResult,
} from '@zora/domain';
import type { DatabaseTransaction } from '@zora/db';
import { AuthorizationService } from '../auth/authorization.service.js';
import { requireAction } from '../auth/policy.js';
import { ClerkAuthGuard, type ClerkRequest } from '../auth/clerk-auth.guard.js';
import { canonicalPayloadHash, recommendationApprovalPayload } from '../approvals/canonical-payload.js';
import { isAllowedProviderModel, ProviderAdapterError, ProviderAdapterService, type LlmProvider } from '../security/provider-adapter.service.js';
import { ProviderCredentialCryptoService } from '../security/provider-credential-crypto.service.js';

type AnalysisMetric = 'REACH' | 'IMPRESSIONS' | 'SAVES' | 'INTERACTIONS' | 'ENGAGEMENT_RATE';

function runAnalysisWorker(input: ExploratoryComparisonInput): Promise<ExploratoryComparisonResult> {
  return new Promise((resolve, reject) => {
    const runningCompiled = import.meta.url.endsWith('.js');
    const workerUrl = new URL(runningCompiled ? './location-shift.worker.js' : './location-shift.worker.ts', import.meta.url);
    const worker = new Worker(workerUrl, {
      workerData: input,
      ...(runningCompiled ? {} : { execArgv: ['--import', 'tsx'] }),
    });
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      void worker.terminate();
      reject(new Error('ANALYSIS_BUDGET_EXCEEDED'));
    }, 20_000);
    worker.once('message', (result: ExploratoryComparisonResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(result);
    });
    worker.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(error);
    });
    worker.once('exit', (code) => {
      if (!settled && code !== 0) {
        settled = true;
        clearTimeout(timeout);
        reject(new Error(`Analysis worker exited with code ${code}.`));
      }
    });
  });
}

function budgetExceededResult(): ExploratoryComparisonResult {
  return {
    methodVersion: 'exploratory-location-shift-v1',
    eligible: true,
    computationStatus: 'NOT_COMPUTED',
    notComputedReason: 'ANALYSIS_BUDGET_EXCEEDED',
    confidenceLabel: 'LOW',
    ineligibilityReasons: [],
    descriptiveA: computeDescriptiveSummary([]),
    descriptiveB: computeDescriptiveSummary([]),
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

function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function medianDate(values: Date[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.map((value) => value.getTime()).sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

function objectJson(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

type RecommendationProse = { hypothesis: string; rationale: string; suggestedAction: string };

function parseRecommendationProse(text: string): RecommendationProse | null {
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const object = value as Record<string, unknown>;
    const fields = ['hypothesis', 'rationale', 'suggestedAction'] as const;
    if (fields.some((field) => typeof object[field] !== 'string' || !(object[field] as string).trim() || (object[field] as string).length > 2000)) return null;
    return { hypothesis: object.hypothesis as string, rationale: object.rationale as string, suggestedAction: object.suggestedAction as string };
  } catch { return null; }
}

@Controller('api/v1/workspaces/:workspaceId/brands/:brandId')
@UseGuards(ClerkAuthGuard)
export class AnalysisResultsController {
  constructor(
    private readonly authorization: AuthorizationService,
    private readonly providers: ProviderAdapterService,
    private readonly credentialCrypto: ProviderCredentialCryptoService,
  ) {}

  @Post('analysis-results')
  async compute(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Body() body: unknown,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = exploratoryAnalysisRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid exploratory analysis request.');
    const input = parsed.data;
    const analysisId = randomUUID();
    await this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx, role }) => {
      if (role === 'VIEWER') throw new ForbiddenException('VIEWER_CANNOT_INVOKE_ANALYSIS');
      await tx.analysisResult.create({
        data: {
          id: analysisId, workspaceId, brandId, analysisKind: 'EXPLORATORY_LOCATION_SHIFT',
          methodVersion: 'exploratory-location-shift-v1', computationStatus: 'RUNNING',
          confidenceLabel: 'LOW', resultJson: { input } as never, diagnosticsJson: {} as never,
          inputHash: sha256(JSON.stringify({ workspaceId, brandId, input })),
        },
      });
    });

    let comparison = budgetExceededResult();
    let diagnostics: Record<string, unknown> = {};
    let evidence: Array<{ key: string; payload: Record<string, unknown> }> = [];
    let computationError: unknown = null;
    try {
      const snapshots = await this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx }) => tx.metricSnapshot.findMany({
        where: {
          workspaceId,
          brandId,
          metricKind: input.metricKind,
          observedAt: new Date(input.observedAt),
          windowDays: input.windowDays,
          snapshotKind: input.snapshotKind,
          import: { status: 'CONFIRMED' },
          post: { platform: input.platform },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 100_001,
        select: {
          postId: true,
          metricValue: true,
          denominator: true,
          rawMetric: true,
          post: {
            select: {
              publishedAt: true,
              tags: { select: { status: true, pillar: { select: { normalizedName: true } } } },
            },
          },
        },
      }));
      if (snapshots.length > 100_000) {
        diagnostics = {
          warnings: ['ANALYSIS_BUDGET_EXCEEDED: reduce the selected cohort and retry.'],
          excludedByBudget: snapshots.length,
        };
        evidence = [{ key: 'ANALYSIS_BUDGET', payload: { reason: 'ANALYSIS_BUDGET_EXCEEDED', cap: 100000 } }];
      } else {

        const deduplicated = new Map<string, (typeof snapshots)[number]>();
        for (const snapshot of snapshots) if (!deduplicated.has(snapshot.postId)) deduplicated.set(snapshot.postId, snapshot);
        const groupA: Array<{ value: number | null; publishedAt: Date | null }> = [];
        const groupB: Array<{ value: number | null; publishedAt: Date | null }> = [];
        let unconfirmedA = 0;
        let unconfirmedB = 0;
        let hasDenominatorA = false;
        let hasDenominatorB = false;
        let denominatorMismatchRows = 0;
        let overlappingGroupPosts = 0;
        const eligibilityCounts = {
          groupA: { MATURE: 0, TOO_NEW: 0, AGE_UNKNOWN: 0, WINDOW_UNKNOWN: 0 },
          groupB: { MATURE: 0, TOO_NEW: 0, AGE_UNKNOWN: 0, WINDOW_UNKNOWN: 0 },
        };
        for (const snapshot of deduplicated.values()) {
          const raw = objectJson(snapshot.rawMetric);
          const rawDenominator = raw[input.denominatorKind.toLocaleLowerCase('en-US')];
          const denominatorMatches = raw.denominatorKind === input.denominatorKind;
          const denominatorPresent = denominatorMatches && typeof rawDenominator === 'number' &&
            Number.isFinite(rawDenominator) && rawDenominator > 0 &&
            (input.metricKind !== 'ENGAGEMENT_RATE' || snapshot.denominator !== null && Number(snapshot.denominator) === rawDenominator);
          const matchesA = snapshot.post.tags.some((tag) => tag.pillar.normalizedName === input.groupAPillar && tag.status === 'CONFIRMED');
          const matchesB = snapshot.post.tags.some((tag) => tag.pillar.normalizedName === input.groupBPillar && tag.status === 'CONFIRMED');
          const suggestedA = snapshot.post.tags.some((tag) => tag.pillar.normalizedName === input.groupAPillar && tag.status !== 'CONFIRMED');
          const suggestedB = snapshot.post.tags.some((tag) => tag.pillar.normalizedName === input.groupBPillar && tag.status !== 'CONFIRMED');
          const eligibility = evaluatePostMaturity({
            publishedAt: snapshot.post.publishedAt?.toISOString() ?? null,
            observedAt: input.observedAt,
            hasRequiredDenominator: denominatorPresent,
            isWindowKnown: input.windowDays > 0,
          });
          const value = snapshot.metricValue === null ? null : Number(snapshot.metricValue);
          if ((matchesA || matchesB) && !denominatorMatches) denominatorMismatchRows += 1;
          if (matchesA && matchesB) overlappingGroupPosts += 1;
          if (matchesA) {
            eligibilityCounts.groupA[eligibility.eligibility] += 1;
            if (eligibility.eligibility === 'MATURE') {
              hasDenominatorA ||= denominatorPresent;
              groupA.push({ value, publishedAt: snapshot.post.publishedAt });
            }
          } else if (suggestedA) unconfirmedA += 1;
          if (matchesB) {
            eligibilityCounts.groupB[eligibility.eligibility] += 1;
            if (eligibility.eligibility === 'MATURE') {
              hasDenominatorB ||= denominatorPresent;
              groupB.push({ value, publishedAt: snapshot.post.publishedAt });
            }
          } else if (suggestedB) unconfirmedB += 1;
        }

        const comparisonInput: ExploratoryComparisonInput = {
          groupAValues: groupA.map((item) => item.value),
          groupBValues: groupB.map((item) => item.value),
          groupAUnconfirmedCount: unconfirmedA,
          groupBUnconfirmedCount: unconfirmedB,
          samePlatformAndWindow: overlappingGroupPosts === 0,
          hasRequiredDenominator: hasDenominatorA && hasDenominatorB,
          hasValidObservationDates: Number.isFinite(Date.parse(input.observedAt)),
          seed: input.seed,
        };
        try {
          comparison = await runAnalysisWorker(comparisonInput);
        } catch (error) {
          if (error instanceof Error && error.message === 'ANALYSIS_BUDGET_EXCEEDED') comparison = budgetExceededResult();
          else throw error;
        }
        const aDate = medianDate(groupA.flatMap((item) => item.publishedAt ? [item.publishedAt] : []));
        const bDate = medianDate(groupB.flatMap((item) => item.publishedAt ? [item.publishedAt] : []));
        const warnings: string[] = ['FOLLOWER_CONFOUNDER_UNMEASURED'];
        if (aDate !== null && bDate !== null && Math.abs(aDate - bDate) > 14 * 86_400_000) warnings.push('TEMPORAL_IMBALANCE_OVER_14_DAYS');
        if (overlappingGroupPosts) warnings.push('OVERLAPPING_GROUP_MEMBERSHIP');
        if (denominatorMismatchRows) warnings.push('DENOMINATOR_MISMATCH_ROWS_EXCLUDED');
        diagnostics = { eligibilityCounts, unconfirmedA, unconfirmedB, overlappingGroupPosts, denominatorMismatchRows, warnings, observedAt: input.observedAt, platform: input.platform, snapshotKind: input.snapshotKind, metricKind: input.metricKind, denominatorKind: input.denominatorKind, windowDays: input.windowDays };
        evidence = [
          { key: 'GROUP_A_DESCRIPTIVE', payload: { pillar: input.groupAPillar, summary: comparison.descriptiveA } },
          { key: 'GROUP_B_DESCRIPTIVE', payload: { pillar: input.groupBPillar, summary: comparison.descriptiveB } },
          { key: 'LOCATION_SHIFT', payload: { shift: comparison.hodgesLehmannShift, ci95Low: comparison.ci95Low, ci95High: comparison.ci95High, label: comparison.confidenceLabel } },
        ];
      }
    } catch (error) {
      computationError = error;
      diagnostics = { errorCode: 'ANALYSIS_EXECUTION_FAILED', warnings: ['Analysis could not be completed; retry with a smaller cohort.'] };
      evidence = [{ key: 'ANALYSIS_FAILURE', payload: { errorCode: 'ANALYSIS_EXECUTION_FAILED' } }];
    }
    const finalized = await this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx }) =>
      this.persistAnalysis(tx, analysisId, workspaceId, brandId, input, comparison, diagnostics, evidence));
    if (computationError) throw computationError;
    return finalized;
  }

  private async persistAnalysis(
    tx: DatabaseTransaction,
    analysisId: string,
    workspaceId: string,
    brandId: string,
    input: { observedAt: string; platform: string; metricKind: AnalysisMetric; windowDays: number; groupAPillar: string; groupBPillar: string; seed: number },
    result: ExploratoryComparisonResult,
    diagnostics: Record<string, unknown>,
    evidence: Array<{ key: string; payload: Record<string, unknown> }>,
  ) {
    const evidenceIds = evidence.map(() => randomUUID());
    const computationStatus = result.computationStatus === 'NOT_COMPUTED'
      ? 'NOT_COMPUTED'
      : result.confidenceLabel === 'INSUFFICIENT' ? 'INSUFFICIENT' : 'COMPLETED';
    const finalized = await tx.analysisResult.updateMany({
      where: { id: analysisId, workspaceId, brandId, computationStatus: 'RUNNING' },
      data: {
        computationStatus,
        confidenceLabel: result.confidenceLabel,
        resultJson: { ...result, input } as never,
        diagnosticsJson: diagnostics as never,
      },
    });
    if (finalized.count !== 1) throw new ConflictException('ANALYSIS_FINALIZE_CONFLICT');
    if (evidence.length) {
      await tx.evidenceItem.createMany({
        data: evidence.map((item, index) => ({
          id: evidenceIds[index], workspaceId, brandId, analysisResultId: analysisId,
          evidenceKey: item.key, payload: item.payload as never,
        })),
      });
    }
    return { id: analysisId, analysisKind: 'EXPLORATORY_LOCATION_SHIFT', ...result, diagnostics, evidenceIds };
  }

  @Get('analysis-results')
  async list(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx }) => tx.analysisResult.findMany({
      where: { workspaceId, brandId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { id: true, analysisKind: true, methodVersion: true, computationStatus: true, confidenceLabel: true, resultJson: true, diagnosticsJson: true, createdAt: true },
    }));
  }

  @Get('analysis-results/:analysisResultId')
  async get(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('analysisResultId') analysisResultId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx }) => {
      const result = await tx.analysisResult.findFirst({
        where: { id: analysisResultId, workspaceId, brandId },
        include: { evidence: true },
      });
      if (!result) throw new NotFoundException();
      return result;
    });
  }

  @Post('recommendations/generate')
  async generateRecommendation(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Body() body: unknown,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = recommendationGenerateRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid recommendation request.');
    const { analysisResultId, mode } = parsed.data;
    if (mode === 'BYOK' && !isAllowedProviderModel(parsed.data.provider as LlmProvider, parsed.data.model!)) {
      throw new BadRequestException('MODEL_NOT_ALLOWLISTED');
    }
    const runId = mode === 'BYOK' ? randomUUID() : null;
    const prepared = await this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx, user, role, workspace: contextWorkspace }) => {
      if (role === 'VIEWER') throw new ForbiddenException('VIEWER_CANNOT_MUTATE_RECOMMENDATIONS');
      const analysis = await tx.analysisResult.findFirst({
        where: { id: analysisResultId, workspaceId, brandId },
        include: { evidence: { select: { id: true, evidenceKey: true } } },
      });
      if (!analysis) throw new NotFoundException();
      if (analysis.computationStatus === 'RUNNING') throw new ConflictException('ANALYSIS_RUNNING');
      const stored = objectJson(analysis.resultJson);
      const comparison = objectJson(stored);
      const input = objectJson(stored.input);
      const descriptiveA = objectJson(comparison.descriptiveA);
      const descriptiveB = objectJson(comparison.descriptiveB);
      const sufficient = analysis.computationStatus === 'COMPLETED' && comparison.eligible === true &&
        typeof descriptiveA.median === 'number' && typeof descriptiveB.median === 'number';
      const finding = analysis.computationStatus === 'NOT_COMPUTED'
        ? 'Analysis was not computed within the current compute budget. Reduce the selected cohort and retry.'
        : sufficient
        ? buildDeterministicFindingText({
            metricLabel: String(input.metricKind ?? 'selected metric').toLowerCase().replaceAll('_', ' '),
            groupALabel: String(input.groupAPillar ?? 'Group A'),
            groupAMedian: String(descriptiveA.median),
            groupAN: Number(descriptiveA.n),
            groupBLabel: String(input.groupBPillar ?? 'Group B'),
            groupBMedian: String(descriptiveB.median),
            groupBN: Number(descriptiveB.n),
          })
        : 'There is not enough comparable data to recommend a change.';
      const recommendationId = randomUUID();
      const recommendation = await tx.recommendation.create({
        data: {
          id: recommendationId, workspaceId, brandId, analysisResultId, createdBy: user.id,
          status: 'DRAFT', finding: { text: finding, computationStatus: analysis.computationStatus, confidenceLabel: analysis.confidenceLabel } as never,
        },
        select: { id: true, status: true, finding: true, createdAt: true },
      });
      if (analysis.evidence.length) {
        await tx.recommendationEvidence.createMany({
          data: analysis.evidence.map((item) => ({ workspaceId, brandId, recommendationId, evidenceItemId: item.id })),
        });
      }
      if (mode !== 'BYOK' || !runId) {
        return {
          recommendation: { ...recommendation, evidenceIds: analysis.evidence.map((item) => item.id) },
          deterministic: true as const,
        };
      }

      const workspace = await tx.workspace.findUnique({ where: { id: workspaceId } });
      if (!workspace || workspace.kind !== 'CUSTOMER' || !workspace.aiEnabled) throw new ConflictException('BYOK_DISABLED');
      requireAction(role, 'INVOKE_AI', workspace.aiEnabled);
      const provider = parsed.data.provider as LlmProvider;
      const model = parsed.data.model!;
      const credential = await tx.providerCredential.findFirst({
        where: { id: parsed.data.credentialId, workspaceId, provider, status: 'ACTIVE' },
      });
      if (!credential) throw new NotFoundException();
      const apiKey = this.credentialCrypto.decrypt({
        keyCiphertext: credential.keyCiphertext, nonce: credential.nonce, authTag: credential.authTag,
        wrappedDek: credential.wrappedDek, encryptionKeyVersion: credential.encryptionKeyVersion,
      }, { workspaceId, credentialId: credential.id, provider });

      const prompt = `Deterministic finding (authoritative, do not edit or restate as a new measurement): ${finding}\nAllowed evidence IDs: ${analysis.evidence.map((item) => item.id).join(', ') || 'none'}\nPropose cautious hypothesis, rationale, and suggested action based only on this finding. If evidence is insufficient, suggest what data to collect rather than asserting a performance change.`;
      const reservedInputTokens = Math.ceil((prompt.length + 512) / 3) * 2;
      const reservedOutputTokens = 512 * 2;
      if (workspace.dailyTokenLimit < 1 || workspace.monthlyTokenLimit < 1 || workspace.dailyRequestLimit < 1) {
        throw new ConflictException('AI_USAGE_LIMITS_NOT_CONFIGURED');
      }
      const now = new Date();
      const dayStart = new Date(now); dayStart.setUTCHours(0, 0, 0, 0);
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const totals = await tx.$queryRaw<Array<{ daily_tokens: bigint; monthly_tokens: bigint; daily_requests: bigint }>>`
        SELECT
          COALESCE(SUM(CASE WHEN created_at >= ${dayStart} THEN CASE WHEN status IN ('SETTLED','RELEASED')
            THEN COALESCE(actual_input_tokens,0) + COALESCE(actual_output_tokens,0)
            ELSE reserved_input_tokens + reserved_output_tokens END ELSE 0 END),0)::bigint AS daily_tokens,
          COALESCE(SUM(CASE WHEN created_at >= ${monthStart} THEN CASE WHEN status IN ('SETTLED','RELEASED')
            THEN COALESCE(actual_input_tokens,0) + COALESCE(actual_output_tokens,0)
            ELSE reserved_input_tokens + reserved_output_tokens END ELSE 0 END),0)::bigint AS monthly_tokens,
          COALESCE(SUM(CASE WHEN created_at >= ${dayStart} THEN COALESCE(actual_requests,reserved_requests) ELSE 0 END),0)::bigint AS daily_requests
        FROM usage_reservations WHERE workspace_id = ${workspaceId}::uuid
      `;
      const usage = totals[0];
      if (!usage || Number(usage.daily_tokens) + reservedInputTokens + reservedOutputTokens > workspace.dailyTokenLimit
        || Number(usage.monthly_tokens) + reservedInputTokens + reservedOutputTokens > workspace.monthlyTokenLimit
        || Number(usage.daily_requests) + 2 > workspace.dailyRequestLimit) {
        throw new ConflictException('AI_USAGE_LIMIT_EXCEEDED');
      }
      const promptHash = sha256(`recommendation-byok-v1\n${prompt}`);
      const run = await tx.aiRun.create({ data: {
        id: runId, workspaceId, brandId, workflow: 'RECOMMENDATION_GENERATION', status: 'RUNNING',
        input: { analysisResultId, finding }, modelProvider: provider, modelName: model,
        promptHash, contractVersion: 'recommendation-proposal-v1', initiatedBy: user.id,
      } });
      const reservation = await tx.usageReservation.create({ data: {
        workspaceId, actorId: user.id, aiRunId: run.id, provider, model,
        reservedInputTokens, reservedOutputTokens, reservedRequests: 2,
        leaseGeneration: 1n, workspaceWriteGeneration: contextWorkspace.writeGeneration,
      } });
      await tx.aiRunEvent.create({ data: {
        workspaceId, aiRunId: runId, sequence: 1, eventType: 'RUN_STARTED', payload: { mode: 'BYOK', provider, model },
      } });
      return {
        deterministic: false as const,
        recommendation: { ...recommendation, evidenceIds: analysis.evidence.map((item) => item.id) },
        finding, prompt, apiKey, provider, model, reservationId: reservation.id,
      };
    });

    if (prepared.deterministic) return prepared.recommendation;

    let attempted = 0;
    let requests = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let result: Awaited<ReturnType<ProviderAdapterService['generate']>> | undefined;
    let prose: RecommendationProse | null = null;
    try {
      attempted++;
      result = await this.providers.generate({ provider: prepared.provider, model: prepared.model, apiKey: prepared.apiKey, prompt: prepared.prompt });
      requests++;
      inputTokens += result.usage.inputTokens;
      outputTokens += result.usage.outputTokens;
      prose = parseRecommendationProse(result.text);
      const isValid = (candidate: RecommendationProse | null) => candidate !== null && validateRecommendationModelOutput({
        ...candidate,
        citedEvidenceIds: [],
        allowedNumericTokens: prepared.finding.match(/\b\d+(?:\.\d+)?%?\b/g) ?? [],
        allowedEvidenceIds: prepared.recommendation.evidenceIds,
      }).valid;
      if (!isValid(prose)) {
        attempted++;
        result = await this.providers.generate({
          provider: prepared.provider, model: prepared.model, apiKey: prepared.apiKey,
          prompt: JSON.stringify({ finding: prepared.finding, invalidProposal: result.text }), repair: true,
        });
        requests++;
        inputTokens += result.usage.inputTokens;
        outputTokens += result.usage.outputTokens;
        prose = parseRecommendationProse(result.text);
      }
      if (!isValid(prose)) throw new ConflictException('MODEL_PROPOSAL_REJECTED');
      const finalProse = prose as RecommendationProse;
      const updatedRecommendation = await this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx }) => {
        const updated = await tx.recommendation.update({
          where: { id: prepared.recommendation.id },
          data: { hypothesis: finalProse.hypothesis, rationale: finalProse.rationale, suggestedAction: finalProse.suggestedAction },
          select: { id: true, status: true, finding: true, hypothesis: true, rationale: true, suggestedAction: true, createdAt: true },
        });
        await tx.aiRun.update({ where: { id: runId! }, data: {
          status: 'PROPOSAL_READY', outputReference: finalProse, completedAt: new Date(),
        } });
        await tx.usageReservation.update({ where: { id: prepared.reservationId }, data: {
          status: 'SETTLED', actualInputTokens: inputTokens, actualOutputTokens: outputTokens,
          actualRequests: requests, settledAt: new Date(),
        } });
        await tx.aiRunEvent.create({ data: {
          workspaceId, aiRunId: runId!, sequence: 2, eventType: 'PROPOSAL_READY', payload: { label: 'AI PROPOSAL — REVIEW REQUIRED' },
        } });
        return updated;
      });
      return { ...updatedRecommendation, evidenceIds: prepared.recommendation.evidenceIds, aiRunId: runId, generationStatus: 'PROPOSAL_READY' };
    } catch (error) {
      const unknown = error instanceof ProviderAdapterError && error.outcomeUnknown;
      const code = unknown ? 'PROVIDER_OUTCOME_UNKNOWN' : 'PROVIDER_REQUEST_FAILED';
      await this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx }) => {
        await tx.aiRun.update({ where: { id: runId! }, data: {
          status: 'FAILED', errorCode: code,
          errorSummary: unknown ? 'The provider outcome could not be confirmed; this run will not be retried.' : 'Provider proposal generation failed.',
          completedAt: new Date(),
        } });
        await tx.usageReservation.update({ where: { id: prepared.reservationId }, data: {
          status: unknown ? 'OUTCOME_UNKNOWN' : 'RELEASED', actualInputTokens: inputTokens,
          actualOutputTokens: outputTokens, actualRequests: unknown ? Math.max(requests, attempted) : requests,
          settledAt: new Date(),
        } });
        await tx.aiRunEvent.create({ data: { workspaceId, aiRunId: runId!, sequence: 2, eventType: 'RUN_FAILED', payload: { code } } });
      });
      return {
        ...prepared.recommendation,
        aiRunId: runId,
        generationStatus: 'FAILED',
        generationError: code,
      };
    }
  }

  @Get('recommendations')
  async listRecommendations(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx }) => tx.recommendation.findMany({
      where: { workspaceId, brandId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { evidence: { select: { evidenceItem: { select: { id: true, evidenceKey: true, payload: true } } } } },
    }));
  }

  @Post('recommendations/:recommendationId/submit')
  async submitRecommendation(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('recommendationId') recommendationId: string,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx, user, role }) => {
      requireAction(role, 'WRITE_BRAND');
      const rec = await tx.recommendation.findFirst({
        where: { id: recommendationId, workspaceId, brandId, status: 'DRAFT' },
      });
      if (!rec) throw new NotFoundException();
      const payloadHash = canonicalPayloadHash(recommendationApprovalPayload(rec));
      const updated = await tx.recommendation.updateMany({
        where: { id: recommendationId, workspaceId, brandId, status: 'DRAFT' },
        data: { status: 'PENDING_APPROVAL' },
      });
      if (updated.count !== 1) throw new ConflictException('RECOMMENDATION_SUBMIT_CONFLICT');
      const approval = await tx.approval.create({
        data: {
          workspaceId, brandId, subjectType: 'RECOMMENDATION', subjectId: rec.id,
          subjectVersion: '1', payloadHash, status: 'PENDING', requestedBy: user.id,
        },
        select: { id: true, status: true, payloadHash: true, createdAt: true },
      });
      await tx.auditEvent.create({
        data: {
          workspaceId, brandId, actorType: 'USER', actorId: user.id, action: 'RECOMMENDATION_SUBMITTED',
          resourceType: 'RECOMMENDATION', resourceId: rec.id, metadata: { payloadHash },
        },
      });
      return { id: rec.id, status: 'PENDING_APPROVAL' as const, approval };
    });
  }
}
