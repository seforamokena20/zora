import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import {
  apiCall, expectStatus, createWorkspaceBrand, addFact, openApp, inviteAndAccept,
  unique, runtime, psql, sampleCsv, seedAnalysis, SAMPLE_MAPPING,
} from './helpers';
import { runExploratoryLocationShift, computeWilcoxonCriticalOrderIndex } from '../packages/domain/src/exploratory-location-shift';

test('1. Clerk-compatible sign-in, workspace, brand, profile, and Brand Memory v1', async ({ page }) => {
  const r = runtime();
  await page.goto(`${r.webUrl}/?e2eSub=owner`);
  await expect(page.getByTestId('workspace-name-input')).toBeVisible();
  const workspaceName = unique('Onboard Workspace');
  await page.getByTestId('workspace-name-input').fill(workspaceName);
  await page.getByTestId('create-workspace-btn').click();
  await expect(page.getByTestId('toast')).toContainText(`Created workspace ${workspaceName}`);
  await expect(page.getByTestId('workspace-select')).toContainText(workspaceName);

  const brandName = unique('Onboard Brand');
  await page.getByTestId('brand-name-input').fill(brandName);
  await page.getByTestId('brand-industry-input').fill('Skincare');
  await page.getByTestId('brand-description-input').fill('Warm, evidence-led skincare');
  await page.getByTestId('brand-website-input').fill('https://onboard.example.com');
  await page.getByTestId('create-brand-btn').click();
  await expect(page.getByTestId('toast')).toContainText(`Created brand ${brandName}`);
  await expect(page.getByTestId('brand-select')).toContainText(brandName);

  await page.getByTestId('fact-key-input').fill('tone_of_voice');
  await page.getByTestId('fact-value-input').fill('warm, evidence-led');
  await page.getByTestId('add-fact-btn').click();
  await expect(page.getByTestId('facts-list')).toContainText('tone_of_voice');
  await expect(page.getByTestId('memory-version-list')).toContainText('Memory v1');

  const workspaces = await apiCall('owner', 'GET', '/api/v1/workspaces');
  const workspace = (workspaces.body as Array<{ id: string; name: string }>).find((item) => item.name === workspaceName);
  expect(workspace).toBeTruthy();
  const brands = await apiCall('owner', 'GET', `/api/v1/workspaces/${workspace!.id}/brands`);
  const brand = (brands.body as Array<{ id: string; name: string }>).find((item) => item.name === brandName);
  expect(brand).toBeTruthy();
  const versions = await apiCall('owner', 'GET', `/api/v1/workspaces/${workspace!.id}/brands/${brand!.id}/memory/versions`);
  expect((versions.body as Array<{ version: number }>).map((item) => item.version)).toEqual([2, 1]);
});

test('2. MOCK strategy proposal, draft submission, approval creation, and solo approval', async ({ page }) => {
  const { workspaceId, brandId } = await createWorkspaceBrand('Solo Strategy');
  await addFact(workspaceId, brandId, 'positioning', 'Clinical calm');
  const base = `/api/v1/workspaces/${workspaceId}/brands/${brandId}`;
  await openApp(page, 'owner', workspaceId, brandId);
  await page.getByTestId('tab-strategy').click();
  await page.getByTestId('strategy-objective').fill('Clarify evidence-led positioning');
  await page.getByTestId('generate-strategy-btn').click();
  await expect(page.getByTestId('strategy-proposal')).toContainText('MOCK OUTPUT');
  await expect(page.getByTestId('run-status')).toHaveText('PROPOSAL_READY');
  await page.getByTestId('save-strategy-draft-btn').click();
  await expect(page.getByTestId('toast')).toContainText('Saved strategy draft version');
  const submit = page.locator('[data-testid^="submit-strategy-"]').first();
  await expect(submit).toBeVisible();
  await submit.click();
  await expect(page.getByTestId('toast')).toContainText('Submitted draft for approval');

  const approvals = await apiCall('owner', 'GET', `${base}/approvals`);
  const approval = (approvals.body as Array<{ id: string; status: string }>).find((item) => item.status === 'PENDING');
  expect(approval).toBeTruthy();
  await page.getByTestId('tab-approvals').click();
  const approveButton = page.getByTestId(`approve-${approval!.id}`);
  await expect(approveButton).toBeVisible();
  await approveButton.click();
  await expect(page.getByTestId('toast')).toContainText('Approval approve completed');
  const after = await apiCall('owner', 'GET', `${base}/approvals`);
  expect((after.body as Array<{ id: string; status: string }>).find((item) => item.id === approval!.id)?.status).toBe('APPROVED');
  const strategies = await apiCall('owner', 'GET', `${base}/strategies`);
  const version = (strategies.body as Array<{ versions: Array<{ status: string }> }>)[0].versions[0];
  expect(version.status).toBe('APPROVED');
});

