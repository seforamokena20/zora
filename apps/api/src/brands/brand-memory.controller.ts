import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { DatabaseTransaction } from '@zora/db';
import {
  createBrandFactRequestSchema,
  factProposalDecisionRequestSchema,
} from '@zora/contracts';
import { AuthorizationService } from '../auth/authorization.service.js';
import { requireAction } from '../auth/policy.js';
import { ClerkAuthGuard, type ClerkRequest } from '../auth/clerk-auth.guard.js';

function actorSubject(request: ClerkRequest): string {
  if (!request.clerk) throw new NotFoundException();
  return request.clerk.userId;
}

async function snapshotMemory(
  tx: DatabaseTransaction,
  workspaceId: string,
  brandId: string,
  userId: string,
  source: 'USER_PROFILE' | 'USER_EDIT' | 'CONFIRMED_AI_PROPOSAL',
  changeSummary: string,
  additionalFactId?: string,
  replaceFactKey?: string,
) {
  const latest = await tx.brandMemoryVersion.findFirst({
    where: { workspaceId, brandId },
    orderBy: { version: 'desc' },
    select: { version: true, factLinks: { select: { factId: true, fact: { select: { factKey: true } } } } },
  });
  const factIds = new Set(latest?.factLinks
    .filter(({ fact }) => fact.factKey !== replaceFactKey)
    .map(({ factId }) => factId) ?? []);
  if (additionalFactId && !factIds.has(additionalFactId)) factIds.add(additionalFactId);
  const version = await tx.brandMemoryVersion.create({
    data: {
      workspaceId,
      brandId,
      version: (latest?.version ?? 0) + 1,
      source,
      changeSummary,
      createdBy: userId,
    },
    select: { id: true, version: true, source: true, changeSummary: true, createdAt: true },
  });
  for (const factId of factIds) {
    await tx.memoryVersionFact.create({ data: { workspaceId, brandId, memoryVersionId: version.id, factId } });
  }
  return version;
}

@Controller('api/v1/workspaces/:workspaceId/brands/:brandId')
@UseGuards(ClerkAuthGuard)
export class BrandMemoryController {
  constructor(private readonly authorization: AuthorizationService) {}

  @Get('facts')
  listFacts(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Param('brandId') brandId: string) {
    return this.authorization.withBrand(actorSubject(request), workspaceId, brandId, async ({ tx }) => {
      const latest = await tx.brandMemoryVersion.findFirst({
        where: { workspaceId, brandId }, orderBy: { version: 'desc' },
        select: {
          factLinks: {
            select: {
              fact: { select: { id: true, factKey: true, value: true, provenance: true, createdAt: true, validFrom: true, validTo: true } },
            },
          },
        },
      });
      return (latest?.factLinks ?? []).map(({ fact }) => fact).sort((a, b) => a.factKey.localeCompare(b.factKey));
    });
  }

  @Post('facts')
  createFact(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Body() body: unknown,
  ) {
    const parsed = createBrandFactRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid brand fact.');
    return this.authorization.withBrandWrite(actorSubject(request), workspaceId, brandId, async ({ tx, user, role }) => {
      requireAction(role, 'WRITE_BRAND');
      const latest = await tx.brandMemoryVersion.findFirst({
        where: { workspaceId, brandId }, orderBy: { version: 'desc' },
        select: { factLinks: { where: { fact: { factKey: parsed.data.factKey } }, select: { factId: true } } },
      });
      const previousId = latest?.factLinks[0]?.factId;
      const fact = await tx.brandFact.create({
        data: {
          id: randomUUID(), workspaceId, brandId, factKey: parsed.data.factKey,
          value: parsed.data.value as never, provenance: 'USER_EDIT', verificationStatus: 'CONFIRMED',
          sourceReference: parsed.data.sourceReference as never, createdBy: user.id,
          supersedesFactId: previousId,
          validFrom: parsed.data.validFrom ? new Date(parsed.data.validFrom) : new Date(),
        },
        select: { id: true, factKey: true, value: true, provenance: true, createdAt: true, validFrom: true, validTo: true },
      });
      const memoryVersion = await snapshotMemory(tx, workspaceId, brandId, user.id, 'USER_EDIT', `Confirmed fact: ${fact.factKey}`, fact.id, fact.factKey);
      await tx.auditEvent.create({
        data: {
          workspaceId, brandId, actorType: 'USER', actorId: user.id, action: 'BRAND_FACT_CONFIRMED',
          resourceType: 'BRAND_FACT', resourceId: fact.id,
          metadata: { factKey: fact.factKey, memoryVersion: memoryVersion.version },
        },
      });
      return { ...fact, memoryVersion };
    });
  }

