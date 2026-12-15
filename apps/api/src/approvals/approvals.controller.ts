import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { approvalDecisionRequestSchema } from '@zora/contracts';
import { AuthorizationService } from '../auth/authorization.service.js';
import { ClerkAuthGuard, type ClerkRequest } from '../auth/clerk-auth.guard.js';

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

@Controller('api/v1/workspaces/:workspaceId/brands/:brandId/approvals')
@UseGuards(ClerkAuthGuard)
export class ApprovalsController {
  constructor(private readonly authorization: AuthorizationService) {}

  @Post(':approvalId/approve')
  async approveExperiment(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('approvalId') approvalId: string,
    @Body() body: unknown,
  ) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = approvalDecisionRequestSchema.safeParse(body ?? {});
    if (!parsed.success) throw new ConflictException('Invalid approval decision.');
    return this.authorization.withBrand(actor.userId, workspaceId, brandId, async ({ tx, user, role }) => {
      if (role !== 'OWNER' && role !== 'ADMIN') throw new ForbiddenException('Only workspace owners and admins approve experiments.');
      const approval = await tx.approval.findFirst({
        where: { id: approvalId, workspaceId, brandId, subjectType: 'EXPERIMENT', status: 'PENDING' },
      });
      if (!approval) throw new NotFoundException();
      const experiment = await tx.experiment.findFirst({
        where: { id: approval.subjectId, workspaceId, brandId, status: 'PENDING_APPROVAL' },
        include: { variants: { orderBy: { id: 'asc' } }, slots: { orderBy: { slotNumber: 'asc' } } },
      });
      if (!experiment || approval.subjectVersion !== '1') throw new ConflictException('APPROVAL_SUBJECT_STALE');
      const members = await tx.$queryRaw<Array<{ active_member_count: bigint }>>`
        SELECT zora_workspace_active_member_count(${workspaceId}::uuid) AS active_member_count
      `;
      const activeMemberCount = Number(members[0]?.active_member_count ?? 0n);
      if (activeMemberCount < 1) throw new ForbiddenException();
      if (approval.requestedBy === user.id && activeMemberCount > 1) {
        throw new ForbiddenException('MULTI_MEMBER_WORKSPACES_REQUIRE_TWO_PERSON_REVIEW');
      }
      const subject = {
        id: experiment.id,
        name: experiment.name,
        primaryMetric: experiment.primaryMetric,
        designStatus: experiment.designStatus,
        planner: experiment.plannerJson,
        guardrails: experiment.guardrailsJson,
        variants: experiment.variants.map((item) => ({ name: item.name, isControl: item.isControl, treatment: item.treatmentJson })),
        slots: experiment.slots.map((item) => ({ number: item.slotNumber, at: item.plannedAt.toISOString(), variantId: item.variantId })),
      };
      const expectedHash = createHash('sha256').update(canonicalJson(subject)).digest('hex');
      if (expectedHash !== approval.payloadHash) throw new ConflictException('APPROVAL_PAYLOAD_HASH_MISMATCH');
      const decidedAt = new Date();
      const approvalUpdate = await tx.approval.updateMany({
        where: { id: approvalId, status: 'PENDING', payloadHash: expectedHash },
        data: { status: 'APPROVED', decidedBy: user.id, decidedAt, decisionNote: parsed.data.decisionNote ?? null },
      });
      const experimentUpdate = await tx.experiment.updateMany({
        where: { id: experiment.id, status: 'PENDING_APPROVAL' },
        data: { status: 'APPROVED' },
      });
      if (approvalUpdate.count !== 1 || experimentUpdate.count !== 1) throw new ConflictException('APPROVAL_DECISION_CONFLICT');
      return { approvalId, experimentId: experiment.id, status: 'APPROVED', decidedAt };
    });
  }
}