test('3. CSV import, excluded young posts, exploratory analysis, and evidence inspection', async ({ page }) => {
  const { workspaceId, brandId } = await createWorkspaceBrand('CSV Analytics');
  await openApp(page, 'owner', workspaceId, brandId);
  await page.getByTestId('tab-analytics').click();
  await page.getByTestId('pillar-name-input').fill('Narrative');
  await page.getByTestId('create-pillar-btn').click();
  await expect(page.getByTestId('toast')).toContainText('Created content pillar');
  await page.getByTestId('pillar-name-input').fill('Product');
  await page.getByTestId('create-pillar-btn').click();
  await expect(page.getByTestId('pillar-product')).toBeVisible();

  await page.getByTestId('fill-sample-csv-btn').click();
  await page.getByTestId('preview-csv-btn').click();
  await expect(page.getByTestId('csv-preview-result')).toContainText('Rows: 42');
  await page.getByTestId('confirm-csv-btn').click();
  await expect(page.getByTestId('csv-confirm-result')).toContainText('CONFIRMED');
  await expect(page.getByTestId('posts-list')).toContainText('nar-0');
  await page.getByTestId('auto-tag-posts-btn').click();
  await expect(page.getByTestId('toast')).toContainText(/Confirmed pillar tags/);

  await page.getByTestId('analysis-group-a').selectOption('narrative');
  await page.getByTestId('analysis-group-b').selectOption('product');
  await page.getByTestId('run-analysis-btn').click();
  await expect(page.getByTestId('analysis-result')).toBeVisible();
  await expect(page.getByTestId('analysis-result')).toContainText(/COMPLETED|INSUFFICIENT/);
  await expect(page.getByTestId('analysis-diagnostics')).toContainText('"TOO_NEW": 1');
  await expect(page.getByTestId('evidence-ids')).toContainText('Evidence:');
  await page.locator('[data-testid^="inspect-evidence-"]').first().click();
  await expect(page.getByTestId('evidence-detail')).toBeVisible();
});

test('4. Deterministic finding is locked and unchanged across repeated generation attempts', async ({ page }) => {
  const fixture = await seedAnalysis('Recommendation');
  const { workspaceId, brandId, analysis } = fixture;
  await openApp(page, 'owner', workspaceId, brandId);
  await page.getByTestId('tab-recommendations').click();
  const generateButton = page.getByTestId(`generate-recommendation-${analysis.id}`);
  await expect(generateButton).toBeVisible();
  const firstResponse = page.waitForResponse((response) => response.url().includes('/recommendations/generate') && response.request().method() === 'POST');
  await generateButton.click();
  await firstResponse;
  await expect(page.getByTestId('recommendation-result')).toBeVisible();
  const finding = await page.getByTestId('recommendation-finding').innerText();
  expect(finding.length).toBeGreaterThan(20);
  const secondResponse = page.waitForResponse((response) => response.url().includes('/recommendations/generate') && response.request().method() === 'POST');
  await generateButton.click();
  await secondResponse;
  await expect(page.getByTestId('recommendation-finding')).toHaveText(finding);

  const tampered = await apiCall('owner', 'POST', `/api/v1/workspaces/${workspaceId}/brands/${brandId}/recommendations/generate`, {
    body: { analysisResultId: analysis.id, mode: 'DETERMINISTIC', finding: { text: 'Model-authored finding' } },
  });
  expectStatus(tampered, 400);
  const stored = await apiCall('owner', 'GET', `/api/v1/workspaces/${workspaceId}/brands/${brandId}/recommendations`);
  const findings = (stored.body as Array<{ finding: { text: string } }>).map((item) => item.finding.text);
  expect(findings.length).toBeGreaterThanOrEqual(2);
  expect(findings.every((text) => text === finding)).toBe(true);
});

