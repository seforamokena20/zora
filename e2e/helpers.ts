import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

export type Runtime = {
  apiUrl: string;
  webUrl: string;
  databaseUrl: string;
  tokens: Record<string, string>;
};

export function runtime(): Runtime {
  const file = process.env.E2E_RUNTIME_FILE;
  if (!file) throw new Error('E2E_RUNTIME_FILE is required.');
  return JSON.parse(readFileSync(file, 'utf8')) as Runtime;
}

export function unique(prefix: string): string {
  return `${prefix} ${randomUUID().slice(0, 8)}`;
}

export function psql(sql: string): string {
  return execFileSync('psql', [runtime().databaseUrl, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', sql], {
    encoding: 'utf8',
  }).trim();
}

const bootstrapped = new Set<string>();

export async function apiCall(subject: string, method: string, path: string, options: {
  body?: unknown; key?: string | null; headers?: Record<string, string>;
} = {}): Promise<{ status: number; body: any; text: string }> {
  const r = runtime();
  const bootstrapping = path === '/api/v1/me';
  if (!bootstrapping && !bootstrapped.has(subject)) {
    bootstrapped.add(subject);
    await fetch(`${r.apiUrl}/api/v1/me`, { headers: { authorization: `Bearer ${r.tokens[subject]}` } });
  }
  const headers: Record<string, string> = {
    authorization: `Bearer ${r.tokens[subject]}`,
    ...options.headers,
  };
  let idempotencyKey = options.key;
  const nonIdempotent = path === '/api/v1/workspaces'
    || /\/deletion$/.test(path)
    || /\/invitations\/accept$/.test(path);
  if (idempotencyKey === undefined && method !== 'GET' && /^\/api\/v1\/workspaces\/[^/]+/.test(path) && !nonIdempotent) {
    idempotencyKey = `e2e-${randomUUID()}`;
  }
  if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${r.apiUrl}${path}`, {
    method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: response.status, body, text };
}

export function expectStatus(result: { status: number; text: string }, expected: number | number[]): void {
  const allowed = Array.isArray(expected) ? expected : [expected];
  expect(allowed, `Unexpected response (${result.status}): ${result.text.slice(0, 500)}`).toContain(result.status);
}

export async function createWorkspaceBrand(prefix = 'E2E', owner = 'owner'): Promise<{
  workspaceId: string; workspaceName: string; brandId: string; brandName: string;
}> {
  const workspaceName = unique(`${prefix} Workspace`);
  const brandName = unique(`${prefix} Brand`);
  const workspace = await apiCall(owner, 'POST', '/api/v1/workspaces', { body: { name: workspaceName } });
  expectStatus(workspace, 201);
  const brand = await apiCall(owner, 'POST', `/api/v1/workspaces/${workspace.body.id}/brands`, {
    body: { name: brandName, industry: 'Skincare', description: 'Evidence-led skincare brand' },
  });
  expectStatus(brand, 201);
  return { workspaceId: workspace.body.id, workspaceName, brandId: brand.body.id, brandName };
}

export async function addFact(workspaceId: string, brandId: string, factKey: string, value: unknown, owner = 'owner') {
  const result = await apiCall(owner, 'POST', `/api/v1/workspaces/${workspaceId}/brands/${brandId}/facts`, {
    body: { factKey, value },
  });
  expectStatus(result, 201);
  return result.body;
}

export async function openApp(page: Page, subject: string, workspaceId?: string, brandId?: string): Promise<void> {
  const r = runtime();
  await page.goto(`${r.webUrl}/?e2eSub=${subject}`);
  await expect(page.getByTestId('workspace-select')).toBeVisible();
  if (workspaceId) {
    const option = page.getByTestId('workspace-select').locator(`option[value="${workspaceId}"]`);
    await expect(option).toHaveCount(1, { timeout: 15_000 });
    await page.getByTestId('workspace-select').selectOption(workspaceId);
  }
  if (brandId) {
    const brandOption = page.getByTestId('brand-select').locator(`option[value="${brandId}"]`);
    await expect(brandOption).toHaveCount(1, { timeout: 15_000 });
    await page.getByTestId('brand-select').selectOption(brandId);
  }
}

export async function inviteAndAccept(workspaceId: string, subject: string, role: 'ADMIN' | 'EDITOR' | 'VIEWER', owner = 'owner') {
  const r = runtime();
  const me = await apiCall(subject, 'GET', '/api/v1/me');
  expectStatus(me, 200);
  const subjectId = r.tokens[subject].split('.')[1];
  const payload = JSON.parse(Buffer.from(subjectId, 'base64url').toString('utf8')) as { sub: string };
  const invite = await apiCall(owner, 'POST', `/api/v1/workspaces/${workspaceId}/members/invitations`, {
    body: { clerkSubject: payload.sub, role },
  });
  expectStatus(invite, 201);
  const accept = await apiCall(subject, 'POST', `/api/v1/workspaces/${workspaceId}/members/invitations/accept`, { body: {} });
  expectStatus(accept, [200, 201]);
  return accept.body;
}

export const SAMPLE_MAPPING = {
  platform: 'platform', publishedAt: 'published_at', windowDays: 'window_days', format: 'format',
  externalPostId: 'external_post_id', caption: 'caption', likes: 'likes', comments: 'comments',
  shares: 'shares', saves: 'saves', reach: 'reach', impressions: 'impressions',
};

export function sampleCsv(observedAt: string): string {
  const observed = new Date(observedAt).getTime();
  const matureAt = new Date(observed - 40 * 86_400_000).toISOString();
  const youngAt = new Date(observed - 29 * 86_400_000).toISOString();
  const rows = ['platform,published_at,window_days,format,external_post_id,caption,likes,comments,shares,saves,reach,impressions'];
  for (let index = 0; index < 21; index += 1) {
    rows.push(['LINKEDIN', index < 20 ? matureAt : youngAt, '7', 'IMAGE', `nar-${index}`, `Narrative post ${index}`, '5', '2', '1', String(index < 20 ? 10 + index : 999), '1000', '1200'].join(','));
  }
  for (let index = 0; index < 21; index += 1) {
    rows.push(['LINKEDIN', index < 20 ? matureAt : youngAt, '7', 'IMAGE', `prod-${index}`, `Product post ${index}`, '5', '2', '1', String(index < 20 ? 50 + index : 999), '1000', '1200'].join(','));
  }
  return rows.join('\n');
}

export async function seedAnalysis(prefix = 'Analysis') {
  const fixture = await createWorkspaceBrand(prefix);
  const { workspaceId, brandId } = fixture;
  const base = `/api/v1/workspaces/${workspaceId}/brands/${brandId}`;
  await addFact(workspaceId, brandId, 'tone', 'evidence-led');
  const narrative = await apiCall('owner', 'POST', `${base}/content-pillars`, { body: { name: 'Narrative', description: 'Story posts' } });
  expectStatus(narrative, 201);
  const product = await apiCall('owner', 'POST', `${base}/content-pillars`, { body: { name: 'Product', description: 'Product posts' } });
  expectStatus(product, 201);
  const observedAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const csv = sampleCsv(observedAt);
  const preview = await apiCall('owner', 'POST', `${base}/analytics/imports/preview`, {
    body: { csv, observedAt, snapshotKind: 'PER_POST', engagementDenominator: 'REACH', mapping: SAMPLE_MAPPING },
  });
  expectStatus(preview, 201);
  const confirmed = await apiCall('owner', 'POST', `${base}/analytics/imports`, {
    body: { csv, previewToken: preview.body.previewToken },
  });
  expectStatus(confirmed, 201);
  const posts = await apiCall('owner', 'GET', `${base}/posts`);
  expectStatus(posts, 200);
  for (const post of posts.body as Array<{ id: string; externalPostId?: string | null }>) {
    const pillarId = post.externalPostId?.startsWith('nar') ? narrative.body.id : post.externalPostId?.startsWith('prod') ? product.body.id : null;
    if (!pillarId) continue;
    const tagged = await apiCall('owner', 'POST', `${base}/posts/${post.id}/pillar-tags`, {
      body: { pillarId, source: 'USER' },
    });
    expectStatus(tagged, 201);
  }
  const analysis = await apiCall('owner', 'POST', `${base}/analysis-results`, {
    body: {
      observedAt, platform: 'LINKEDIN', snapshotKind: 'PER_POST', metricKind: 'SAVES',
      denominatorKind: 'REACH', windowDays: 7, groupAPillar: narrative.body.normalizedName,
      groupBPillar: product.body.normalizedName, seed: 42,
    },
  });
  expectStatus(analysis, 201);
  return { ...fixture, observedAt, csv, narrative: narrative.body, product: product.body, analysis: analysis.body };
}
