import { BadRequestException, ConflictException, Controller, Get, NotFoundException, Param, Patch, Post, Body, Req, UseGuards } from '@nestjs/common';
import { inviteWorkspaceMemberRequestSchema, updateWorkspaceMemberRequestSchema } from '@zora/contracts';
import { AuthorizationService } from '../auth/authorization.service.js';
import { requireAction } from '../auth/policy.js';
import { ClerkAuthGuard, type ClerkRequest } from '../auth/clerk-auth.guard.js';

@Controller('api/v1/workspaces/:workspaceId/members')
@UseGuards(ClerkAuthGuard)
export class WorkspaceMembersController {
  constructor(private readonly authorization: AuthorizationService) {}

  @Get()
  list(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withWorkspace(actor.userId, workspaceId, async ({ tx, role }) => {
      requireAction(role, 'MANAGE_MEMBERS');
      return tx.workspaceMember.findMany({
        where: { workspaceId }, orderBy: { joinedAt: 'asc' },
        select: { id: true, userId: true, role: true, status: true, joinedAt: true },
      });
    });
  }

  @Post('invitations')
  invite(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Body() body: unknown) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = inviteWorkspaceMemberRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid workspace member invitation.');
    return this.authorization.withWorkspaceWrite(actor.userId, workspaceId, async ({ tx, user, role }) => {
      requireAction(role, 'MANAGE_MEMBERS');
      const found = await tx.$queryRaw<Array<{ user_id: string | null }>>`
        SELECT zora_invitee_user_id(${workspaceId}::uuid, ${parsed.data.clerkSubject}) AS user_id
      `;
      const inviteeId = found[0]?.user_id;
      if (!inviteeId) throw new ConflictException('INVITEE_MUST_HAVE_SIGNED_IN_ONCE');
      const existing = await tx.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId: inviteeId } } });
      if (existing?.role === 'OWNER') throw new ConflictException('WORKSPACE_OWNER_ROLE_IS_IMMUTABLE');
      const member = existing
        ? await tx.workspaceMember.update({ where: { id: existing.id }, data: { role: parsed.data.role, status: 'INVITED' }, select: { id: true, userId: true, role: true, status: true, joinedAt: true } })
        : await tx.workspaceMember.create({ data: { workspaceId, userId: inviteeId, role: parsed.data.role, status: 'INVITED' }, select: { id: true, userId: true, role: true, status: true, joinedAt: true } });
      await tx.auditEvent.create({ data: {
        workspaceId, actorType: 'USER', actorId: user.id, action: 'WORKSPACE_MEMBER_INVITED',
        resourceType: 'WORKSPACE_MEMBER', resourceId: member.id, metadata: { role: member.role },
      } });
      return member;
    });
  }

  @Post('invitations/accept')
  acceptOwnInvitation(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    return this.authorization.withInvitedWorkspace(actor.userId, workspaceId, async ({ tx }) => {
      const accepted = await tx.$queryRaw<Array<{ role: string; status: string }>>`
        SELECT role, status FROM zora_accept_workspace_invitation(${workspaceId}::uuid)
      `;
      if (accepted.length !== 1) throw new ConflictException('WORKSPACE_INVITATION_ALREADY_USED');
      return { workspaceId, role: accepted[0].role, status: 'ACTIVE' as const };
    });
  }

  @Patch(':memberId')
  update(@Req() request: ClerkRequest, @Param('workspaceId') workspaceId: string, @Param('memberId') memberId: string, @Body() body: unknown) {
    const actor = request.clerk;
    if (!actor) throw new NotFoundException();
    const parsed = updateWorkspaceMemberRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Invalid workspace member update.');
    return this.authorization.withWorkspaceWrite(actor.userId, workspaceId, async ({ tx, user, role }) => {
      requireAction(role, 'MANAGE_MEMBERS');
      const member = await tx.workspaceMember.findFirst({ where: { id: memberId, workspaceId } });
      if (!member) throw new NotFoundException();
      if (member.role === 'OWNER' || parsed.data.role === 'OWNER') throw new ConflictException('WORKSPACE_OWNER_ROLE_IS_IMMUTABLE');
      const updated = await tx.workspaceMember.update({
        where: { id: member.id }, data: parsed.data,
        select: { id: true, userId: true, role: true, status: true, joinedAt: true },
      });
      await tx.auditEvent.create({ data: {
        workspaceId, actorType: 'USER', actorId: user.id, action: 'WORKSPACE_MEMBER_UPDATED',
        resourceType: 'WORKSPACE_MEMBER', resourceId: member.id, metadata: { role: updated.role, status: updated.status },
      } });
      return updated;
    });
  }
}
