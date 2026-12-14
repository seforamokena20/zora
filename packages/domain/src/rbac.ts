export type MemberRole = 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER';
export type ApprovalSubjectType =
  | 'STRATEGY_VERSION'
  | 'RECOMMENDATION'
  | 'EXPERIMENT';

export function canWriteBrandData(role: MemberRole): boolean {
  return role === 'OWNER' || role === 'ADMIN' || role === 'EDITOR';
}

export function canManageWorkspaceSettings(role: MemberRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canManageProviderCredentials(role: MemberRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canDeleteBrand(role: MemberRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canDeleteWorkspace(role: MemberRole): boolean {
  return role === 'OWNER';
}

export function canInvokeAi(role: MemberRole, aiEnabled: boolean): boolean {
  return aiEnabled && canWriteBrandData(role);
}

/**
 * §4.5 Solo-user and self-approval policy.
 */
export function evaluateApprovalAuthority(params: {
  role: MemberRole;
  subjectType: ApprovalSubjectType;
  isLowRisk: boolean;
  activeMemberCount: number;
  requesterUserId: string;
  actorUserId: string;
}): { allowed: boolean; reason?: string } {
  if (params.role === 'VIEWER') {
    return {
      allowed: false,
      reason: 'VIEWER role cannot approve or request approval',
    };
  }

  if (params.role === 'EDITOR') {
    if (params.subjectType === 'EXPERIMENT') {
      return {
        allowed: false,
        reason: 'EDITOR cannot approve experiments',
      };
    }
    if (!params.isLowRisk) {
      return {
        allowed: false,
        reason: 'EDITOR may approve only low-risk strategy or recommendation proposals',
      };
    }
    if (params.activeMemberCount <= 1) {
      return {
        allowed: false,
        reason: 'Solo self-approval applies only to OWNER or ADMIN',
      };
    }
    if (params.requesterUserId === params.actorUserId) {
      return {
        allowed: false,
        reason: 'EDITOR cannot self-approve their own submission',
      };
    }
    return { allowed: true };
  }

  if (params.activeMemberCount > 1 && params.requesterUserId === params.actorUserId) {
    return {
      allowed: false,
      reason: 'Self-approval is disabled in multi-member workspaces',
    };
  }

  return { allowed: true };
}
