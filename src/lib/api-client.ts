import type {
  AiProvider,
  ApprovalSubjectType,
  AuthMethod,
  MemberRole,
  SessionState,
  User,
} from '../types/zora';

/**
 * In-memory session store strictly complying with v1.0 Engineering Spec (§4.1, §12.3):
 * - Never persists Clerk/Bearer session tokens in localStorage or sessionStorage.
 * - Generates Idempotency-Key headers for mutating operations.
 */

let inMemorySession: SessionState | null = null;

export const ALLOWLISTED_MODELS: Record<AiProvider, { id: string; label: string }[]> = {
  GOOGLE_GEMINI: [
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Allowlisted)' },
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (Allowlisted)' },
  ],
  ANTHROPIC: [
    { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5 (Allowlisted)' },
    { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5 (Allowlisted)' },
  ],
  OPENAI: [
    { id: 'gpt-4o-mini', label: 'GPT-4o mini (Allowlisted)' },
    { id: 'gpt-4o', label: 'GPT-4o (Allowlisted)' },
  ],
};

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

/**
 * Deterministic SHA-256 hex digest using Web Crypto when available,
 * with a deterministic fallback for synchronous preview metadata.
 */
export async function computeSha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return computeDeterministicHash(input);
}

export function computeDeterministicHash(input: string): string {
  let h1 = 2166136261;
  let h2 = 3735928559;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 2246822507);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `sha256:${p1}${p2}...${p1.slice(-4)}`;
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
  userId?: string;
}): Promise<SessionState> {
  const initials = params.fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const user: User = {
    id: params.userId ?? 'usr_maya',
    email: params.email,
    full_name: params.fullName,
    initials: initials || 'ML',
    auth_method: params.method,
    clerk_subject: params.userId ?? `user_clerk_${randomHex(12)}`,
  };

  const session: SessionState = {
    // Clerk tokens are fetched from Clerk in memory for real API requests;
    // never substitute a synthetic token for a verified Clerk session.
    session_token: params.method === 'CLERK' ? '' : `zora_mem_${randomHex(24)}`,
    user,
    active_workspace_id: params.workspaceId ?? 'ws_vespera_demo',
    active_brand_id: params.brandId ?? 'brand_vespera',
  };

  const res = await simulatedRequest('POST', '/auth/session/resolve', () => session, {
    latencyMs: 220,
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

/**
 * §4.4 Permission matrix helpers
 */
export function canPerformWrite(role: MemberRole): boolean {
  return role === 'OWNER' || role === 'ADMIN' || role === 'EDITOR';
}

export function canManageGovernance(role: MemberRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canDeleteBrand(role: MemberRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canDeleteWorkspace(role: MemberRole): boolean {
  return role === 'OWNER';
}

export function canInvokeAi(role: MemberRole, aiEnabled: boolean): boolean {
  return aiEnabled && canPerformWrite(role);
}

/**
 * §4.5 Solo-user and self-approval policy:
 * - OWNER & ADMIN may approve strategy, recommendation, and experiment proposals.
 * - Solo workspace (memberCount === 1): OWNER/ADMIN self-approval is permitted for low-risk drafts/proposals.
 * - Multi-member workspace: self-approval is disabled by default; requires a second eligible approver.
 * - EDITOR may approve ONLY low-risk strategy/recommendation proposals when NOT the author/requester
 *   in a multi-member workspace. EDITOR cannot approve experiments.
 * - VIEWER cannot approve or request approval.
 */
export function canApproveItem(params: {
  role: MemberRole;
  subjectType: ApprovalSubjectType;
  isLowRisk?: boolean;
  workspaceMemberCount: number;
  requesterUserId: string;
  currentUserId: string;
}): { allowed: boolean; reason?: string } {
  if (params.role === 'VIEWER') {
    return {
      allowed: false,
      reason: 'VIEWER role is read-only and cannot approve or request approval.',
    };
  }

  if (params.role === 'EDITOR') {
    if (params.subjectType === 'EXPERIMENT') {
      return {
        allowed: false,
        reason: 'EDITOR role cannot approve experiments (requires OWNER or ADMIN).',
      };
    }
    if (params.isLowRisk === false) {
      return {
        allowed: false,
        reason: 'EDITOR role can only approve low-risk strategy or recommendation proposals.',
      };
    }
    if (params.workspaceMemberCount <= 1) {
      return {
        allowed: false,
        reason: 'Solo workspace self-approval applies to OWNER/ADMIN.',
      };
    }
    if (params.requesterUserId === params.currentUserId) {
      return {
        allowed: false,
        reason: 'EDITOR cannot self-approve their own submission in a multi-member workspace.',
      };
    }
    return { allowed: true };
  }

  // OWNER or ADMIN
  if (params.workspaceMemberCount > 1 && params.requesterUserId === params.currentUserId) {
    return {
      allowed: false,
      reason:
        'Multi-member workspace enforces two-person review: a second eligible approver must sign off.',
    };
  }

  return { allowed: true };
}

/**
 * §9.4 (9a) Evidence Truth Rule validator for AI-authored recommendation fields:
 * Rejects unallowlisted numbers/percentages/dates and comparative/causal wording in
 * hypothesis, rationale, and suggested_action.
 */
const FORBIDDEN_COMPARATIVE_WORDS =
  /\b(outperforms?|outperformed|outperforming|higher|lower|better|worse|increased?|increases|increasing|decreased?|decreases|decreasing|caused|causes|causing)\b/i;

export function validateModelRecommendationText(params: {
  hypothesis: string;
  rationale: string;
  suggestedAction: string;
  allowedNumbers: string[];
}): { valid: boolean; violations: string[] } {
  const violations: string[] = [];
  const combined = `${params.hypothesis} ${params.rationale} ${params.suggestedAction}`;

  const compMatch = combined.match(FORBIDDEN_COMPARATIVE_WORDS);
  if (compMatch) {
    violations.push(`Comparative/causal term disallowed in AI prose: "${compMatch[0]}"`);
  }

  const numericTokens = combined.match(/\b\d+(?:\.\d+)?%?\b/g) ?? [];
  const allowedSet = new Set(params.allowedNumbers);
  for (const token of numericTokens) {
    if (!allowedSet.has(token)) {
      violations.push(`Numeric token "${token}" is not in the deterministic allowlist`);
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}
