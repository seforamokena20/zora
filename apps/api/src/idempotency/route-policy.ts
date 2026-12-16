export type RoutePolicy = Readonly<{
  hardTimeoutMs: number;
  leaseDurationMs: number;
}>;

const LEASE_GRACE_MS = 30_000;
const DEFAULT_HARD_TIMEOUT_MS = 10_000;

const explicitHardTimeouts: Readonly<Record<string, number>> = {
  'POST /api/v1/workspaces/:id/brands/:id/analytics/imports/preview': 10_000,
  'POST /api/v1/workspaces/:id/brands/:id/analytics/imports': 25_000,
  'POST /api/v1/workspaces/:id/brands/:id/analysis-results': 25_000,
  'POST /api/v1/workspaces/:id/brands/:id/recommendations/generate': 25_000,
  'POST /api/v1/workspaces/:id/brands/:id/strategies/generate': 25_000,
};

/** Workspace creation has no workspace scope; invitation acceptance and deletion use dedicated lifecycle fences. */
const nonIdempotentLifecycleRoutes = new Set([
  'POST /api/v1/workspaces',
  'POST /api/v1/workspaces/:id/deletion',
  'POST /api/v1/workspaces/:id/members/invitations/accept',
]);

export function idempotencyRouteKey(method: string, requestPath: string): string {
  const path = requestPath.split('?', 1)[0].replace(
    /\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?=\/|$)/gi,
    '/:id',
  );
  return `${method.toUpperCase()} ${path}`;
}

export function resolveRoutePolicy(route: string): RoutePolicy | null {
  if (nonIdempotentLifecycleRoutes.has(route)) return null;
  if (!/^(POST|PUT|PATCH|DELETE) \/api\/v1\/workspaces\//.test(route)) return null;
  const hardTimeoutMs = explicitHardTimeouts[route] ?? DEFAULT_HARD_TIMEOUT_MS;
  return { hardTimeoutMs, leaseDurationMs: hardTimeoutMs + LEASE_GRACE_MS };
}