  @Get('fact-proposals')
  listProposals(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Param('brandId') brandId: string) {
    return this.authorization.withBrand(actorSubject(request), workspaceId, brandId, async ({ tx }) =>
      tx.brandFactProposal.findMany({
        where: { workspaceId, brandId },
        orderBy: { createdAt: 'desc' },
        select: { id: true, candidateFactKey: true, candidateValue: true, provenance: true, status: true, createdAt: true, decisionNote: true },
      }),
    );
  }

  @Post('fact-proposals/:proposalId/confirm')
  confirmProposal(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('proposalId') proposalId: string,
    @Body() body: unknown,
  ) {
    const parsed = factProposalDecisionRequestSchema.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException('Invalid fact proposal decision.');
    return this.decideProposal(request, workspaceId, brandId, proposalId, true, parsed.data.decisionNote);
  }

  @Post('fact-proposals/:proposalId/reject')
  rejectProposal(
    @Req() request: ClerkRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('brandId') brandId: string,
    @Param('proposalId') proposalId: string,
    @Body() body: unknown,
  ) {
    const parsed = factProposalDecisionRequestSchema.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException('Invalid fact proposal decision.');
    return this.decideProposal(request, workspaceId, brandId, proposalId, false, parsed.data.decisionNote);
  }

  @Get('memory/versions')
  listMemoryVersions(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Param('brandId') brandId: string) {
    return this.authorization.withBrand(actorSubject(request), workspaceId, brandId, async ({ tx }) =>
      tx.brandMemoryVersion.findMany({
        where: { workspaceId, brandId },
        orderBy: { version: 'desc' },
        select: {
          id: true, version: true, source: true, changeSummary: true, createdAt: true,
          factLinks: { select: { fact: { select: { id: true, factKey: true, value: true, provenance: true } } } },
        },
      }),
    );
  }

  private decideProposal(
    request: ClerkRequest,
    workspaceId: string,
    brandId: string,
    proposalId: string,
    confirm: boolean,
    decisionNote?: string,
  ) {
    return this.authorization.withBrandWrite(actorSubject(request), workspaceId, brandId, async ({ tx, user, role }) => {
      requireAction(role, 'WRITE_BRAND');
      const proposal = await tx.brandFactProposal.findFirst({ where: { id: proposalId, workspaceId, brandId, status: 'PENDING' } });
      if (!proposal) throw new NotFoundException();
      let factId: string | null = null;
      let memoryVersion: Awaited<ReturnType<typeof snapshotMemory>> | null = null;
      if (confirm) {
        const latest = await tx.brandMemoryVersion.findFirst({
          where: { workspaceId, brandId }, orderBy: { version: 'desc' },
          select: { factLinks: { where: { fact: { factKey: proposal.candidateFactKey } }, select: { factId: true } } },
        });
        const previousId = latest?.factLinks[0]?.factId;
        const fact = await tx.brandFact.create({
          data: {
            id: randomUUID(), workspaceId, brandId, factKey: proposal.candidateFactKey,
            value: proposal.candidateValue as never, provenance: 'AI_PROPOSAL', verificationStatus: 'CONFIRMED',
            sourceReference: proposal.provenance as never, createdBy: user.id,
            supersedesFactId: previousId,
          },
          select: { id: true },
        });
        factId = fact.id;
        memoryVersion = await snapshotMemory(tx, workspaceId, brandId, user.id, 'CONFIRMED_AI_PROPOSAL', `Confirmed proposed fact: ${proposal.candidateFactKey}`, fact.id, proposal.candidateFactKey);
      }
      const updated = await tx.brandFactProposal.updateMany({
        where: { id: proposalId, workspaceId, brandId, status: 'PENDING' },
        data: { status: confirm ? 'CONFIRMED' : 'REJECTED', decidedBy: user.id, decidedAt: new Date(), decisionNote, confirmedFactId: factId },
      });
      if (updated.count !== 1) throw new NotFoundException();
      await tx.auditEvent.create({
        data: {
          workspaceId, brandId, actorType: 'USER', actorId: user.id,
          action: confirm ? 'BRAND_FACT_PROPOSAL_CONFIRMED' : 'BRAND_FACT_PROPOSAL_REJECTED',
          resourceType: 'BRAND_FACT_PROPOSAL', resourceId: proposalId,
          metadata: { confirmedFactId: factId, decisionNote: decisionNote ?? null },
        },
      });
      return { id: proposalId, status: confirm ? 'CONFIRMED' as const : 'REJECTED' as const, factId, memoryVersion };
    });
  }
}