test('5. Multi-member workflow: editor submits, owner approves, non-authoring editor may approve low-risk', async ({ page, browser }) => {
  const { workspaceId, brandId } = await createWorkspaceBrand('Multi Member');
  await addFact(workspaceId, brandId, 'voice', 'Calm and precise');
  await inviteAndAccept(workspaceId, 'editor', 'EDITOR');
  await inviteAndAccept(workspaceId, 'admin', 'ADMIN');
  const base = `/api/v1/workspaces/${workspaceId}/brands/${brandId}`;

  await openApp(page, 'editor', workspaceId, brandId);
  await page.getByTestId('tab-strategy').click();
  await page.getByTestId('strategy-objective').fill('Editor proposed strategy');
  await page.getByTestId('generate-strategy-btn').click();
  await expect(page.getByTestId('strategy-proposal')).toBeVisible();
  await page.getByTestId('save-strategy-draft-btn').click();
  await expect(page.getByTestId('toast')).toContainText('Saved strategy draft version');
  await page.locator('[data-testid^="submit-strategy-"]').first().click();
  await expect(page.getByTestId('toast')).toContainText('Submitted draft for approval');
  const approvals = await apiCall('editor', 'GET', `${base}/approvals`);
  const editorApproval = (approvals.body as Array<{ id: string; status: string }>).find((item) => item.status === 'PENDING');
  expect(editorApproval).toBeTruthy();

  await openApp(page, 'owner', workspaceId, brandId);
  await page.getByTestId('tab-approvals').click();
  await page.getByTestId(`approve-${editorApproval!.id}`).click();
  await expect(page.getByTestId('toast')).toContainText('Approval approve completed');
  const ownerApproved = await apiCall('owner', 'GET', `${base}/approvals`);
  expect((ownerApproved.body as Array<{ id: string; status: string }>).find((item) => item.id === editorApproval!.id)?.status).toBe('APPROVED');

  const ownerRun = await apiCall('owner', 'POST', `${base}/strategies/generate`, { body: { mode: 'MOCK', objective: 'Owner draft for editor approval' } });
  expectStatus(ownerRun, 201);
  const ownerDraft = await apiCall('owner', 'POST', `${base}/strategies/draft`, {
    body: { runId: ownerRun.body.runId, name: 'Owner proposal', strategyJson: ownerRun.body.proposal },
  });
  expectStatus(ownerDraft, 201);
  const ownerSubmit = await apiCall('owner', 'POST', `${base}/strategies/${ownerDraft.body.strategy.id}/versions/${ownerDraft.body.version.id}/submit`, { body: {} });
  expectStatus(ownerSubmit, 201);
  const secondApprovalId = ownerSubmit.body.approval.id;

  const editorContext = await browser.newContext();
  const editorPage = await editorContext.newPage();
  await openApp(editorPage, 'editor', workspaceId, brandId);
  await editorPage.getByTestId('tab-approvals').click();
  await editorPage.getByTestId(`approve-${secondApprovalId}`).click();
  await expect(editorPage.getByTestId('toast')).toContainText('Approval approve completed');
  const nonAuthoring = await apiCall('owner', 'GET', `${base}/approvals`);
  expect((nonAuthoring.body as Array<{ id: string; status: string }>).find((item) => item.id === secondApprovalId)?.status).toBe('APPROVED');
  await editorContext.close();
});

test('6. AI run polling uses GET /ai-runs/:runId and requires no SSE endpoint', async ({ page }) => {
  const { workspaceId, brandId } = await createWorkspaceBrand('Run Polling');
  await addFact(workspaceId, brandId, 'pillar', 'Education');
  const runRequests: string[] = [];
  const eventRequests: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (request.method() === 'GET' && /\/ai-runs\/[^/]+$/.test(url)) runRequests.push(url);
    if (/\/ai-runs\/[^/]+\/events/.test(url) || request.headers()['accept']?.includes('text/event-stream')) eventRequests.push(url);
  });
  await openApp(page, 'owner', workspaceId, brandId);
  await page.getByTestId('tab-strategy').click();
  const polled = page.waitForResponse((response) => response.request().method() === 'GET' && /\/ai-runs\/[^/]+$/.test(response.url()));
  await page.getByTestId('generate-strategy-btn').click();
  const response = await polled;
  expect(response.status()).toBe(200);
  await expect(page.getByTestId('run-status')).toHaveText('PROPOSAL_READY');
  expect(runRequests.length).toBeGreaterThanOrEqual(1);
  expect(eventRequests.length).toBe(0);
});

