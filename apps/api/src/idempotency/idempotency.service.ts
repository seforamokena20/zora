import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { AuthorizationService } from '../auth/authorization.service.js';
import type { RoutePolicy } from './route-policy.js';
import { decideIdempotencyClaim } from './claim-policy.js';

const RECORD_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHED_RESPONSE_BYTES = 5 * 1024 * 1024;

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(',')}}`;
}

function requestDigest(body: unknown): string {
  return createHash('sha256').update(canonicalJson(body)).digest('hex');
}

function validateKey(key: string): void {
  if (key.length < 1 || key.length > 128 || !/^[\x21-\x7e]+$/.test(key)) {
    throw new ConflictException('INVALID_IDEMPOTENCY_KEY');
  }
}

type IdempotentRequest<T> = {
  actorSubject: string;
  workspaceId: string;
  route: string;
  key: string;
  body: unknown;
  policy: RoutePolicy;
  run: () => Promise<T>;
};

@Injectable()
export class IdempotencyService {
  constructor(private readonly authorization: AuthorizationService) {}

  async execute<T>(
    request: IdempotentRequest<T>,
    responseStatus: () => number,
    applyResponseStatus: (status: number) => void,
  ): Promise<T> {
    validateKey(request.key);
    const hash = requestDigest(request.body);
    const owner = randomUUID();
    const claimed = await this.authorization.withWorkspaceWrite(
      request.actorSubject,
      request.workspaceId,
      async ({ tx, user, workspace, role }) => {
        if (role === 'VIEWER') throw new ForbiddenException('VIEWER_CANNOT_MUTATE');
        const unique = {
          workspaceId_actorId_route_key: {
            workspaceId: request.workspaceId, actorId: user.id, route: request.route, key: request.key,
          },
        };
        const current = await tx.idempotencyRecord.findUnique({ where: unique });
        const now = new Date();
        const leaseExpiresAt = new Date(now.getTime() + request.policy.leaseDurationMs);
        const expiresAt = new Date(now.getTime() + RECORD_TTL_MS);

        if (!current) {
          const created = await tx.idempotencyRecord.create({
            data: {
              workspaceId: request.workspaceId,
              actorId: user.id,
              route: request.route,
              key: request.key,
              requestHash: hash,
              workspaceWriteGeneration: workspace.writeGeneration,
              status: 'IN_PROGRESS',
              leaseOwner: owner,
              leaseGeneration: 1n,
              leaseExpiresAt,
              attemptCount: 1,
              expiresAt,
            },
          });
          return { recordId: created.id, leaseGeneration: 1n, cached: false as const };
        }

        const decision = decideIdempotencyClaim(current, hash, now);
        if (decision.kind === 'REJECT') throw new ConflictException(decision.code);
        if (decision.kind === 'REPLAY') {
          if (
            current.responseReference && typeof current.responseReference === 'object'
            && !Array.isArray(current.responseReference)
            && '__idempotency_response_not_replayable' in current.responseReference
          ) throw new ConflictException('IDEMPOTENCY_RESPONSE_NOT_REPLAYABLE');
          return {
            cached: true as const,
            response: current.responseReference as T,
            status: current.responseStatus ?? 200,
          };
        }
        const updated = await tx.idempotencyRecord.updateMany({
          where: {
            id: current.id,
            leaseGeneration: current.leaseGeneration,
            OR: [
              { expiresAt: { lte: now } },
              { status: 'FAILED' },
              { status: 'IN_PROGRESS', leaseExpiresAt: { lte: now } },
            ],
          },
          data: {
            requestHash: hash,
            workspaceWriteGeneration: workspace.writeGeneration,
            status: 'IN_PROGRESS',
            leaseOwner: owner,
            leaseGeneration: { increment: 1n },
            leaseExpiresAt,
            attemptCount: { increment: 1 },
            expiresAt,
            responseStatus: null,
            errorCode: null,
            completedAt: null,
          },
        });
        if (updated.count !== 1) throw new ConflictException('IDEMPOTENCY_LEASE_CLAIM_FAILED');
        const reclaimed = await tx.idempotencyRecord.findUnique({ where: { id: current.id }, select: { leaseGeneration: true } });
        if (!reclaimed) throw new ConflictException('IDEMPOTENCY_LEASE_CLAIM_FAILED');
        return { recordId: current.id, leaseGeneration: reclaimed.leaseGeneration, cached: false as const };
      },
    );

    if (claimed.cached) {
      applyResponseStatus(claimed.status);
      return claimed.response;
    }

    try {
      const result = await request.run();
      const serialized = JSON.stringify(result ?? null);
      const responseJson = Buffer.byteLength(serialized, 'utf8') > MAX_CACHED_RESPONSE_BYTES
        ? { __idempotency_response_not_replayable: true } as never
        : JSON.parse(serialized) as never;
      await this.authorization.withWorkspaceWrite(request.actorSubject, request.workspaceId, async ({ tx }) => {
        const saved = await tx.idempotencyRecord.updateMany({
          where: {
            id: claimed.recordId,
            leaseGeneration: claimed.leaseGeneration,
            leaseOwner: owner,
            status: 'IN_PROGRESS',
          },
          data: {
            status: 'COMPLETED',
            responseStatus: responseStatus(),
            responseReference: responseJson,
            leaseOwner: null,
            leaseExpiresAt: null,
            completedAt: new Date(),
            errorCode: null,
          },
        });
        if (saved.count !== 1) throw new ConflictException('IDEMPOTENCY_LEASE_LOST');
      });
      return result;
    } catch (error) {
      const code = error instanceof Error && (
        error.message === 'PROVIDER_OUTCOME_UNKNOWN'
        || 'code' in error && error.code === 'PROVIDER_OUTCOME_UNKNOWN'
      )
        ? 'PROVIDER_OUTCOME_UNKNOWN'
        : 'REQUEST_FAILED';
      await this.authorization.withWorkspaceWrite(request.actorSubject, request.workspaceId, async ({ tx }) => {
        await tx.idempotencyRecord.updateMany({
          where: {
            id: claimed.recordId,
            leaseGeneration: claimed.leaseGeneration,
            leaseOwner: owner,
            status: 'IN_PROGRESS',
          },
          data: { status: 'FAILED', errorCode: code, leaseOwner: null, leaseExpiresAt: null, completedAt: new Date() },
        });
      }).catch(() => undefined);
      throw error;
    }
  }
}
