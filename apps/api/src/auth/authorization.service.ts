import { Injectable } from '@nestjs/common';
import {
  WorkspaceAccessDeniedError,
  withActorContext,
  withWorkspaceContext,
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
}
