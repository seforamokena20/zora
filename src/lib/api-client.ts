import type { AuthMethod, MemberRole, SessionState, User } from '../types/zora';

/**
 * In-memory session store strictly complying with v1.0 Engineering Spec:
 * - Never persists Clerk/Bearer session tokens in localStorage or sessionStorage.
 * - Generates Idempotency-Key headers for mutating operations.
 */

let inMemorySession: SessionState | null = null;

function randomHex(length: number): string {
  const chars = 'abcdef0123456789';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function createIdempotencyKey(prefix = 'zora'): string {
  return `${prefix}_${Date.now().toString(36)}_${randomHex(8)}`;
}

export function computePseudoSha256(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  return `sha256:${hex}${randomHex(6)}...${randomHex(4)}`;
}

export async function simulatedRequest<T>(
  _method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  _path: string,
  payloadFn: () => T,
  options?: { latencyMs?: number; idempotencyKey?: string }
): Promise<{ data: T; headers: Record<string, string> }> {
  const delay = options?.latencyMs ?? 180;
  await new Promise((resolve) => setTimeout(resolve, delay));
  const headers: Record<string, string> = {
    'X-Zora-Spec': 'v1.0',
  };
  if (inMemorySession?.session_token) {
    headers.Authorization = `Bearer ${inMemorySession.session_token}`;
  }
  if (options?.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }
  return {
    data: payloadFn(),
    headers,
  };
}

export async function authenticateSession(params: {
  email: string;
  fullName: string;
  method: AuthMethod;
  workspaceId?: string;
  brandId?: string;
}): Promise<SessionState> {
  const initials = params.fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const user: User = {
    id: 'usr_maya',
    email: params.email,
    full_name: params.fullName,
    initials: initials || 'ML',
    auth_method: params.method,
    clerk_user_id: `user_clerk_${randomHex(12)}`,
  };

  const session: SessionState = {
    session_token: `zora_mem_${randomHex(24)}`,
    user,
    active_workspace_id: params.workspaceId ?? 'ws_vespera_demo',
    active_brand_id: params.brandId ?? 'brand_vespera',
  };

  const res = await simulatedRequest('POST', '/auth/session/resolve', () => session, {
    latencyMs: 260,
    idempotencyKey: createIdempotencyKey('auth'),
  });

  inMemorySession = res.data;
  return res.data;
}

export function getInMemorySession(): SessionState | null {
  return inMemorySession;
}

export function clearInMemorySession(): void {
  inMemorySession = null;
}

export function canPerformWrite(role: MemberRole): boolean {
  return role === 'OWNER' || role === 'ADMIN' || role === 'EDITOR';
}

export function canManageGovernance(role: MemberRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canApproveItem(params: {
  role: MemberRole;
  workspaceMemberCount: number;
  requesterUserId: string;
  currentUserId: string;
}): { allowed: boolean; reason?: string } {
  if (!canManageGovernance(params.role)) {
    return {
      allowed: false,
      reason: `Role ${params.role} cannot approve submissions (requires OWNER or ADMIN).`,
    };
  }
  if (params.workspaceMemberCount > 1 && params.requesterUserId === params.currentUserId) {
    return {
      allowed: false,
      reason:
        'Multi-member workspace enforces two-person approval: another OWNER or ADMIN must sign off.',
    };
  }
  return { allowed: true };
}
