import { ForbiddenException } from '@nestjs/common';
import { canPerformWorkspaceAction, type MemberRole, type WorkspaceAction } from '@zora/domain';

export function requireAction(role: string, action: WorkspaceAction, aiEnabled = false): void {
  if (!canPerformWorkspaceAction(role as MemberRole, action, aiEnabled)) {
    throw new ForbiddenException(`WORKSPACE_ACTION_FORBIDDEN:${action}`);
  }
}

export function canRole(role: string, action: WorkspaceAction, aiEnabled = false): boolean {
  return canPerformWorkspaceAction(role as MemberRole, action, aiEnabled);
}
