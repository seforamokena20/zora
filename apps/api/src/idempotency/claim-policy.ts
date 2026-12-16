export type ExistingIdempotencyRecord = {
  requestHash: string;
  status: 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
  expiresAt: Date;
  leaseExpiresAt: Date | null;
  errorCode: string | null;
};

export type IdempotencyClaimDecision =
  | { kind: 'REPLAY' }
  | { kind: 'RECLAIM' }
  | { kind: 'REJECT'; code: string };

export function decideIdempotencyClaim(
  current: ExistingIdempotencyRecord,
  requestHash: string,
  now: Date,
): IdempotencyClaimDecision {
  if (current.errorCode === 'PROVIDER_OUTCOME_UNKNOWN') {
    return { kind: 'REJECT', code: 'PROVIDER_OUTCOME_UNKNOWN' };
  }
  if (current.expiresAt <= now) return { kind: 'RECLAIM' };
  if (current.requestHash !== requestHash) return { kind: 'REJECT', code: 'IDEMPOTENCY_KEY_REUSED' };
  if (current.status === 'COMPLETED') return { kind: 'REPLAY' };
  if (current.status === 'IN_PROGRESS' && current.leaseExpiresAt && current.leaseExpiresAt > now) {
    return { kind: 'REJECT', code: 'IDEMPOTENCY_REQUEST_IN_PROGRESS' };
  }
  return { kind: 'RECLAIM' };
}
