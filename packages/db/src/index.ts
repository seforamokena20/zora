import { PrismaNeon } from '@prisma/adapter-neon';
import { PrismaClient, Prisma, type User } from './generated/client.js';

function createDatabaseClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required for the Neon runtime connection.');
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
  run: (context: ActorTransaction & { workspace: { kind: string }; role: string }) => Promise<T>,
): Promise<T> {
  return database.$transaction(async (tx) => {
    const user = await establishActorContext(tx, clerkSubject);
    const membership = await tx.workspaceMember.findFirst({
      where: { workspaceId, userId: user.id, status: 'ACTIVE' },
      select: { role: true },
    });
    if (!membership) throw new WorkspaceAccessDeniedError();

    const workspace = await tx.workspace.findFirst({
      where: { id: workspaceId, status: 'ACTIVE' },
      select: { kind: true },
    });
    if (!workspace) throw new WorkspaceAccessDeniedError();

    await tx.$queryRaw`SELECT set_config('zora.workspace_id', ${workspaceId}, true)`;
    await tx.$queryRaw`SELECT set_config('zora.workspace_kind', ${workspace.kind}, true)`;
    return run({ tx, user, workspace, role: membership.role });
  });
}