test('7. Concurrent same-key execution and expired CSV lease CAS recovery', async () => {
  const { workspaceId, brandId } = await createWorkspaceBrand('Concurrency');
  const base = `/api/v1/workspaces/${workspaceId}/brands/${brandId}`;
  const key = `concurrent-fact-${Date.now()}`;
  const factKey = unique('concurrent-fact');
  const [first, second] = await Promise.all([
    apiCall('owner', 'POST', `${base}/facts`, { body: { factKey, value: { ok: true } }, key }),
    apiCall('owner', 'POST', `${base}/facts`, { body: { factKey, value: { ok: true } }, key }),
  ]);
  for (const result of [first, second]) expectStatus(result, [200, 201, 409]);
  expect([first.status, second.status].some((status) => status === 200 || status === 201)).toBe(true);
  const inProgress = first.status === 409 ? first : second;
  if (inProgress.status === 409) expect(inProgress.body.message).toBe('IDEMPOTENCY_REQUEST_IN_PROGRESS');
  expect(Number(psql(`SELECT count(*) FROM brand_facts WHERE brand_id = '${brandId}' AND fact_key = '${factKey}'`))).toBe(1);

  const csv = ['platform,published_at,external_post_id,caption,reach', `LINKEDIN,${new Date(Date.now() - 40 * 86_400_000).toISOString()},lease-1,Lease row,100`].join('\n');
  const observedAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const preview = await apiCall('owner', 'POST', `${base}/analytics/imports/preview`, {
    body: { csv, observedAt, snapshotKind: 'PER_POST', engagementDenominator: 'REACH', mapping: { platform: 'platform', publishedAt: 'published_at', externalPostId: 'external_post_id', caption: 'caption', reach: 'reach' } },
  });
  expectStatus(preview, 201);
  const claims = JSON.parse(Buffer.from(preview.body.previewToken.split('.')[0], 'base64url').toString('utf8')) as {
    jti: string; observedAt: string; mappingVersion: string; fileSha256: string;
  };
  const ownerId = psql("SELECT id FROM users WHERE clerk_subject = 'e2e_owner'");
  const importId = psql(`INSERT INTO csv_imports (
      workspace_id, brand_id, created_by, status, observed_at, mapping_version, file_sha256,
      preview_token_id, row_count, lease_generation, lease_expires_at
    ) VALUES (
      '${workspaceId}', '${brandId}', '${ownerId}', 'PROCESSING', '${claims.observedAt}',
      '${claims.mappingVersion}', '${claims.fileSha256}', '${claims.jti}', 0, 1, now() - interval '2 minutes'
    ) RETURNING id`);
  const recovered = await apiCall('owner', 'POST', `${base}/analytics/imports`, {
    body: { csv, previewToken: preview.body.previewToken }, key: `lease-recover-${Date.now()}`,
  });
  expectStatus(recovered, 201);
  expect(recovered.body.importId).toBe(importId);
  expect(Number(psql(`SELECT lease_generation FROM csv_imports WHERE id = '${importId}'`))).toBe(2);

  const csv2 = ['platform,published_at,external_post_id,caption,reach', `LINKEDIN,${new Date(Date.now() - 41 * 86_400_000).toISOString()},lease-2,Lease race row,200`].join('\n');
  const preview2 = await apiCall('owner', 'POST', `${base}/analytics/imports/preview`, {
    body: { csv: csv2, observedAt, snapshotKind: 'PER_POST', engagementDenominator: 'REACH', mapping: { platform: 'platform', publishedAt: 'published_at', externalPostId: 'external_post_id', caption: 'caption', reach: 'reach' } },
  });
  expectStatus(preview2, 201);
  const claims2 = JSON.parse(Buffer.from(preview2.body.previewToken.split('.')[0], 'base64url').toString('utf8')) as typeof claims;
  const importId2 = psql(`INSERT INTO csv_imports (
      workspace_id, brand_id, created_by, status, observed_at, mapping_version, file_sha256,
      preview_token_id, row_count, lease_generation, lease_expires_at
    ) VALUES (
      '${workspaceId}', '${brandId}', '${ownerId}', 'PROCESSING', '${claims2.observedAt}',
      '${claims2.mappingVersion}', '${claims2.fileSha256}', '${claims2.jti}', 0, 5, now() - interval '2 minutes'
    ) RETURNING id`);
  const [claimA, claimB] = await Promise.all([
    apiCall('owner', 'POST', `${base}/analytics/imports`, { body: { csv: csv2, previewToken: preview2.body.previewToken }, key: `lease-race-a-${Date.now()}` }),
    apiCall('owner', 'POST', `${base}/analytics/imports`, { body: { csv: csv2, previewToken: preview2.body.previewToken }, key: `lease-race-b-${Date.now()}` }),
  ]);
  expect([claimA.status, claimB.status].some((status) => status === 201)).toBe(true);
  for (const result of [claimA, claimB]) {
    if (result.status === 201) expect(result.body.importId).toBe(importId2);
    else expectStatus(result, [409, 404]);
  }
  expect(Number(psql(`SELECT lease_generation FROM csv_imports WHERE id = '${importId2}'`))).toBe(6);
  const staleCommitCount = Number(psql(`WITH updated AS (
      UPDATE csv_imports SET status = 'CONFIRMED' WHERE id = '${importId2}' AND lease_generation = 5 RETURNING 1
    ) SELECT count(*) FROM updated`));
  expect(staleCommitCount).toBe(0);
});

