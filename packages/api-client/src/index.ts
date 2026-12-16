export type ApiClientConfig = {
  baseUrl: string;
  getToken: () => Promise<string | null>;
  fetcher?: typeof fetch;
};

let configuration: ApiClientConfig | undefined;

/** Keeps auth token access in memory; callers supply Clerk's current token getter. */
export function configureApiClient(config: ApiClientConfig): void {
  configuration = { ...config, baseUrl: config.baseUrl.replace(/\/$/, '') };
}

export function clearApiClient(): void {
  configuration = undefined;
}

export function createIdempotencyKey(): string {
  return crypto.randomUUID();
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!configuration) throw new Error('API client is not configured.');
  const token = await configuration.getToken();
  if (!token) throw new Error('Authentication is required.');
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes((init.method ?? 'GET').toUpperCase()) && !headers.has('Idempotency-Key')) {
    headers.set('Idempotency-Key', createIdempotencyKey());
  }
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await (configuration.fetcher ?? fetch)(`${configuration.baseUrl}${path}`, { ...init, headers });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { code?: string; message?: string } | null;
    throw new ApiError(response.status, payload?.code ?? 'API_ERROR', payload?.message ?? 'The request could not be completed.');
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}
