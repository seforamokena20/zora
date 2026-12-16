import { Injectable } from '@nestjs/common';
import {
  WorkspaceAccessDeniedError,
  withActorContext,
  withWorkspaceContext,
  withWorkspaceWriteContext,
  withInvitedWorkspaceContext,
} from '@zora/db';

@Injectable()
export class AuthorizationService {
  withActor<T>(clerkSubject: string, run: Parameters<typeof withActorContext<T>>[1]) {
    return withActorContext(clerkSubject, run);
  }

  withWorkspace<T>(
    clerkSubject: string,
    workspaceId: string,
    run: Parameters<typeof withWorkspaceContext<T>>[2],
  ) {
    return withWorkspaceContext(clerkSubject, workspaceId, run);
  }

  withWorkspaceWrite<T>(
    clerkSubject: string,
    workspaceId: string,
    run: Parameters<typeof withWorkspaceWriteContext<T>>[2],
  ) {
    return withWorkspaceWriteContext(clerkSubject, workspaceId, run);
  }

  withInvitedWorkspace<T>(
    clerkSubject: string,
    workspaceId: string,
    run: Parameters<typeof withInvitedWorkspaceContext<T>>[2],
  ) {
    return withInvitedWorkspaceContext(clerkSubject, workspaceId, run);
  }

  async withBrand<T>(
    clerkSubject: string,
    workspaceId: string,
    brandId: string,
    run: Parameters<typeof withWorkspaceContext<T>>[2],
  ) {
    return this.withWorkspace(clerkSubject, workspaceId, async (context) => {
      const brand = await context.tx.brand.findFirst({
        where: { id: brandId, workspaceId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!brand) throw new WorkspaceAccessDeniedError();
      return run(context);
    });
  }

  async withBrandWrite<T>(
    clerkSubject: string,
    workspaceId: string,
    brandId: string,
    run: Parameters<typeof withWorkspaceWriteContext<T>>[2],
  ) {
    return this.withWorkspaceWrite(clerkSubject, workspaceId, async (context) => {
      const brand = await context.tx.brand.findFirst({
        where: { id: brandId, workspaceId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!brand) throw new WorkspaceAccessDeniedError();
      return run(context);
    });
  }
}