test('8. CSV dedup across previews, mapping-version distinct import, archive and reimport', async ({ page }) => {
  const { workspaceId, brandId } = await createWorkspaceBrand('CSV Dedup');
  await openApp(page, 'owner', workspaceId, brandId);
  await page.getByTestId('tab-analytics').click();
  await page.getByTestId('fill-sample-csv-btn').click();
  await page.getByTestId('preview-csv-btn').click();
  await expect(page.getByTestId('csv-preview-result')).toContainText('Rows: 42');
  await page.getByTestId('confirm-csv-btn').click();
  await expect(page.getByTestId('csv-confirm-result')).toContainText('CONFIRMED');
  const firstConfirm = JSON.parse(await page.getByTestId('csv-confirm-result').innerText()) as { importId: string };
  const observedAt = await page.getByTestId('csv-observed-at').inputValue();
  const csv = await page.getByTestId('csv-textarea').inputValue();

  await page.getByTestId('preview-csv-btn').click();
  await expect(page.getByTestId('csv-preview-result')).toContainText('Rows: 42');
  await page.getByTestId('confirm-csv-btn').click();
  await expect(page.getByTestId('csv-confirm-result')).toContainText('"duplicate":true');
  await expect(page.getByTestId('csv-confirm-result')).toContainText(firstConfirm.importId);

  const base = `/api/v1/workspaces/${workspaceId}/brands/${brandId}`;
  const mappingPreview = await apiCall('owner', 'POST', `${base}/analytics/imports/preview`, {
    body: { csv, observedAt, snapshotKind: 'PER_POST', engagementDenominator: 'REACH', mapping: { ...SAMPLE_MAPPING, platform: 'PLATFORM' } },
  });
  expectStatus(mappingPreview, 201);
  const mappingConfirm = await apiCall('owner', 'POST', `${base}/analytics/imports`, {
    body: { csv, previewToken: mappingPreview.body.previewToken },
  });
  expectStatus(mappingConfirm, 201);
  expect(mappingConfirm.body.importId).not.toBe(firstConfirm.importId);

  const archiveButton = page.getByTestId(`archive-import-${firstConfirm.importId}`);
  await expect(archiveButton).toBeVisible();
  await archiveButton.click();
  await expect(page.getByTestId('toast')).toContainText('Import archived');
  const afterArchive = await apiCall('owner', 'GET', `${base}/analytics/imports/${firstConfirm.importId}`);
  expectStatus(afterArchive, 200);
  expect(afterArchive.body.status).toBe('ARCHIVED');
  expect('supersededBy' in afterArchive.body).toBe(false);

  const reimportPreview = await apiCall('owner', 'POST', `${base}/analytics/imports/preview`, {
    body: { csv, observedAt, snapshotKind: 'PER_POST', engagementDenominator: 'REACH', mapping: SAMPLE_MAPPING },
  });
  expectStatus(reimportPreview, 201);
  const reimport = await apiCall('owner', 'POST', `${base}/analytics/imports`, {
    body: { csv, previewToken: reimportPreview.body.previewToken },
  });
  expectStatus(reimport, 201);
  expect(reimport.body.importId).not.toBe(firstConfirm.importId);
  expect(reimport.body.importId).not.toBe(mappingConfirm.body.importId);
});

