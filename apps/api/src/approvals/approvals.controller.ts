import {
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
import { approvalDecisionRequestSchema } from '@zora/contracts';
import { evaluateApprovalAuthority, type ApprovalSubjectType, type MemberRole } from '@zora/domain';
import type { DatabaseTransaction } from '@zora/db';
import { AuthorizationService } from '../auth/authorization.service.js';
import { ClerkAuthGuard, type ClerkRequest } from '../auth/clerk-auth.guard.js';
import {
  canonicalPayloadHash,
  experimentApprovalPayload,
  recommendationApprovalPayload,
} from './canonical-payload.js';

type DecisionOutcome = 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED';

@Controller('api/v1/workspaces/:workspaceId/brands/:brandId/approvals')
@UseGuards(ClerkAuthGuard)
export class ApprovalsController {
  constructor(private readonly authorization: AuthorizationService) {}

  @Get()
  list(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Param('brandId') brandId: string) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx }) =>
      tx.approval.findMany({
        where: { workspaceId, brandId }, orderBy: { createdAt: 'desc' },
        select: { id: true, subjectType: true, subjectId: true, subjectVersion: true, payloadHash: true, status: true, requestedBy: true, decidedBy: true, decisionNote: true, createdAt: true, decidedAt: true },
      }),
    );
  }

  @Post(':approvalId/approve')
  approve(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('approvalId') approvalId: string,
    @Body() body: unknown,
  ) {
    return this.decide(request, workspaceId, brandId, approvalId, 'APPROVED', body);
  }

  @Post(':approvalId/reject')
  reject(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('approvalId') approvalId: string,
    @Body() body: unknown,
  ) {
    return this.decide(request, workspaceId, brandId, approvalId, 'REJECTED', body);
  }

  @Post(':approvalId/request-changes')
  requestChanges(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('approvalId') approvalId: string,
    @Body() body: unknown,
  ) {
    return this.decide(request, workspaceId, brandId, approvalId, 'CHANGES_REQUESTED', body);
  }

  private decide(
    request: ClerkRequest,
    workspaceId: string,
    brandId: string,
    approvalId: string,
    decision: DecisionOutcome,
    body: unknown,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = approvalDecisionRequestSchema.safeParse(body ?? {});
    if (!parsed.success) throw new ConflictException('Invalid approval decision.');
    const decisionNote = parsed.data.decisionNote ?? null;

    return this.authorization.withBrandWrite(actor.userId, workspaceId, brandId, async ({ tx, user, role }) => {
      const approval = await tx.approval.findFirst({
        where: { id: approvalId, workspaceId, brandId, status: 'PENDING' },
      });
      if (!approval) throw new NotFoundException();

      const members = await tx.$queryRaw<Array<{ active_member_count: bigint }>>`
        SELECT zora_workspace_active_member_count(${workspaceId}::uuid) AS active_member_count
      `;
      const activeMemberCount = Number(members[0]?.active_member_count ?? 0n);
      if (activeMemberCount < 1) throw new ForbiddenException();

      const subjectType = approval.subjectType as ApprovalSubjectType;
      const authority = evaluateApprovalAuthority({
        role: role as MemberRole,
        subjectType,
        isLowRisk: subjectType !== 'EXPERIMENT',
        activeMemberCount,
        requesterUserId: approval.requestedBy,
        actorUserId: user.id,
      });
      if (!authority.allowed) throw new ForbiddenException(authority.reason);

      const decidedAt = new Date();
      return this.applySubjectDecision(tx, {
        workspaceId,
        brandId,
        approvalId,
        approval,
        actorUserId: user.id,
        decision,
        decisionNote,
        decidedAt,
      });
    });
  }

  private async applySubjectDecision(
    tx: DatabaseTransaction,
    params: {
      workspaceId: string;
      brandId: string;
      approvalId: string;
      approval: { subjectType: string; subjectId: string; subjectVersion: string; payloadHash: string };
      actorUserId: string;
      decision: DecisionOutcome;
      decisionNote: string | null;
      decidedAt: Date;
    },
  ) {
    const { workspaceId, brandId, approvalId, approval, actorUserId, decision, decisionNote, decidedAt } = params;

    if (approval.subjectType === 'STRATEGY_VERSION') {
      const version = await tx.strategyVersion.findFirst({
        where: { id: approval.subjectId, workspaceId, brandId, status: 'PENDING_APPROVAL' },
      });
      if (!version || approval.subjectVersion !== String(version.version)) throw new ConflictException('APPROVAL_SUBJECT_STALE');
      const computedPayloadHash = canonicalPayloadHash(version.strategyJson);
      if (computedPayloadHash !== version.canonicalPayloadHash || version.canonicalPayloadHash !== approval.payloadHash) {
        throw new ConflictException('APPROVAL_PAYLOAD_HASH_MISMATCH');
      }
      const approvalUpdate = await tx.approval.updateMany({
        where: { id: approvalId, status: 'PENDING', payloadHash: version.canonicalPayloadHash },
        data: { status: decision, decidedBy: actorUserId, decidedAt, decisionNote },
      });
      if (decision === 'APPROVED') {
        await tx.strategyVersion.updateMany({
          where: { workspaceId, brandId, strategyId: version.strategyId, status: 'APPROVED', id: { not: version.id } },
          data: { status: 'SUPERSEDED', supersededAt: decidedAt },
        });
      }
      const versionUpdate = await tx.strategyVersion.updateMany({
        where: { id: version.id, status: 'PENDING_APPROVAL', canonicalPayloadHash: version.canonicalPayloadHash },
        data: decision === 'APPROVED'
          ? { status: 'APPROVED', approvedAt: decidedAt }
          : decision === 'REJECTED'
            ? { status: 'REJECTED', rejectedAt: decidedAt }
            : { status: 'DRAFT' },
      });
      if (approvalUpdate.count !== 1 || versionUpdate.count !== 1) throw new ConflictException('APPROVAL_DECISION_CONFLICT');
      const action = decision === 'APPROVED'
        ? 'STRATEGY_VERSION_APPROVED'
        : decision === 'REJECTED'
          ? 'STRATEGY_VERSION_REJECTED'
          : 'STRATEGY_CHANGES_REQUESTED';
      await tx.auditEvent.create({ data: {
        workspaceId, brandId, actorType: 'USER', actorId: actorUserId, action,
        resourceType: 'STRATEGY_VERSION', resourceId: version.id,
        metadata: { payloadHash: version.canonicalPayloadHash, decisionNote },
      } });
      return { approvalId, subjectType: 'STRATEGY_VERSION', subjectId: version.id, status: decision, decidedAt };
    }

    if (approval.subjectType === 'RECOMMENDATION') {
      const recommendation = await tx.recommendation.findFirst({
        where: { id: approval.subjectId, workspaceId, brandId, status: 'PENDING_APPROVAL' },
      });
      if (!recommendation || approval.subjectVersion !== '1') throw new ConflictException('APPROVAL_SUBJECT_STALE');
      const expectedHash = canonicalPayloadHash(recommendationApprovalPayload(recommendation));
      if (expectedHash !== approval.payloadHash) throw new ConflictException('APPROVAL_PAYLOAD_HASH_MISMATCH');

      const approvalUpdate = await tx.approval.updateMany({
        where: { id: approvalId, status: 'PENDING', payloadHash: expectedHash },
        data: { status: decision, decidedBy: actorUserId, decidedAt, decisionNote },
      });
      const recUpdate = await tx.recommendation.updateMany({
        where: { id: recommendation.id, status: 'PENDING_APPROVAL' },
        data: { status: decision === 'APPROVED' ? 'APPROVED' : decision === 'REJECTED' ? 'REJECTED' : 'DRAFT' },
      });
      if (approvalUpdate.count !== 1 || recUpdate.count !== 1) throw new ConflictException('APPROVAL_DECISION_CONFLICT');
      const action = decision === 'APPROVED'
        ? 'RECOMMENDATION_APPROVED'
        : decision === 'REJECTED'
          ? 'RECOMMENDATION_REJECTED'
          : 'RECOMMENDATION_CHANGES_REQUESTED';
      await tx.auditEvent.create({ data: {
        workspaceId, brandId, actorType: 'USER', actorId: actorUserId, action,
        resourceType: 'RECOMMENDATION', resourceId: recommendation.id,
        metadata: { payloadHash: expectedHash, decisionNote },
      } });
      return { approvalId, subjectType: 'RECOMMENDATION', subjectId: recommendation.id, status: decision, decidedAt };
    }

    if (approval.subjectType === 'EXPERIMENT') {
      const experiment = await tx.experiment.findFirst({
        where: { id: approval.subjectId, workspaceId, brandId, status: 'PENDING_APPROVAL' },
        include: { variants: { orderBy: { id: 'asc' } }, slots: { orderBy: { slotNumber: 'asc' } } },
      });
      if (!experiment || approval.subjectVersion !== '1') throw new ConflictException('APPROVAL_SUBJECT_STALE');
      const expectedHash = canonicalPayloadHash(experimentApprovalPayload(experiment));
      if (expectedHash !== approval.payloadHash) throw new ConflictException('APPROVAL_PAYLOAD_HASH_MISMATCH');

      const approvalUpdate = await tx.approval.updateMany({
        where: { id: approvalId, status: 'PENDING', payloadHash: expectedHash },
        data: { status: decision, decidedBy: actorUserId, decidedAt, decisionNote },
      });
      const experimentUpdate = await tx.experiment.updateMany({
        where: { id: experiment.id, status: 'PENDING_APPROVAL' },
        data: { status: decision === 'APPROVED' ? 'APPROVED' : decision === 'REJECTED' ? 'CANCELLED' : 'DRAFT' },
      });
      if (approvalUpdate.count !== 1 || experimentUpdate.count !== 1) throw new ConflictException('APPROVAL_DECISION_CONFLICT');
      const action = decision === 'APPROVED'
        ? 'EXPERIMENT_APPROVED'
        : decision === 'REJECTED'
          ? 'EXPERIMENT_REJECTED'
          : 'EXPERIMENT_CHANGES_REQUESTED';
      await tx.auditEvent.create({ data: {
        workspaceId, brandId, actorType: 'USER', actorId: actorUserId, action,
        resourceType: 'EXPERIMENT', resourceId: experiment.id,
        metadata: { payloadHash: expectedHash, decisionNote },
      } });
      return { approvalId, subjectType: 'EXPERIMENT', experimentId: experiment.id, subjectId: experiment.id, status: decision, decidedAt };
    }

    throw new ConflictException('APPROVAL_SUBJECT_NOT_SUPPORTED');
  }
}
