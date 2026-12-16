import { PrismaNeon } from '@prisma/adapter-neon';
import { createRequire } from 'node:module';
import { PrismaClient, Prisma, type User } from './generated/client.js';

function createDatabaseClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required for the Neon runtime connection.');
  }

  // Production always uses the Neon serverless adapter. Explicit local/test runs
  // may select the node-postgres adapter to exercise the same schema against a
  // disposable PostgreSQL instance; the driver is loaded lazily so it never
  // affects production installs.
  if (process.env.ZORA_DATABASE_DRIVER === 'pg') {
    const require = createRequire(import.meta.url);
    const { PrismaPg } = require('@prisma/adapter-pg') as {
      PrismaPg: new (options: { connectionString: string; options?: string }) => unknown;
    };
    return new PrismaClient({
      adapter: new PrismaPg({ connectionString, options: '-c timezone=UTC' }) as never,
    });
  }

  return new PrismaClient({
    adapter: new PrismaNeon({ connectionString }),
  });
}

const globalForDatabase = globalThis as typeof globalThis & {
  zoraDatabase?: PrismaClient;
};

export const database = globalForDatabase.zoraDatabase ?? createDatabaseClient();

if (process.env.NODE_ENV !== 'production') {
  globalForDatabase.zoraDatabase = database;
}

export { PrismaClient } from './generated/client.js';

export class WorkspaceAccessDeniedError extends Error {
  constructor() {
    super('Workspace access is unavailable.');
    this.name = 'WorkspaceAccessDeniedError';
  }
}

export type ActorTransaction = {
  tx: Prisma.TransactionClient;
  user: User;
};

export type WorkspaceTransaction = ActorTransaction & {
  workspace: { kind: string; writeGeneration: bigint };
  role: string;
};

export type DatabaseTransaction = Prisma.TransactionClient;

async function establishActorContext(
  tx: Prisma.TransactionClient,
  clerkSubject: string,
): Promise<User> {
  await tx.$queryRaw`SELECT set_config('zora.clerk_subject', ${clerkSubject}, true)`;
  await tx.user.createMany({
    data: [{ clerkSubject }],
    skipDuplicates: true,
  });
  const user = await tx.user.findUnique({ where: { clerkSubject } });
  if (!user) throw new WorkspaceAccessDeniedError();
  await tx.$queryRaw`SELECT set_config('zora.actor_user_id', ${user.id}, true)`;
  return user;
}

export function withActorContext<T>(
  clerkSubject: string,
  run: (context: ActorTransaction) => Promise<T>,
): Promise<T> {
  return database.$transaction(async (tx) => {
    const user = await establishActorContext(tx, clerkSubject);
    return run({ tx, user });
  });
}

export function withWorkspaceContext<T>(
  clerkSubject: string,
  workspaceId: string,
  run: (context: WorkspaceTransaction) => Promise<T>,
): Promise<T> {
  return runWorkspaceContext(clerkSubject, workspaceId, run, false);
}

export function withWorkspaceWriteContext<T>(
  clerkSubject: string,
  workspaceId: string,
  run: (context: WorkspaceTransaction) => Promise<T>,
): Promise<T> {
  return runWorkspaceContext(clerkSubject, workspaceId, run, true);
}

/** Opens only an invited user's own pending membership, under the normal tenant context. */
export function withInvitedWorkspaceContext<T>(
  clerkSubject: string,
  workspaceId: string,
  run: (context: WorkspaceTransaction) => Promise<T>,
): Promise<T> {
  return database.$transaction(async (tx) => {
    const user = await establishActorContext(tx, clerkSubject);
    const workspace = (await tx.$queryRaw<Array<{ kind: string; write_generation: bigint }>>`
      SELECT * FROM zora_lock_invited_workspace_context(${workspaceId}::uuid)
    `)[0];
    if (!workspace) throw new WorkspaceAccessDeniedError();

    await tx.$queryRaw`SELECT set_config('zora.workspace_id', ${workspaceId}, true)`;
    await tx.$queryRaw`SELECT set_config('zora.workspace_kind', ${workspace.kind}, true)`;
    const membership = await tx.workspaceMember.findFirst({
      where: { workspaceId, userId: user.id, status: 'INVITED' },
      select: { role: true },
    });
    if (!membership) throw new WorkspaceAccessDeniedError();

    const result = await run({
      tx,
      user,
      workspace: { kind: workspace.kind, writeGeneration: workspace.write_generation },
      role: membership.role,
    });
    const current = await tx.workspace.findFirst({
      where: { id: workspaceId },
      select: { status: true, writeGeneration: true },
    });
    if (!current || current.status !== 'ACTIVE' || current.writeGeneration !== workspace.write_generation) {
      throw new WorkspaceAccessDeniedError();
    }
    return result;
  });
}

async function runWorkspaceContext<T>(
  clerkSubject: string,
  workspaceId: string,
  run: (context: WorkspaceTransaction) => Promise<T>,
  lockForWrite: boolean,
): Promise<T> {
  return database.$transaction(async (tx) => {
    const user = await establishActorContext(tx, clerkSubject);
    const membership = await tx.workspaceMember.findFirst({
      where: { workspaceId, userId: user.id, status: 'ACTIVE' },
      select: { role: true },
    });
    if (!membership) throw new WorkspaceAccessDeniedError();

    let workspace: { kind: string; writeGeneration: bigint };
    if (lockForWrite) {
      const locked = (await tx.$queryRaw<Array<{ kind: string; status: string; write_generation: bigint }>>`
        SELECT kind, status, write_generation
        FROM zora_lock_workspace_for_write(${workspaceId}::uuid)
      `)[0];
      if (!locked || locked.status !== 'ACTIVE') throw new WorkspaceAccessDeniedError();
      await tx.$queryRaw`SELECT set_config('zora.workspace_id', ${workspaceId}, true)`;
      await tx.$queryRaw`SELECT set_config('zora.workspace_kind', ${locked.kind}, true)`;
      workspace = { kind: locked.kind, writeGeneration: locked.write_generation };
    } else {
      const visible = await tx.workspace.findFirst({
        where: { id: workspaceId, status: 'ACTIVE' },
        select: { kind: true, writeGeneration: true },
      });
      if (!visible) throw new WorkspaceAccessDeniedError();
      await tx.$queryRaw`SELECT set_config('zora.workspace_id', ${workspaceId}, true)`;
      await tx.$queryRaw`SELECT set_config('zora.workspace_kind', ${visible.kind}, true)`;
      workspace = visible;
    }
    const context: WorkspaceTransaction = {
      tx,
      user,
      workspace: { kind: workspace.kind, writeGeneration: workspace.writeGeneration },
      role: membership.role,
    };
    const result = await run(context);
    if (lockForWrite) {
      const current = await tx.workspace.findFirst({
        where: { id: workspaceId },
        select: { status: true, writeGeneration: true },
      });
      if (!current || current.status !== 'ACTIVE' || current.writeGeneration !== workspace.writeGeneration) {
        throw new WorkspaceAccessDeniedError();
      }
    }
    return result;
  });
}