test('9. Concurrent proposal confirmation creates one fact/version; rejected proposal cannot be confirmed', async () => {
  const { workspaceId, brandId } = await createWorkspaceBrand('Proposal Race');
  const ownerId = psql("SELECT id FROM users WHERE clerk_subject = 'e2e_owner'");
  const proposalId = psql(`INSERT INTO brand_fact_proposals (
      workspace_id, brand_id, candidate_fact_key, candidate_value_json, provenance_json, status, created_by
    ) VALUES (
      '${workspaceId}', '${brandId}', 'race_fact', '{"tone":"bold"}'::jsonb, '{"source":"test"}'::jsonb,
      'PENDING', '${ownerId}'
    ) RETURNING id`);
  const base = `/api/v1/workspaces/${workspaceId}/brands/${brandId}`;
  const [confirmA, confirmB] = await Promise.all([
    apiCall('owner', 'POST', `${base}/fact-proposals/${proposalId}/confirm`, { body: {}, key: `confirm-a-${Date.now()}` }),
    apiCall('owner', 'POST', `${base}/fact-proposals/${proposalId}/confirm`, { body: {}, key: `confirm-b-${Date.now()}` }),
  ]);
  expect([confirmA.status, confirmB.status].filter((status) => status >= 200 && status < 300).length).toBe(1);
  const other = confirmA.status < 300 ? confirmB : confirmA;
  expectStatus(other, [404, 409]);
  expect(Number(psql(`SELECT count(*) FROM brand_facts WHERE brand_id = '${brandId}' AND fact_key = 'race_fact'`))).toBe(1);
  expect(Number(psql(`SELECT count(*) FROM brand_memory_versions WHERE brand_id = '${brandId}'`))).toBe(2);
  expect(psql(`SELECT status || '|' || (confirmed_fact_id IS NOT NULL) FROM brand_fact_proposals WHERE id = '${proposalId}'`)).toBe('CONFIRMED|true');

  const rejectedId = psql(`INSERT INTO brand_fact_proposals (
      workspace_id, brand_id, candidate_fact_key, candidate_value_json, provenance_json, status, created_by
    ) VALUES (
      '${workspaceId}', '${brandId}', 'rejected_fact', '{"tone":"quiet"}'::jsonb, '{}'::jsonb, 'PENDING', '${ownerId}'
    ) RETURNING id`);
  const rejected = await apiCall('owner', 'POST', `${base}/fact-proposals/${rejectedId}/reject`, { body: {} });
  expectStatus(rejected, [200, 201]);
  const lateConfirm = await apiCall('owner', 'POST', `${base}/fact-proposals/${rejectedId}/confirm`, { body: {} });
  expectStatus(lateConfirm, [404, 409]);
  expect(Number(psql(`SELECT count(*) FROM brand_facts WHERE brand_id = '${brandId}' AND fact_key = 'rejected_fact'`))).toBe(0);
  expect(psql(`SELECT status FROM brand_fact_proposals WHERE id = '${rejectedId}'`)).toBe('REJECTED');
});

test('10. Workspace deletion fences writes and operator erasure reconciles usage without restoring tenant content', async ({ page }) => {
  const { workspaceId, workspaceName, brandId } = await createWorkspaceBrand('Deletion');
  const ownerId = psql("SELECT id FROM users WHERE clerk_subject = 'e2e_owner'");
  psql(`INSERT INTO usage_reservations (
      workspace_id, actor_id, provider, model, reserved_input_tokens, reserved_output_tokens,
      reserved_requests, status, lease_generation, workspace_write_generation
    ) VALUES ('${workspaceId}', '${ownerId}', 'OPENAI', 'gpt-4o-mini', 10, 5, 1, 'RESERVED', 1, 1)`);
  await openApp(page, 'owner', workspaceId, brandId);
  await page.getByTestId('tab-settings').click();
  await page.getByTestId('delete-confirmation-input').fill(workspaceName);
  await page.getByTestId('delete-workspace-btn').click();
  await expect(page.getByTestId('deletion-result')).toContainText('DELETING');
  expect(psql(`SELECT status || '|' || write_generation FROM workspaces WHERE id = '${workspaceId}'`)).toBe('DELETING|2');

  const fenced = await apiCall('owner', 'POST', `/api/v1/workspaces/${workspaceId}/brands/${brandId}/facts`, {
    body: { factKey: 'after-delete', value: { blocked: true } },
  });
  expect(fenced.status).toBeGreaterThanOrEqual(400);

  const repo = process.cwd();
  const erased = execFileSync('./node_modules/.bin/tsx', ['scripts/maintenance/erase-deleting-workspace.ts', '--apply'], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      ZORA_DATABASE_DRIVER: 'pg',
      DIRECT_URL: runtime().databaseUrl,
      WORKSPACE_ID: workspaceId,
      OPERATOR_IDENTITY: 'e2e-operator',
      OPERATOR_REASON: 'Playwright deletion erasure verification',
    },
  });
  expect(erased).toContain('Erased tenant content');
  expect(psql(`SELECT status FROM workspaces WHERE id = '${workspaceId}'`)).toBe('DELETED');
  expect(Number(psql(`SELECT count(*) FROM brands WHERE workspace_id = '${workspaceId}'`))).toBe(0);
  expect(psql(`SELECT status || '|' || COALESCE(actor_id::text, 'null') FROM usage_reservations WHERE workspace_id = '${workspaceId}'`)).toBe('OUTCOME_UNKNOWN|null');
  expect(Number(psql(`SELECT count(*) FROM audit_events WHERE workspace_id = '${workspaceId}' AND action = 'WORKSPACE_ERASURE_COMPLETED'`))).toBe(1);
});

