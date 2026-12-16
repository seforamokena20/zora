import {
  BadRequestException, ConflictException, Controller, Get,
  NotFoundException, Param, Post, Body, Query, Req, UseGuards,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { strategyDraftRequestSchema, strategyGenerateRequestSchema } from '@zora/contracts';
import { validateRecommendationModelOutput } from '@zora/domain';
import { AuthorizationService } from '../auth/authorization.service.js';
import { requireAction } from '../auth/policy.js';
import { ClerkAuthGuard, type ClerkRequest } from '../auth/clerk-auth.guard.js';
import { canonicalPayloadHash } from '../approvals/canonical-payload.js';
import { isAllowedProviderModel, ProviderAdapterError, ProviderAdapterService, type LlmProvider } from '../security/provider-adapter.service.js';
import { ProviderCredentialCryptoService } from '../security/provider-credential-crypto.service.js';

function digest(value: unknown): string { return canonicalPayloadHash(value); }
function subject(request: ClerkRequest): string {
  if (!request.clerk) throw new NotFoundException();
  return request.clerk.userId;
}

@Controller('api/v1/workspaces/:workspaceId/brands/:brandId')
@UseGuards(ClerkAuthGuard)
export class StrategiesController {
  constructor(
    private readonly authorization: AuthorizationService,
    private readonly providers: ProviderAdapterService,
    private readonly credentialCrypto: ProviderCredentialCryptoService,
  ) {}

  @Get('strategies')
  list(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Param('brandId') brandId: string) {
    return this.authorization.withBrand(subject(request), workspaceId, brandId, async ({ tx }) =>
      tx.strategy.findMany({
        where: { workspaceId, brandId }, orderBy: { updatedAt: 'desc' },
        select: { id: true, name: true, status: true, currentVersionId: true, createdAt: true, updatedAt: true,
          versions: { orderBy: { version: 'desc' }, select: { id: true, version: true, status: true, strategyJson: true, canonicalPayloadHash: true, createdAt: true } } },
      }),
    );
  }

  @Post('strategies/generate')
  async generate(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Param('brandId') brandId: string, @Body() body: unknown) {
    const parsed = strategyGenerateRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid strategy generation request.');
    if (parsed.data.mode === 'BYOK') {
      return this.generateByok(request, workspaceId, brandId, parsed.data.objective, parsed.data.provider as LlmProvider, parsed.data.model!, parsed.data.credentialId!);
    }
    const runId = randomUUID();
    const promptHash = createHash('sha256').update(`strategy-mock-v1\n${parsed.data.objective}`).digest('hex');
    await this.authorization.withBrandWrite(subject(request), workspaceId, brandId, async ({ tx, user, role }) => {
      requireAction(role, 'WRITE_BRAND');
      const workspace = await tx.workspace.findUnique({ where: { id: workspaceId }, select: { aiEnabled: true } });
      if (!workspace) throw new NotFoundException();
      await tx.aiRun.create({ data: {
        id: runId, workspaceId, brandId, workflow: 'STRATEGY_GENERATION', status: 'RUNNING',
        input: { objective: parsed.data.objective, mode: 'MOCK' }, modelProvider: 'MOCK',
        modelName: 'zora-strategy-mock-v1', promptHash, contractVersion: 'strategy-proposal-v1', initiatedBy: user.id,
      } });
      await tx.aiRunEvent.create({ data: {
        workspaceId, aiRunId: runId, sequence: 1, eventType: 'RUN_STARTED', payload: { mode: 'MOCK', label: 'MOCK OUTPUT' },
      } });
    });

    const proposal = {
      label: 'MOCK OUTPUT',
      hypothesis: 'A strategy aligned with the stated objective may be worth exploring.',
      rationale: 'This is a deterministic placeholder proposal. It contains no measured findings and requires human review.',
      suggestedAction: 'Review the proposal, replace any unsuitable wording, and save it as a draft.',
      objective: parsed.data.objective,
    };
    await this.authorization.withBrandWrite(subject(request), workspaceId, brandId, async ({ tx }) => {
      await tx.aiRun.update({ where: { id: runId }, data: { status: 'PROPOSAL_READY', outputReference: proposal, completedAt: new Date() } });
      await tx.aiRunEvent.create({ data: {
        workspaceId, aiRunId: runId, sequence: 2, eventType: 'PROPOSAL_READY', payload: { label: 'MOCK OUTPUT' },
      } });
    });
    return { runId, status: 'PROPOSAL_READY', proposal };
  }

  private async generateByok(
    request: ClerkRequest, workspaceId: string, brandId: string, objective: string,
    provider: LlmProvider, model: string, credentialId: string,
  ) {
    const actor = subject(request);
    if (!isAllowedProviderModel(provider, model)) throw new BadRequestException('MODEL_NOT_ALLOWLISTED');
    const runId = randomUUID();
    const promptHash = createHash('sha256').update(`strategy-byok-v1\n${objective}`).digest('hex');
    const reservation = await this.authorization.withBrandWrite(actor, workspaceId, brandId, async ({ tx, user, role, workspace: ctxWorkspace }) => {
      const workspace = await tx.workspace.findUnique({ where: { id: workspaceId } });
      if (!workspace || workspace.kind !== 'CUSTOMER' || !workspace.aiEnabled) throw new ConflictException('BYOK_DISABLED');
      requireAction(role, 'INVOKE_AI', workspace.aiEnabled);
      const credential = await tx.providerCredential.findFirst({ where: { id: credentialId, workspaceId, provider, status: 'ACTIVE' } });
      if (!credential) throw new NotFoundException();
      const apiKey = this.credentialCrypto.decrypt({
        keyCiphertext: credential.keyCiphertext, nonce: credential.nonce, authTag: credential.authTag,
        wrappedDek: credential.wrappedDek, encryptionKeyVersion: credential.encryptionKeyVersion,
      }, { workspaceId, credentialId: credential.id, provider });

      // Reserve for the initial call and one bounded repair. No budget configuration means no paid request.
      const reservedInputTokens = Math.ceil((objective.length + 512) / 3) * 2;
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
          COALESCE(SUM(CASE WHEN created_at >= ${dayStart} THEN COALESCE(actual_requests, reserved_requests) ELSE 0 END),0)::bigint AS daily_requests
        FROM usage_reservations WHERE workspace_id = ${workspaceId}::uuid
      `;
      const usage = totals[0];
      if (!usage || Number(usage.daily_tokens) + reservedInputTokens + reservedOutputTokens > workspace.dailyTokenLimit
        || Number(usage.monthly_tokens) + reservedInputTokens + reservedOutputTokens > workspace.monthlyTokenLimit
        || Number(usage.daily_requests) + 2 > workspace.dailyRequestLimit) {
        throw new ConflictException('AI_USAGE_LIMIT_EXCEEDED');
      }
      const run = await tx.aiRun.create({ data: {
        id: runId, workspaceId, brandId, workflow: 'STRATEGY_GENERATION', status: 'RUNNING',
        input: { objective, mode: 'BYOK', provider, model }, modelProvider: provider, modelName: model,
        promptHash, contractVersion: 'strategy-proposal-v1', initiatedBy: user.id,
      } });
      const usageReservation = await tx.usageReservation.create({ data: {
        workspaceId, actorId: user.id, aiRunId: run.id, provider, model, reservedInputTokens,
        reservedOutputTokens, reservedRequests: 2, leaseGeneration: 1n,
        workspaceWriteGeneration: ctxWorkspace.writeGeneration,
      } });
      await tx.aiRunEvent.create({ data: { workspaceId, aiRunId: runId, sequence: 1, eventType: 'RUN_STARTED', payload: { mode: 'BYOK', provider, model } } });
      return { apiKey, usageReservationId: usageReservation.id };
    });

    let calls = 0;
    let attemptedCalls = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let result: Awaited<ReturnType<ProviderAdapterService['generate']>> | undefined;
    try {
      attemptedCalls++;
      result = await this.providers.generate({ provider, model, apiKey: reservation.apiKey, prompt: objective });
      calls++;
      inputTokens += result.usage.inputTokens;
      outputTokens += result.usage.outputTokens;
      let fields = this.parseProviderProposal(result.text);
      const isValid = (candidate: typeof fields) => validateRecommendationModelOutput({
        ...candidate, citedEvidenceIds: [], allowedNumericTokens: [], allowedEvidenceIds: [],
      }).valid;
      if (!isValid(fields)) {
        attemptedCalls++;
        result = await this.providers.generate({ provider, model, apiKey: reservation.apiKey, prompt: JSON.stringify(fields), repair: true });
        calls++;
        inputTokens += result.usage.inputTokens;
        outputTokens += result.usage.outputTokens;
        fields = this.parseProviderProposal(result.text);
      }
      const validation = validateRecommendationModelOutput({ ...fields, citedEvidenceIds: [], allowedNumericTokens: [], allowedEvidenceIds: [] });
      if (!validation.valid) throw new ConflictException('MODEL_PROPOSAL_REJECTED');
      const proposal = { ...fields, label: 'AI PROPOSAL — REVIEW REQUIRED', objective };
      await this.authorization.withBrandWrite(actor, workspaceId, brandId, async ({ tx }) => {
        await tx.aiRun.update({ where: { id: runId }, data: { status: 'PROPOSAL_READY', outputReference: proposal, completedAt: new Date() } });
        await tx.usageReservation.update({ where: { id: reservation.usageReservationId }, data: {
          status: 'SETTLED', actualInputTokens: inputTokens,
          actualOutputTokens: outputTokens, actualRequests: Math.max(calls, attemptedCalls), settledAt: new Date(),
        } });
        await tx.aiRunEvent.create({ data: { workspaceId, aiRunId: runId, sequence: 2, eventType: 'PROPOSAL_READY', payload: { label: 'AI PROPOSAL — REVIEW REQUIRED' } } });
      });
      return { runId, status: 'PROPOSAL_READY', proposal };
    } catch (error) {
      const unknown = error instanceof ProviderAdapterError && error.outcomeUnknown;
      await this.authorization.withBrandWrite(actor, workspaceId, brandId, async ({ tx }) => {
        await tx.aiRun.update({ where: { id: runId }, data: {
          status: 'FAILED', errorCode: unknown ? 'PROVIDER_OUTCOME_UNKNOWN' : 'PROVIDER_REQUEST_FAILED',
          errorSummary: unknown ? 'The provider outcome could not be confirmed; this run will not be retried.' : 'Provider proposal generation failed.',
          completedAt: new Date(),
        } });
        await tx.usageReservation.update({ where: { id: reservation.usageReservationId }, data: {
          status: unknown ? 'OUTCOME_UNKNOWN' : 'RELEASED', actualInputTokens: inputTokens,
          actualOutputTokens: outputTokens, actualRequests: unknown ? Math.max(calls, attemptedCalls) : calls, settledAt: new Date(),
        } });
        await tx.aiRunEvent.create({ data: { workspaceId, aiRunId: runId, sequence: 2, eventType: 'RUN_FAILED', payload: { code: unknown ? 'PROVIDER_OUTCOME_UNKNOWN' : 'PROVIDER_REQUEST_FAILED' } } });
      });
      throw error;
    }
  }

  private parseProviderProposal(text: string): { hypothesis: string; rationale: string; suggestedAction: string } {
    let value: unknown;
    try { value = JSON.parse(text); } catch { throw new ConflictException('MODEL_PROPOSAL_INVALID'); }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ConflictException('MODEL_PROPOSAL_INVALID');
    const output = value as Record<string, unknown>;
    const fields = ['hypothesis', 'rationale', 'suggestedAction'] as const;
    if (fields.some((key) => typeof output[key] !== 'string' || !(output[key] as string).trim() || (output[key] as string).length > 2000)) {
      throw new ConflictException('MODEL_PROPOSAL_INVALID');
    }
    return { hypothesis: output.hypothesis as string, rationale: output.rationale as string, suggestedAction: output.suggestedAction as string };
  }

  @Post('strategies/draft')
  async createDraft(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Param('brandId') brandId: string, @Body() body: unknown) {
    const parsed = strategyDraftRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid strategy draft.');
    return this.authorization.withBrandWrite(subject(request), workspaceId, brandId, async ({ tx, user, role }) => {
      requireAction(role, 'WRITE_BRAND');
      const run = await tx.aiRun.findFirst({ where: { id: parsed.data.runId, workspaceId, brandId, workflow: 'STRATEGY_GENERATION', status: 'PROPOSAL_READY' } });
      if (!run) throw new NotFoundException();
      const memory = await tx.brandMemoryVersion.findFirst({ where: { workspaceId, brandId }, orderBy: { version: 'desc' } });
      if (!memory) throw new ConflictException('BRAND_MEMORY_VERSION_REQUIRED');
      const strategy = await tx.strategy.create({ data: { workspaceId, brandId, name: parsed.data.name }, select: { id: true, name: true } });
      const payloadHash = digest(parsed.data.strategyJson);
      const version = await tx.strategyVersion.create({
        data: {
          workspaceId, brandId, strategyId: strategy.id, version: 1,
          strategyJson: parsed.data.strategyJson as never, brandMemoryVersionId: memory.id, aiRunId: run.id,
          modelProvider: run.modelProvider, modelName: run.modelName, promptHash: run.promptHash,
          createdBy: user.id, canonicalPayloadHash: payloadHash, status: 'DRAFT',
        },
        select: { id: true, version: true, strategyJson: true, status: true, canonicalPayloadHash: true, createdAt: true },
      });
      await tx.strategy.update({ where: { id: strategy.id }, data: { currentVersionId: version.id } });
      await tx.auditEvent.create({ data: {
        workspaceId, brandId, actorType: 'USER', actorId: user.id, action: 'STRATEGY_DRAFT_CREATED',
        resourceType: 'STRATEGY_VERSION', resourceId: version.id, metadata: { strategyId: strategy.id, runId: run.id, payloadHash },
      } });
      return { strategy, version };
    });
  }

  @Post('strategies/:strategyId/versions/:versionId/submit')
  submit(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Param('brandId') brandId: string, @Param('strategyId') strategyId: string, @Param('versionId') versionId: string) {
    return this.authorization.withBrandWrite(subject(request), workspaceId, brandId, async ({ tx, user, role }) => {
      requireAction(role, 'WRITE_BRAND');
      const version = await tx.strategyVersion.findFirst({ where: { id: versionId, workspaceId, brandId, strategyId, status: 'DRAFT' } });
      if (!version) throw new NotFoundException();
      const calculatedHash = digest(version.strategyJson);
      if (calculatedHash !== version.canonicalPayloadHash) throw new ConflictException('STRATEGY_PAYLOAD_HASH_MISMATCH');
      const updated = await tx.strategyVersion.updateMany({ where: { id: versionId, status: 'DRAFT', canonicalPayloadHash: version.canonicalPayloadHash }, data: { status: 'PENDING_APPROVAL' } });
      if (updated.count !== 1) throw new ConflictException('STRATEGY_VERSION_CHANGED');
      const approval = await tx.approval.create({
        data: {
          workspaceId, brandId, subjectType: 'STRATEGY_VERSION', subjectId: version.id,
          subjectVersion: String(version.version), payloadHash: version.canonicalPayloadHash, requestedBy: user.id,
        },
        select: { id: true, status: true, createdAt: true },
      });
      const strategy = await tx.strategy.findUnique({ where: { id: strategyId }, select: { name: true } });
      await tx.auditEvent.create({ data: {
        workspaceId, brandId, actorType: 'USER', actorId: user.id, action: 'STRATEGY_SUBMITTED',
        resourceType: 'STRATEGY_VERSION', resourceId: versionId, metadata: { payloadHash: version.canonicalPayloadHash },
      } });
      return { strategyId, name: strategy?.name, versionId, status: 'PENDING_APPROVAL' as const, approval };
    });
  }

  @Get('ai-runs/:runId')
  getRun(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Param('brandId') brandId: string, @Param('runId') runId: string) {
    return this.authorization.withBrand(subject(request), workspaceId, brandId, async ({ tx }) => {
      const run = await tx.aiRun.findFirst({ where: { id: runId, workspaceId, brandId } });
      if (!run) throw new NotFoundException();
      return { id: run.id, workflow: run.workflow, status: run.status, output: run.outputReference, errorCode: run.errorCode, errorSummary: run.errorSummary, startedAt: run.startedAt, completedAt: run.completedAt };
    });
  }

  @Get('ai-runs/:runId/events')
  getRunEvents(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Param('brandId') brandId: string, @Param('runId') runId: string, @Query('after') after = '0') {
    const afterSequence = Number(after);
    if (!Number.isSafeInteger(afterSequence) || afterSequence < 0) throw new BadRequestException('Invalid event cursor.');
    return this.authorization.withBrand(subject(request), workspaceId, brandId, async ({ tx }) => {
      const exists = await tx.aiRun.findFirst({ where: { id: runId, workspaceId, brandId }, select: { id: true } });
      if (!exists) throw new NotFoundException();
      return tx.aiRunEvent.findMany({ where: { workspaceId, aiRunId: runId, sequence: { gt: afterSequence } }, orderBy: { sequence: 'asc' }, take: 100, select: { sequence: true, eventType: true, payload: true, createdAt: true } });
    });
  }
}