test('11. Compute-budget exhaustion returns NOT_COMPUTED and never INSUFFICIENT', async () => {
  const values = Array.from({ length: 20 }, (_, index) => 2 + index * 0.1);
  const result = runExploratoryLocationShift({
    groupAValues: values,
    groupBValues: values,
    samePlatformAndWindow: true,
    hasRequiredDenominator: true,
    hasValidObservationDates: true,
    maxPairwiseGrid: 100,
  });
  expect(result.eligible).toBe(true);
  expect(result.computationStatus).toBe('NOT_COMPUTED');
  expect(result.notComputedReason).toBe('ANALYSIS_BUDGET_EXCEEDED');
  expect(result.confidenceLabel).not.toBe('INSUFFICIENT');
  const under = runExploratoryLocationShift({
    groupAValues: values.slice(0, 19),
    groupBValues: values,
    samePlatformAndWindow: true,
    hasRequiredDenominator: true,
    hasValidObservationDates: true,
  });
  expect(under.computationStatus).toBe('COMPLETED');
  expect(under.confidenceLabel).toBe('INSUFFICIENT');
});

test('12. Hodges-Lehmann handles ties and critical ranks; no confirmatory family endpoint or schema exists', async () => {
  const tiedA = Array.from({ length: 20 }, (_, index) => (index < 10 ? 2.0 : 2.5));
  const tiedB = Array.from({ length: 20 }, (_, index) => (index < 10 ? 3.5 : 4.0));
  const result = runExploratoryLocationShift({
    groupAValues: tiedA,
    groupBValues: tiedB,
    samePlatformAndWindow: true,
    hasRequiredDenominator: true,
    hasValidObservationDates: true,
    monteCarloPermutations: 1000,
    seed: 42,
  });
  expect(result.tieCount).toBeGreaterThan(0);
  expect(result.testMode).toBe('MONTE_CARLO_PERMUTATION');
  expect(result.hodgesLehmannShift).not.toBeNull();
  expect(result.ci95Low).not.toBeNull();
  expect(result.ci95High).not.toBeNull();
  expect(result.hodgesLehmannShift!).toBeGreaterThanOrEqual(result.ci95Low!);
  expect(result.hodgesLehmannShift!).toBeLessThanOrEqual(result.ci95High!);
  const critical = computeWilcoxonCriticalOrderIndex(20, 20, 0.05);
  expect(critical).not.toBeNull();
  expect(critical!.lowerIdx).toBe(127);

  const { workspaceId, brandId } = await createWorkspaceBrand('Blocked Families');
  for (const suffix of ['analysis-plans', 'analysis-plan-families', 'confirmatory-families', 'holm-correction']) {
    const missing = await apiCall('owner', 'GET', `/api/v1/workspaces/${workspaceId}/brands/${brandId}/${suffix}`);
    expect(missing.status).toBe(404);
  }
  const schema = readFileSync('prisma/schema.prisma', 'utf8');
  expect(schema).not.toMatch(/model\s+AnalysisPlan/);
  expect(schema).not.toMatch(/AnalysisPlanFamily/);
  expect(schema).not.toMatch(/holm/i);
});
