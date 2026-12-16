import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, apiRequest } from '../packages/api-client/src/index';

type Tab = 'overview' | 'strategy' | 'analytics' | 'recommendations' | 'experiments' | 'approvals' | 'settings';

type Workspace = { id: string; name: string; slug: string; kind: string; role: string };
type Brand = { id: string; name: string; industry: string; description: string; memoryVersion?: number };
type Fact = { id: string; factKey: string; value: unknown; provenance?: string; createdAt?: string };
type MemoryVersion = { id: string; version: number; source: string; changeSummary?: string; createdAt: string; factLinks?: Array<{ fact: Fact }> };
type StrategyVersion = { id: string; version: number; status: string; strategyJson: unknown; canonicalPayloadHash: string; createdAt: string };
type Strategy = { id: string; name: string; status: string; versions: StrategyVersion[] };
type Pillar = { id: string; name: string; normalizedName: string; description?: string | null };
type Post = { id: string; platform: string; format: string; externalPostId?: string | null; caption?: string | null; publishedAt?: string | null; tags: Array<{ status: string; source: string; pillar: { id: string; name: string } }> };
type CsvImport = { id: string; status: string; observedAt: string; rowCount: number; mappingVersion?: string; errorCode?: string | null; createdAt?: string };
type Analysis = { id: string; computationStatus: string; confidenceLabel?: string; resultJson?: Record<string, unknown>; diagnosticsJson?: Record<string, unknown>; evidenceIds?: string[]; evidence?: Array<{ id: string; evidenceKey: string; payload: unknown }>; createdAt?: string };
type Recommendation = { id: string; status: string; finding?: { text?: string }; evidenceIds?: string[]; generationStatus?: string; createdAt?: string };
type Approval = { id: string; subjectType: string; subjectId: string; subjectVersion: string; payloadHash: string; status: string; requestedBy: string; decisionNote?: string | null };
type Experiment = { id: string; name: string; status: string; designStatus?: string; plannerJson?: Record<string, unknown>; planner?: Record<string, unknown>; variants?: Array<{ id: string; name: string; isControl: boolean }>; plannedSlots?: number; _count?: { slots: number; assignments: number } };
type Credential = { id: string; provider: string; label: string; lastFour: string; status: string; createdAt: string };
type Member = { id: string; userId: string; role: string; status: string; joinedAt: string };

function errorText(error: unknown): string {
  if (error instanceof ApiError) return `${error.code}: ${error.message}`;
  return error instanceof Error ? error.message : 'Unexpected error';
}

function JsonBlock({ value, testId }: { value: unknown; testId?: string }) {
  return <pre data-testid={testId} className="mt-2 overflow-auto rounded-lg border border-[#E4D8C8] bg-[#F6EFE6] p-3 font-mono text-xs text-[#2C2621]">{JSON.stringify(value, null, 2)}</pre>;
}

function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-[#E4D8C8] bg-[#FFFBF5] p-5 shadow-sm">
      <h2 className="font-serif text-xl text-[#2C2621]">{title}</h2>
      {subtitle ? <p className="mt-1 text-sm text-[#6B5F55]">{subtitle}</p> : null}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function Button({ children, testId, onClick, disabled, tone = 'primary', type = 'button' }: {
  children: ReactNode; testId?: string; onClick?: () => void; disabled?: boolean;
  tone?: 'primary' | 'secondary' | 'danger'; type?: 'button' | 'submit';
}) {
  const palette = tone === 'primary' ? 'bg-[#A8442A] text-white hover:bg-[#8C3520]'
    : tone === 'danger' ? 'border border-[#C97A68] bg-[#F8E4E1] text-[#8C2D19] hover:bg-[#F1D1CB]'
    : 'border border-[#E4D8C8] bg-[#F6EFE6] text-[#2C2621] hover:bg-[#EFE4D7]';
  return <button data-testid={testId} type={type} onClick={onClick} disabled={disabled}
    className={`rounded-xl px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${palette}`}>{children}</button>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-xs font-semibold uppercase tracking-wide text-[#6B5F55]">{label}<div className="mt-1">{children}</div></label>;
}

const inputClass = 'w-full rounded-xl border border-[#E4D8C8] bg-white/70 px-3 py-2 text-sm font-normal normal-case tracking-normal text-[#2C2621] outline-none focus:border-[#A8442A]';
const CSV_MAPPING = {
  platform: 'platform', publishedAt: 'published_at', windowDays: 'window_days', format: 'format',
  externalPostId: 'external_post_id', caption: 'caption', likes: 'likes', comments: 'comments',
  shares: 'shares', saves: 'saves', reach: 'reach', impressions: 'impressions',
};

function sampleCsv(observedAtIso: string): string {
  const observed = new Date(observedAtIso).getTime();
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

type PanelProps = { workspace: Workspace; brand: Brand | null; setError: (value: string | null) => void; notify: (value: string) => void };

function OverviewPanel({ workspace, brand, setError, notify, workspaces, brands, selectedWorkspaceId, selectedBrandId, onSelectWorkspace, onSelectBrand, reloadBase, reloadBrands }: PanelProps & {
  workspaces: Workspace[]; brands: Brand[]; selectedWorkspaceId: string; selectedBrandId: string;
  onSelectWorkspace: (id: string) => void; onSelectBrand: (id: string) => void; reloadBase: () => Promise<void>; reloadBrands: (workspaceId: string) => Promise<void>;
}) {
  const [workspaceName, setWorkspaceName] = useState('');
  const [brandName, setBrandName] = useState('');
  const [brandIndustry, setBrandIndustry] = useState('');
  const [brandDescription, setBrandDescription] = useState('');
  const [brandWebsite, setBrandWebsite] = useState('');
  const [facts, setFacts] = useState<Fact[]>([]);
  const [versions, setVersions] = useState<MemoryVersion[]>([]);
  const [factKey, setFactKey] = useState('');
  const [factValue, setFactValue] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!brand) { setFacts([]); setVersions([]); return; }
    try {
      const base = `/api/v1/workspaces/${workspace.id}/brands/${brand.id}`;
      setFacts(await apiRequest<Fact[]>(`${base}/facts`));
      setVersions(await apiRequest<MemoryVersion[]>(`${base}/memory/versions`));
    } catch (error) { setError(errorText(error)); }
  }, [brand, workspace.id, setError]);

  useEffect(() => { void load(); }, [load]);

  const createWorkspace = async () => {
    setBusy(true); setError(null);
    try {
      const created = await apiRequest<Workspace>('/api/v1/workspaces', { method: 'POST', body: JSON.stringify({ name: workspaceName.trim() }) });
      await reloadBase();
      onSelectWorkspace(created.id);
      setWorkspaceName('');
      notify(`Created workspace ${created.name}`);
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  const createBrand = async () => {
    if (!workspace.id) return;
    setBusy(true); setError(null);
    try {
      const body: Record<string, unknown> = {
        name: brandName.trim(), industry: brandIndustry.trim(), description: brandDescription.trim(),
      };
      if (brandWebsite.trim()) body.websiteUrl = brandWebsite.trim();
      const created = await apiRequest<Brand>(`/api/v1/workspaces/${workspace.id}/brands`, { method: 'POST', body: JSON.stringify(body) });
      await reloadBrands(workspace.id);
      onSelectBrand(created.id);
      setBrandName(''); setBrandIndustry(''); setBrandDescription(''); setBrandWebsite('');
      notify(`Created brand ${created.name}`);
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  const addFact = async () => {
    if (!brand) return;
    setBusy(true); setError(null);
    try {
      let parsed: unknown = factValue.trim();
      try { parsed = JSON.parse(factValue); } catch { /* plain text */ }
      await apiRequest(`/api/v1/workspaces/${workspace.id}/brands/${brand.id}/facts`, {
        method: 'POST', body: JSON.stringify({ factKey: factKey.trim(), value: parsed }),
      });
      setFactKey(''); setFactValue('');
      await load(); await reloadBase();
      notify('Confirmed Brand Memory fact');
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-5" data-testid="overview-panel">
      <Panel title="Onboarding" subtitle="Create a customer workspace, add a brand profile, and confirm its first Brand Memory version.">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-[#E4D8C8] p-4">
            <h3 className="font-semibold">1. Workspace</h3>
            <Field label="Workspace name"><input data-testid="workspace-name-input" className={inputClass} value={workspaceName} onChange={(event) => setWorkspaceName(event.target.value)} placeholder="Customer workspace" /></Field>
            <Button testId="create-workspace-btn" onClick={createWorkspace} disabled={busy || !workspaceName.trim()}>Create workspace</Button>
            <div className="text-xs text-[#6B5F55]">Workspaces: {workspaces.map((item) => <button key={item.id} className="ml-1 underline" onClick={() => onSelectWorkspace(item.id)}>{item.name} ({item.role})</button>)}</div>
          </div>
          <div className="space-y-3 rounded-xl border border-[#E4D8C8] p-4">
            <h3 className="font-semibold">2. Brand</h3>
            <Field label="Brand name"><input data-testid="brand-name-input" className={inputClass} value={brandName} onChange={(event) => setBrandName(event.target.value)} /></Field>
            <Field label="Industry"><input data-testid="brand-industry-input" className={inputClass} value={brandIndustry} onChange={(event) => setBrandIndustry(event.target.value)} /></Field>
            <Field label="Description"><input data-testid="brand-description-input" className={inputClass} value={brandDescription} onChange={(event) => setBrandDescription(event.target.value)} /></Field>
            <Field label="Website (optional)"><input data-testid="brand-website-input" className={inputClass} value={brandWebsite} onChange={(event) => setBrandWebsite(event.target.value)} /></Field>
            <Button testId="create-brand-btn" onClick={createBrand} disabled={busy || !workspace.id || !brandName.trim() || !brandIndustry.trim() || !brandDescription.trim()}>Create brand</Button>
            <div className="text-xs text-[#6B5F55]">Brands: {brands.map((item) => <button key={item.id} className="ml-1 underline" onClick={() => onSelectBrand(item.id)}>{item.name}</button>)}</div>
          </div>
        </div>
      </Panel>
      {brand ? (
        <Panel title={`Brand profile · ${brand.name}`} subtitle="Human-confirmed facts only. Every confirmation mints an immutable Brand Memory snapshot.">
          <div className="grid gap-3 md:grid-cols-[1fr_2fr_auto] md:items-end">
            <Field label="Fact key"><input data-testid="fact-key-input" className={inputClass} value={factKey} onChange={(event) => setFactKey(event.target.value)} placeholder="tone_of_voice" /></Field>
            <Field label="Fact value"><input data-testid="fact-value-input" className={inputClass} value={factValue} onChange={(event) => setFactValue(event.target.value)} placeholder="warm, evidence-led" /></Field>
            <Button testId="add-fact-btn" onClick={addFact} disabled={busy || !factKey.trim() || !factValue.trim()}>Add brand fact</Button>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold">Confirmed facts</h3>
              <ul data-testid="facts-list" className="mt-2 space-y-2 text-sm">{facts.map((fact) => <li key={fact.id} className="rounded-lg border border-[#E4D8C8] p-2"><span className="font-mono text-xs text-[#A8442A]">{fact.factKey}</span> · {JSON.stringify(fact.value)}</li>)}</ul>
            </div>
            <div>
              <h3 className="text-sm font-semibold">Brand Memory versions</h3>
              <ul data-testid="memory-version-list" className="mt-2 space-y-2 text-sm">{versions.map((version) => <li key={version.id} className="rounded-lg border border-[#E4D8C8] p-2"><span className="font-semibold">Memory v{version.version}</span> · {version.source} · {version.factLinks?.length ?? 0} facts</li>)}</ul>
            </div>
          </div>
        </Panel>
      ) : <p className="text-sm text-[#6B5F55]">Select or create a brand to manage Brand Memory.</p>}
      <div className="text-xs text-[#6B5F55]">Active selection: workspace {selectedWorkspaceId || 'none'} · brand {selectedBrandId || 'none'}</div>
    </div>
  );
}

function StrategyPanel({ workspace, brand, setError, notify }: PanelProps) {
  const [strategies, setStrategies] = useState<Strategy[]>([]);
  const [objective, setObjective] = useState('Clarify our positioning with evidence-led content');
  const [proposal, setProposal] = useState<{ runId: string; status: string; proposal: Record<string, unknown> } | null>(null);
  const [draftName, setDraftName] = useState('Strategy draft');
  const [runStatus, setRunStatus] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const base = brand ? `/api/v1/workspaces/${workspace.id}/brands/${brand.id}` : '';
  const load = useCallback(async () => {
    if (!base) return;
    try { setStrategies(await apiRequest<Strategy[]>(`${base}/strategies`)); }
    catch (error) { setError(errorText(error)); }
  }, [base, setError]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!proposal || !base) return;
    let cancelled = false;
    let attempt = 0;
    const poll = async () => {
      try {
        const current = await apiRequest<{ status: string }>(`${base}/ai-runs/${proposal.runId}`);
        if (cancelled) return;
        setRunStatus(current.status);
        if (current.status === 'RUNNING' || current.status === 'QUEUED') {
          attempt += 1;
          window.setTimeout(() => { void poll(); }, [1000, 2000, 3000, 5000][Math.min(attempt, 3)]);
        }
      } catch (error) { if (!cancelled) setError(errorText(error)); }
    };
    void poll();
    return () => { cancelled = true; };
  }, [proposal, base, setError]);

  const generate = async () => {
    if (!base) return;
    setBusy(true); setError(null);
    try {
      const generated = await apiRequest<{ runId: string; status: string; proposal: Record<string, unknown> }>(`${base}/strategies/generate`, {
        method: 'POST', body: JSON.stringify({ mode: 'MOCK', objective: objective.trim() }),
      });
      setProposal(generated);
      setRunStatus(generated.status);
      notify('Generated labelled MOCK OUTPUT strategy proposal');
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  const saveDraft = async () => {
    if (!base || !proposal) return;
    setBusy(true); setError(null);
    try {
      await apiRequest(`${base}/strategies/draft`, {
        method: 'POST', body: JSON.stringify({ runId: proposal.runId, name: draftName.trim(), strategyJson: proposal.proposal }),
      });
      setProposal(null); setRunStatus('');
      await load();
      notify('Saved strategy draft version');
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  const submit = async (strategyId: string, versionId: string) => {
    if (!base) return;
    setBusy(true); setError(null);
    try {
      await apiRequest(`${base}/strategies/${strategyId}/versions/${versionId}/submit`, { method: 'POST' });
      await load();
      notify('Submitted draft for approval');
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-5" data-testid="strategy-panel">
      <Panel title="Strategy Studio" subtitle="Deterministic mock provider output is labelled and requires human review before adoption.">
        <Field label="Objective"><input data-testid="strategy-objective" className={inputClass} value={objective} onChange={(event) => setObjective(event.target.value)} /></Field>
        <div className="flex flex-wrap gap-2">
          <Button testId="generate-strategy-btn" onClick={generate} disabled={busy || !base || !objective.trim()}>Generate MOCK strategy</Button>
          <span className="inline-flex items-center rounded-full border border-[#E5CE9A] bg-[#F5E2B8] px-2.5 py-1 text-[11px] font-semibold text-[#593E0A]">MOCK OUTPUT</span>
        </div>
        {proposal ? (
          <div className="space-y-3 rounded-xl border border-[#E4D8C8] p-3">
            <div className="text-sm">Run <span className="font-mono">{proposal.runId}</span> · status <span data-testid="run-status">{runStatus || proposal.status}</span> · <button data-testid="check-run-btn" className="underline" onClick={() => setRunStatus(proposal.status)}>Poll run status</button></div>
            <JsonBlock value={proposal.proposal} testId="strategy-proposal" />
            <Field label="Draft name"><input data-testid="strategy-draft-name" className={inputClass} value={draftName} onChange={(event) => setDraftName(event.target.value)} /></Field>
            <Button testId="save-strategy-draft-btn" onClick={saveDraft} disabled={busy || !draftName.trim()}>Save as draft</Button>
          </div>
        ) : null}
      </Panel>
      <Panel title="Strategy versions">
        <ul data-testid="strategy-list" className="space-y-3">{strategies.map((strategy) => (
          <li key={strategy.id} className="rounded-xl border border-[#E4D8C8] p-3">
            <div className="font-semibold">{strategy.name}</div>
            {strategy.versions.map((version) => (
              <div key={version.id} className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span>v{version.version}</span><span className="rounded-full bg-[#F6EFE6] px-2 py-0.5 text-xs">{version.status}</span>
                <span className="font-mono text-[11px] text-[#6B5F55]">{version.canonicalPayloadHash.slice(0, 12)}…</span>
                {version.status === 'DRAFT' ? <Button testId={`submit-strategy-${version.id}`} tone="secondary" onClick={() => submit(strategy.id, version.id)} disabled={busy}>Submit for approval</Button> : null}
              </div>
            ))}
          </li>
        ))}</ul>
      </Panel>
    </div>
  );
}

function AnalyticsPanel({ workspace, brand, setError, notify }: PanelProps) {
  const [pillars, setPillars] = useState<Pillar[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [imports, setImports] = useState<CsvImport[]>([]);
  const [analyses, setAnalyses] = useState<Analysis[]>([]);
  const [selectedAnalysis, setSelectedAnalysis] = useState<Analysis | null>(null);
  const [pillarName, setPillarName] = useState('');
  const [observedAt, setObservedAt] = useState(new Date(Date.now() - 2 * 86_400_000).toISOString());
  const [kind, setKind] = useState<'PER_POST' | 'CUMULATIVE'>('PER_POST');
  const [denominator, setDenominator] = useState<'REACH' | 'IMPRESSIONS'>('REACH');
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<{ rowCount: number; previewToken: string; mappingVersion: string; warnings?: string[] } | null>(null);
  const [confirmed, setConfirmed] = useState<Record<string, unknown> | null>(null);
  const [groupA, setGroupA] = useState('');
  const [groupB, setGroupB] = useState('');
  const [metricKind, setMetricKind] = useState('SAVES');
  const [windowDays, setWindowDays] = useState('7');
  const [busy, setBusy] = useState(false);

  const base = brand ? `/api/v1/workspaces/${workspace.id}/brands/${brand.id}` : '';
  const load = useCallback(async () => {
    if (!base) return;
    try {
      const [loadedPillars, loadedPosts, loadedImports, loadedAnalyses] = await Promise.all([
        apiRequest<Pillar[]>(`${base}/content-pillars`), apiRequest<Post[]>(`${base}/posts`),
        apiRequest<CsvImport[]>(`${base}/analytics/imports`), apiRequest<Analysis[]>(`${base}/analysis-results`),
      ]);
      setPillars(loadedPillars); setPosts(loadedPosts); setImports(loadedImports); setAnalyses(loadedAnalyses);
      setGroupA((current) => current || loadedPillars[0]?.normalizedName || '');
      setGroupB((current) => current || loadedPillars[1]?.normalizedName || '');
    } catch (error) { setError(errorText(error)); }
  }, [base, setError]);
  useEffect(() => { void load(); }, [load]);

  const createPillar = async () => {
    if (!base) return; setBusy(true); setError(null);
    try {
      await apiRequest(`${base}/content-pillars`, { method: 'POST', body: JSON.stringify({ name: pillarName.trim(), description: null }) });
      setPillarName(''); await load(); notify('Created content pillar');
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  const previewCsv = async () => {
    if (!base) return; setBusy(true); setError(null);
    try {
      const result = await apiRequest<{ rowCount: number; previewToken: string; mappingVersion: string; warnings?: string[] }>(`${base}/analytics/imports/preview`, {
        method: 'POST', body: JSON.stringify({ csv, observedAt, snapshotKind: kind, engagementDenominator: denominator, mapping: CSV_MAPPING }),
      });
      setPreview(result); setConfirmed(null); notify('CSV preview ready');
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  const confirmCsv = async () => {
    if (!base || !preview) return; setBusy(true); setError(null);
    try {
      const result = await apiRequest<Record<string, unknown>>(`${base}/analytics/imports`, {
        method: 'POST', body: JSON.stringify({ csv, previewToken: preview.previewToken }),
      });
      setConfirmed(result); setPreview(null); await load(); notify('CSV import confirmed');
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  const archiveImport = async (importId: string) => {
    if (!base) return; setError(null);
    try { await apiRequest(`${base}/analytics/imports/${importId}/archive`, { method: 'POST' }); await load(); notify('Import archived'); }
    catch (error) { setError(errorText(error)); }
  };

  const autoTag = async () => {
    if (!base || pillars.length < 2) return; setBusy(true); setError(null);
    try {
      const [pillarA, pillarB] = pillars;
      let tagged = 0;
      for (const post of posts) {
        if (post.tags.some((tag) => tag.status === 'CONFIRMED')) continue;
        const label = `${post.externalPostId ?? ''} ${post.caption ?? ''}`.toLowerCase();
        const chosen = label.includes(pillarA.normalizedName) || label.includes('nar') ? pillarA
          : label.includes(pillarB.normalizedName) || label.includes('prod') ? pillarB : null;
        if (!chosen) continue;
        try {
          await apiRequest(`${base}/posts/${post.id}/pillar-tags`, { method: 'POST', body: JSON.stringify({ pillarId: chosen.id, source: 'USER' }) });
          tagged += 1;
        } catch (error) { if (!(error instanceof ApiError && error.status === 409)) throw error; }
      }
      await load(); notify(`Confirmed pillar tags on ${tagged} posts`);
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  const runAnalysis = async () => {
    if (!base) return; setBusy(true); setError(null);
    try {
      const analysis = await apiRequest<Analysis>(`${base}/analysis-results`, {
        method: 'POST', body: JSON.stringify({
          observedAt, platform: 'LINKEDIN', snapshotKind: kind, metricKind, denominatorKind: denominator,
          windowDays: Number(windowDays), groupAPillar: groupA, groupBPillar: groupB, seed: 42,
        }),
      });
      const detail = await apiRequest<Analysis>(`${base}/analysis-results/${analysis.id}`);
      setSelectedAnalysis(null); await load(); setSelectedAnalysis(detail); notify('Exploratory analysis finalized');
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  const inspectEvidence = async (analysisId: string) => {
    if (!base) return; setError(null);
    try { setSelectedAnalysis(await apiRequest<Analysis>(`${base}/analysis-results/${analysisId}`)); }
    catch (error) { setError(errorText(error)); }
  };

  return (
    <div className="space-y-5" data-testid="analytics-panel">
      <Panel title="Content pillars & human-confirmed tags">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-56"><Field label="Pillar name"><input data-testid="pillar-name-input" className={inputClass} value={pillarName} onChange={(event) => setPillarName(event.target.value)} /></Field></div>
          <Button testId="create-pillar-btn" onClick={createPillar} disabled={busy || !base || !pillarName.trim()}>Add pillar</Button>
          <Button testId="auto-tag-posts-btn" tone="secondary" onClick={autoTag} disabled={busy || pillars.length < 2 || posts.length === 0}>Confirm tags for sample posts</Button>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">{pillars.map((pillar) => <span key={pillar.id} data-testid={`pillar-${pillar.normalizedName}`} className="rounded-full bg-[#F6EFE6] px-2 py-1">{pillar.name}</span>)}</div>
        <div className="max-h-48 overflow-auto rounded-xl border border-[#E4D8C8] p-2 text-xs" data-testid="posts-list">
          {posts.slice(0, 50).map((post) => <div key={post.id} className="border-b border-[#E4D8C8]/60 py-1 last:border-0">{post.externalPostId ?? post.id.slice(0, 8)} · {post.format} · {post.publishedAt?.slice(0, 10) ?? 'AGE_UNKNOWN'} · {post.tags.filter((tag) => tag.status === 'CONFIRMED').map((tag) => tag.pillar.name).join(', ') || 'untagged'}</div>)}
          {posts.length > 50 ? <div>… {posts.length - 50} more posts</div> : null}
        </div>
      </Panel>
      <Panel title="CSV Import" subtitle="Observed time is explicit, never import time. Same file/date/mapping deduplicates; archive prior imports rather than chaining.">
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Observed at (ISO)"><input data-testid="csv-observed-at" className={inputClass} value={observedAt} onChange={(event) => setObservedAt(event.target.value)} /></Field>
          <Field label="Snapshot kind"><select data-testid="csv-snapshot-kind" className={inputClass} value={kind} onChange={(event) => setKind(event.target.value as 'PER_POST' | 'CUMULATIVE')}><option value="PER_POST">PER_POST</option><option value="CUMULATIVE">CUMULATIVE</option></select></Field>
          <Field label="Engagement denominator"><select data-testid="csv-denominator" className={inputClass} value={denominator} onChange={(event) => setDenominator(event.target.value as 'REACH' | 'IMPRESSIONS')}><option value="REACH">REACH</option><option value="IMPRESSIONS">IMPRESSIONS</option></select></Field>
        </div>
        <Field label="CSV content"><textarea data-testid="csv-textarea" className={`${inputClass} min-h-32 font-mono text-xs`} value={csv} onChange={(event) => setCsv(event.target.value)} /></Field>
        <div className="flex flex-wrap gap-2">
          <Button testId="fill-sample-csv-btn" tone="secondary" onClick={() => setCsv(sampleCsv(observedAt))}>Use sample CSV (42 rows, 2 young)</Button>
          <Button testId="preview-csv-btn" onClick={previewCsv} disabled={busy || !base || !csv || !observedAt}>Preview CSV</Button>
          {preview ? <Button testId="confirm-csv-btn" onClick={confirmCsv} disabled={busy}>Confirm import ({preview.rowCount} rows)</Button> : null}
        </div>
        {preview ? <div className="rounded-xl border border-[#E4D8C8] p-3 text-sm" data-testid="csv-preview-result">Rows: {preview.rowCount} · mapping: <span className="font-mono">{preview.mappingVersion}</span></div> : null}
        {confirmed ? <div className="rounded-xl border border-[#E4D8C8] p-3 text-sm" data-testid="csv-confirm-result">{JSON.stringify(confirmed)}</div> : null}
        <ul data-testid="imports-list" className="space-y-2 text-sm">{imports.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E4D8C8] p-2">
            <span className="font-mono text-xs">{item.id.slice(0, 8)}</span><span>{item.status}</span><span>{item.rowCount} rows</span>
            {item.mappingVersion ? <span className="font-mono text-[11px]">{item.mappingVersion}</span> : null}
            {item.status === 'CONFIRMED' ? <Button testId={`archive-import-${item.id}`} tone="secondary" onClick={() => archiveImport(item.id)}>Archive</Button> : null}
          </li>
        ))}</ul>
      </Panel>
      <Panel title="Exploratory analysis & evidence">
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Group A pillar"><select data-testid="analysis-group-a" className={inputClass} value={groupA} onChange={(event) => setGroupA(event.target.value)}>{pillars.map((pillar) => <option key={pillar.id} value={pillar.normalizedName}>{pillar.name}</option>)}</select></Field>
          <Field label="Group B pillar"><select data-testid="analysis-group-b" className={inputClass} value={groupB} onChange={(event) => setGroupB(event.target.value)}>{pillars.map((pillar) => <option key={pillar.id} value={pillar.normalizedName}>{pillar.name}</option>)}</select></Field>
          <Field label="Metric"><select className={inputClass} value={metricKind} onChange={(event) => setMetricKind(event.target.value)}><option value="SAVES">SAVES</option><option value="REACH">REACH</option><option value="IMPRESSIONS">IMPRESSIONS</option><option value="INTERACTIONS">INTERACTIONS</option><option value="ENGAGEMENT_RATE">ENGAGEMENT_RATE</option></select></Field>
          <Field label="Window days"><input className={inputClass} value={windowDays} onChange={(event) => setWindowDays(event.target.value)} /></Field>
        </div>
        <Button testId="run-analysis-btn" onClick={runAnalysis} disabled={busy || !base || !groupA || !groupB || groupA === groupB}>Run exploratory analysis</Button>
        {selectedAnalysis ? (
          <div className="rounded-xl border border-[#E4D8C8] p-3 text-sm" data-testid="analysis-result">
            <div className="font-semibold">{selectedAnalysis.computationStatus} · {selectedAnalysis.confidenceLabel ?? 'INSUFFICIENT'}</div>
            {selectedAnalysis.diagnosticsJson ? <JsonBlock value={selectedAnalysis.diagnosticsJson} testId="analysis-diagnostics" /> : null}
            {(selectedAnalysis.evidenceIds ?? selectedAnalysis.evidence?.map((item) => item.id))?.length ? (
              <div data-testid="evidence-ids" className="mt-2 font-mono text-xs">Evidence: {(selectedAnalysis.evidenceIds ?? selectedAnalysis.evidence?.map((item) => item.id) ?? []).join(', ')}</div>
            ) : null}
            {selectedAnalysis.evidence ? <JsonBlock value={selectedAnalysis.evidence} testId="evidence-detail" /> : null}
          </div>
        ) : null}
        <ul data-testid="analysis-list" className="space-y-2 text-sm">{analyses.slice(0, 10).map((analysis) => (
          <li key={analysis.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E4D8C8] p-2">
            <span className="font-mono text-xs">{analysis.id.slice(0, 8)}</span><span>{analysis.computationStatus}</span><span>{analysis.confidenceLabel}</span>
            <Button testId={`inspect-evidence-${analysis.id}`} tone="secondary" onClick={() => inspectEvidence(analysis.id)}>View excluded counts & evidence</Button>
          </li>
        ))}</ul>
      </Panel>
    </div>
  );
}

function RecommendationsPanel({ workspace, brand, setError, notify }: PanelProps) {
  const [analyses, setAnalyses] = useState<Analysis[]>([]);
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [generated, setGenerated] = useState<Recommendation | null>(null);
  const [busy, setBusy] = useState(false);
  const base = brand ? `/api/v1/workspaces/${workspace.id}/brands/${brand.id}` : '';
  const load = useCallback(async () => {
    if (!base) return;
    try {
      const [loadedAnalyses, loadedRecommendations] = await Promise.all([
        apiRequest<Analysis[]>(`${base}/analysis-results`), apiRequest<Recommendation[]>(`${base}/recommendations`),
      ]);
      setAnalyses(loadedAnalyses); setRecommendations(loadedRecommendations);
    } catch (error) { setError(errorText(error)); }
  }, [base, setError]);
  useEffect(() => { void load(); }, [load]);

  const generate = async (analysisResultId: string) => {
    if (!base) return; setBusy(true); setError(null);
    try {
      const result = await apiRequest<Recommendation>(`${base}/recommendations/generate`, {
        method: 'POST', body: JSON.stringify({ analysisResultId, mode: 'DETERMINISTIC' }),
      });
      setGenerated(result); await load(); notify('Generated deterministic recommendation finding');
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  const submit = async (recommendationId: string) => {
    if (!base) return; setBusy(true); setError(null);
    try { await apiRequest(`${base}/recommendations/${recommendationId}/submit`, { method: 'POST' }); await load(); notify('Submitted recommendation for approval'); }
    catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-5" data-testid="recommendations-panel">
      <Panel title="Recommendations" subtitle="The deterministic finding is locked by NestJS; AI prose cannot replace it.">
        <ul className="space-y-2 text-sm">{analyses.slice(0, 8).map((analysis) => (
          <li key={analysis.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E4D8C8] p-2">
            <span className="font-mono text-xs">{analysis.id.slice(0, 8)}</span><span>{analysis.computationStatus}</span><span>{analysis.confidenceLabel}</span>
            <Button testId={`generate-recommendation-${analysis.id}`} onClick={() => generate(analysis.id)} disabled={busy || analysis.computationStatus === 'RUNNING'}>Generate recommendation</Button>
          </li>
        ))}</ul>
        {generated ? (
          <div className="rounded-xl border border-[#E4D8C8] p-3" data-testid="recommendation-result">
            <div className="text-xs font-semibold uppercase text-[#6B5F55]">DETERMINISTIC · NESTJS TEMPLATE</div>
            <p data-testid="recommendation-finding" className="mt-1 text-sm">{generated.finding?.text}</p>
            <div className="mt-1 font-mono text-xs">Evidence: {(generated.evidenceIds ?? []).join(', ')}</div>
          </div>
        ) : null}
      </Panel>
      <Panel title="Recommendation inbox">
        <ul data-testid="recommendation-list" className="space-y-2 text-sm">{recommendations.map((recommendation) => (
          <li key={recommendation.id} className="rounded-lg border border-[#E4D8C8] p-3">
            <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs">{recommendation.id.slice(0, 8)}</span><span className="rounded-full bg-[#F6EFE6] px-2 py-0.5 text-xs">{recommendation.status}</span>{recommendation.status === 'DRAFT' ? <Button testId={`submit-recommendation-${recommendation.id}`} onClick={() => submit(recommendation.id)} disabled={busy}>Submit for approval</Button> : null}</div>
            <p className="mt-1">{recommendation.finding?.text}</p>
          </li>
        ))}</ul>
      </Panel>
    </div>
  );
}

function ApprovalsPanel({ workspace, brand, setError, notify }: PanelProps) {
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [busy, setBusy] = useState(false);
  const base = brand ? `/api/v1/workspaces/${workspace.id}/brands/${brand.id}` : '';
  const load = useCallback(async () => {
    if (!base) return;
    try { setApprovals(await apiRequest<Approval[]>(`${base}/approvals`)); }
    catch (error) { setError(errorText(error)); }
  }, [base, setError]);
  useEffect(() => { void load(); }, [load]);
  const decide = async (approvalId: string, action: 'approve' | 'reject' | 'request-changes') => {
    if (!base) return; setBusy(true); setError(null);
    try { await apiRequest(`${base}/approvals/${approvalId}/${action}`, { method: 'POST', body: JSON.stringify({}) }); await load(); notify(`Approval ${action} completed`); }
    catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-5" data-testid="approvals-panel">
      <Panel title="Approvals Inbox" subtitle="Decisions bind to subject version and canonical payload hash. Multi-member review requires an authorized second person.">
        <ul data-testid="approvals-list" className="space-y-3 text-sm">{approvals.map((approval) => (
          <li key={approval.id} className="rounded-xl border border-[#E4D8C8] p-3">
            <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{approval.subjectType}</span><span>v{approval.subjectVersion}</span><span className="rounded-full bg-[#F6EFE6] px-2 py-0.5 text-xs">{approval.status}</span><span className="font-mono text-[11px] text-[#6B5F55]">{approval.payloadHash.slice(0, 16)}…</span></div>
            <div className="mt-1 text-xs text-[#6B5F55]">Subject {approval.subjectId}</div>
            {approval.status === 'PENDING' ? (
              <div className="mt-2 flex flex-wrap gap-2">
                <Button testId={`approve-${approval.id}`} onClick={() => decide(approval.id, 'approve')} disabled={busy}>Approve</Button>
                <Button testId={`reject-${approval.id}`} tone="secondary" onClick={() => decide(approval.id, 'reject')} disabled={busy}>Reject</Button>
                <Button testId={`request-changes-${approval.id}`} tone="secondary" onClick={() => decide(approval.id, 'request-changes')} disabled={busy}>Request changes</Button>
              </div>
            ) : null}
          </li>
        ))}</ul>
      </Panel>
    </div>
  );
}

function ExperimentsPanel({ workspace, brand, setError, notify }: PanelProps) {
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [name, setName] = useState('Planned format test');
  const [baseline, setBaseline] = useState('0.03');
  const [mde, setMde] = useState('20');
  const [weeklySlots, setWeeklySlots] = useState('3');
  const [plannedSlots, setPlannedSlots] = useState('30');
  const [plannedStartAt, setPlannedStartAt] = useState(new Date(Date.now() + 86_400_000).toISOString());
  const [busy, setBusy] = useState(false);
  const base = brand ? `/api/v1/workspaces/${workspace.id}/brands/${brand.id}/experiments` : '';
  const load = useCallback(async () => {
    if (!base) return;
    try { setExperiments(await apiRequest<Experiment[]>(base)); }
    catch (error) { setError(errorText(error)); }
  }, [base, setError]);
  useEffect(() => { void load(); }, [load]);
  const create = async () => {
    if (!base) return; setBusy(true); setError(null);
    try {
      const baselineValue = baseline.trim() === '' ? null : Number(baseline);
      await apiRequest(base, { method: 'POST', body: JSON.stringify({
        name: name.trim(), primaryMetric: 'ENGAGEMENT_RATE', baselineRateFraction: baselineValue,
        mdeRelativePct: Number(mde), weeklySlots: Number(weeklySlots), maxWeeksHorizon: 26,
        plannedStartAt, guardrails: ['Do not change approved brand voice'], plannedSlots: Number(plannedSlots),
        variants: [
          { name: 'Control', isControl: true, treatment: { format: 'current' } },
          { name: 'Treatment', isControl: false, treatment: { format: 'carousel' } },
        ],
      }) });
      await load(); notify('Created planned-slot experiment');
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };
  const submit = async (experimentId: string) => {
    if (!base) return; setBusy(true); setError(null);
    try { await apiRequest(`${base}/${experimentId}/submit`, { method: 'POST' }); await load(); notify('Submitted experiment for approval'); }
    catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-5" data-testid="experiments-panel">
      <Panel title="Experiment planner">
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Name"><input className={inputClass} value={name} onChange={(event) => setName(event.target.value)} /></Field>
          <Field label="Baseline rate fraction"><input data-testid="experiment-baseline" className={inputClass} value={baseline} onChange={(event) => setBaseline(event.target.value)} /></Field>
          <Field label="MDE relative %"><input className={inputClass} value={mde} onChange={(event) => setMde(event.target.value)} /></Field>
          <Field label="Weekly slots"><input className={inputClass} value={weeklySlots} onChange={(event) => setWeeklySlots(event.target.value)} /></Field>
          <Field label="Planned slots"><input data-testid="experiment-slots" className={inputClass} value={plannedSlots} onChange={(event) => setPlannedSlots(event.target.value)} /></Field>
          <Field label="Planned start (ISO)"><input className={inputClass} value={plannedStartAt} onChange={(event) => setPlannedStartAt(event.target.value)} /></Field>
        </div>
        <Button testId="create-experiment-btn" onClick={create} disabled={busy || !base || !name.trim()}>Create experiment</Button>
      </Panel>
      <Panel title="Experiments">
        <ul data-testid="experiments-list" className="space-y-2 text-sm">{experiments.map((experiment) => (
          <li key={experiment.id} className="rounded-xl border border-[#E4D8C8] p-3">
            <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{experiment.name}</span><span className="rounded-full bg-[#F6EFE6] px-2 py-0.5 text-xs">{experiment.status}</span><span className="text-xs">{experiment.designStatus ?? (experiment.plannerJson?.designStatus as string) ?? ''}</span>{experiment.status === 'DRAFT' ? <Button testId={`submit-experiment-${experiment.id}`} onClick={() => submit(experiment.id)} disabled={busy}>Submit for approval</Button> : null}</div>
            {experiment.plannerJson || experiment.planner ? <JsonBlock value={experiment.plannerJson ?? experiment.planner} /> : null}
          </li>
        ))}</ul>
      </Panel>
    </div>
  );
}

function SettingsPanel({ workspace, setError, notify, reloadBase, onWorkspaceDeleted }: PanelProps & { reloadBase: () => Promise<void>; onWorkspaceDeleted: () => void }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [inviteSubject, setInviteSubject] = useState('');
  const [inviteRole, setInviteRole] = useState<'ADMIN' | 'EDITOR' | 'VIEWER'>('EDITOR');
  const [provider, setProvider] = useState<'OPENAI' | 'GOOGLE_GEMINI' | 'ANTHROPIC'>('OPENAI');
  const [credentialLabel, setCredentialLabel] = useState('Primary key');
  const [apiKey, setApiKey] = useState('');
  const [confirmationName, setConfirmationName] = useState('');
  const [deletionResult, setDeletionResult] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [loadedMembers, loadedCredentials] = await Promise.all([
        apiRequest<Member[]>(`/api/v1/workspaces/${workspace.id}/members`),
        apiRequest<Credential[]>(`/api/v1/workspaces/${workspace.id}/provider-credentials`),
      ]);
      setMembers(loadedMembers); setCredentials(loadedCredentials);
    } catch (error) { setError(errorText(error)); }
  }, [workspace.id, setError]);
  useEffect(() => { void load(); }, [load]);

  const invite = async () => {
    setBusy(true); setError(null);
    try { await apiRequest(`/api/v1/workspaces/${workspace.id}/members/invitations`, { method: 'POST', body: JSON.stringify({ clerkSubject: inviteSubject.trim(), role: inviteRole }) }); setInviteSubject(''); await load(); notify('Invited workspace member'); }
    catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };
  const createCredential = async () => {
    setBusy(true); setError(null);
    try {
      await apiRequest(`/api/v1/workspaces/${workspace.id}/provider-credentials`, { method: 'POST', body: JSON.stringify({ provider, label: credentialLabel.trim(), apiKey }) });
      setApiKey(''); await load(); notify('Saved encrypted provider credential');
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };
  const revokeCredential = async (credentialId: string) => {
    setBusy(true); setError(null);
    try { await apiRequest(`/api/v1/workspaces/${workspace.id}/provider-credentials/${credentialId}`, { method: 'DELETE' }); await load(); notify('Revoked provider credential'); }
    catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };
  const deleteWorkspace = async () => {
    setBusy(true); setError(null);
    try {
      const result = await apiRequest<Record<string, unknown>>(`/api/v1/workspaces/${workspace.id}/deletion`, { method: 'POST', body: JSON.stringify({ confirmationName: confirmationName.trim() }) });
      setDeletionResult(result); await reloadBase(); notify('Workspace deletion fence started');
    } catch (error) { setError(errorText(error)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-5" data-testid="settings-panel">
      <Panel title="Members" subtitle="Workspace roles are authoritative; client-supplied role labels are ignored.">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-52"><Field label="Invite Clerk subject"><input data-testid="invite-subject-input" className={inputClass} value={inviteSubject} onChange={(event) => setInviteSubject(event.target.value)} /></Field></div>
          <Field label="Role"><select data-testid="invite-role-select" className={inputClass} value={inviteRole} onChange={(event) => setInviteRole(event.target.value as 'ADMIN' | 'EDITOR' | 'VIEWER')}><option value="EDITOR">EDITOR</option><option value="ADMIN">ADMIN</option><option value="VIEWER">VIEWER</option></select></Field>
          <Button testId="invite-member-btn" onClick={invite} disabled={busy || !inviteSubject.trim()}>Invite member</Button>
        </div>
        <ul data-testid="members-list" className="space-y-1 text-sm">{members.map((member) => <li key={member.id} className="rounded-lg border border-[#E4D8C8] p-2">{member.userId} · {member.role} · {member.status}</li>)}</ul>
      </Panel>
      <Panel title="Provider credentials (BYOK)" subtitle="Keys are ciphertext at rest and never returned or logged. External calls require explicit cost confirmation.">
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Provider"><select className={inputClass} value={provider} onChange={(event) => setProvider(event.target.value as 'OPENAI' | 'GOOGLE_GEMINI' | 'ANTHROPIC')}><option value="OPENAI">OPENAI</option><option value="GOOGLE_GEMINI">GOOGLE_GEMINI</option><option value="ANTHROPIC">ANTHROPIC</option></select></Field>
          <Field label="Label"><input className={inputClass} value={credentialLabel} onChange={(event) => setCredentialLabel(event.target.value)} /></Field>
          <Field label="API key"><input data-testid="credential-api-key" type="password" className={inputClass} value={apiKey} onChange={(event) => setApiKey(event.target.value)} /></Field>
        </div>
        <Button testId="save-credential-btn" onClick={createCredential} disabled={busy || !credentialLabel.trim() || !apiKey.trim()}>Save credential</Button>
        <ul data-testid="credentials-list" className="space-y-1 text-sm">{credentials.map((credential) => (
          <li key={credential.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E4D8C8] p-2"><span>{credential.provider}</span><span>{credential.label}</span><span className="font-mono text-xs">••••{credential.lastFour}</span><span>{credential.status}</span>{credential.status === 'ACTIVE' ? <Button testId={`revoke-credential-${credential.id}`} tone="secondary" onClick={() => revokeCredential(credential.id)} disabled={busy}>Revoke</Button> : null}</li>
        ))}</ul>
      </Panel>
      <Panel title="Workspace deletion" subtitle="Transitions to DELETING immediately and fences new writes. Provider usage metadata may remain until retention expiry under the operator erasure workflow.">
        <Field label={`Type workspace name to confirm: ${workspace.name}`}><input data-testid="delete-confirmation-input" className={inputClass} value={confirmationName} onChange={(event) => setConfirmationName(event.target.value)} /></Field>
        <Button testId="delete-workspace-btn" tone="danger" onClick={deleteWorkspace} disabled={busy || confirmationName !== workspace.name}>Begin deletion</Button>
        {deletionResult ? <div className="rounded-xl border border-[#E4D8C8] p-3 text-sm" data-testid="deletion-result">{JSON.stringify(deletionResult)}</div> : null}
      </Panel>
    </div>
  );
}

export default function ApiApp({ userLabel, onSignOut }: { userLabel: string; onSignOut?: () => void }) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState('');
  const [selectedBrandId, setSelectedBrandId] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((current) => current === message ? null : current), 3500);
  }, []);

  const reloadBase = useCallback(async () => {
    try {
      const loaded = await apiRequest<Workspace[]>('/api/v1/workspaces');
      setWorkspaces(loaded);
      setSelectedWorkspaceId((current) => loaded.some((item) => item.id === current) ? current : loaded[0]?.id ?? '');
    } catch (errorValue) { setError(errorText(errorValue)); }
  }, []);

  const reloadBrands = useCallback(async (workspaceId: string) => {
    if (!workspaceId) { setBrands([]); setSelectedBrandId(''); return; }
    try {
      const loaded = await apiRequest<Brand[]>(`/api/v1/workspaces/${workspaceId}/brands`);
      setBrands(loaded);
      setSelectedBrandId((current) => loaded.some((item) => item.id === current) ? current : loaded[0]?.id ?? '');
    } catch (errorValue) { setError(errorText(errorValue)); }
  }, []);

  useEffect(() => { void reloadBase(); }, [reloadBase]);

  useEffect(() => { void reloadBrands(selectedWorkspaceId); }, [selectedWorkspaceId, reloadBrands]);

  const workspace = useMemo(() => workspaces.find((item) => item.id === selectedWorkspaceId) ?? null, [workspaces, selectedWorkspaceId]);
  const brand = useMemo(() => brands.find((item) => item.id === selectedBrandId) ?? null, [brands, selectedBrandId]);

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'overview', label: 'Overview & Memory' }, { id: 'strategy', label: 'Strategy Studio' },
    { id: 'analytics', label: 'Analytics & CSV' }, { id: 'recommendations', label: 'Recommendations' },
    { id: 'experiments', label: 'Experiments' }, { id: 'approvals', label: 'Approvals' }, { id: 'settings', label: 'Settings' },
  ];

  const needsBrand = tab !== 'overview' && tab !== 'settings';
  const panelProps = workspace ? { workspace, brand, setError, notify } : null;

  return (
    <div className="min-h-screen bg-[#F6EFE6] text-[#2C2621]">
      <header className="border-b border-[#E4D8C8] bg-[#FFFBF5]/90 px-6 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-serif text-2xl">ZORA</h1>
            <p className="text-xs text-[#6B5F55]">Evidence-led marketing decisions · API-backed workspace</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded-full bg-[#F6EFE6] px-3 py-1 text-xs text-[#6B5F55]">{userLabel}</span>
            {onSignOut ? <Button tone="secondary" onClick={onSignOut}>Sign out</Button> : null}
          </div>
        </div>
        <div className="mx-auto mt-4 flex max-w-7xl flex-wrap items-center gap-3">
          <Field label="Workspace"><select data-testid="workspace-select" className={inputClass} value={selectedWorkspaceId} onChange={(event) => setSelectedWorkspaceId(event.target.value)}>{workspaces.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.role} · {item.kind}</option>)}</select></Field>
          <Field label="Brand"><select data-testid="brand-select" className={inputClass} value={selectedBrandId} onChange={(event) => setSelectedBrandId(event.target.value)}>{brands.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
          {workspace ? <span className="self-end rounded-full border border-[#E4D8C8] bg-[#F6EFE6] px-3 py-1 text-xs" data-testid="active-role">{workspace.role} · {workspace.kind === 'DEMO' ? 'SAMPLE DATA — NOT A REAL BRAND' : 'CUSTOMER'}</span> : null}
        </div>
        <nav className="mx-auto mt-4 flex max-w-7xl flex-wrap gap-2">
          {tabs.map((item) => <button key={item.id} data-testid={`tab-${item.id}`} onClick={() => setTab(item.id)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${tab === item.id ? 'bg-[#A8442A] text-white' : 'border border-[#E4D8C8] bg-[#FFFBF5] text-[#2C2621]'}`}>{item.label}</button>)}
        </nav>
      </header>
      <main className="mx-auto max-w-7xl space-y-4 px-6 py-6">
        {error ? <div data-testid="api-error" className="flex items-start justify-between gap-3 rounded-xl border border-[#E5C2BC] bg-[#F8E4E1] p-3 text-sm text-[#8C2D19]"><span>{error}</span><button className="underline" onClick={() => setError(null)}>Dismiss</button></div> : null}
        {toast ? <div data-testid="toast" className="rounded-xl border border-[#C6D4B4] bg-[#E3EAD8] p-3 text-sm text-[#263B1E]">{toast}</div> : null}
        {!workspace ? (
          <OverviewPanel workspace={({ id: '', name: '', slug: '', kind: 'CUSTOMER', role: 'OWNER' } as Workspace)} brand={null} setError={setError} notify={notify} workspaces={workspaces} brands={brands} selectedWorkspaceId={selectedWorkspaceId} selectedBrandId={selectedBrandId} onSelectWorkspace={setSelectedWorkspaceId} onSelectBrand={setSelectedBrandId} reloadBase={reloadBase} reloadBrands={reloadBrands} />
        ) : tab === 'overview' && panelProps ? (
          <OverviewPanel {...panelProps} workspaces={workspaces} brands={brands} selectedWorkspaceId={selectedWorkspaceId} selectedBrandId={selectedBrandId} onSelectWorkspace={setSelectedWorkspaceId} onSelectBrand={setSelectedBrandId} reloadBase={reloadBase} reloadBrands={reloadBrands} />
        ) : needsBrand && !brand ? (
          <Panel title="Select or create a brand" subtitle="A brand is required for this workspace area."><button className="underline" onClick={() => setTab('overview')}>Go to Overview & Memory</button></Panel>
        ) : tab === 'strategy' && panelProps ? <StrategyPanel {...panelProps} />
          : tab === 'analytics' && panelProps ? <AnalyticsPanel {...panelProps} />
          : tab === 'recommendations' && panelProps ? <RecommendationsPanel {...panelProps} />
          : tab === 'experiments' && panelProps ? <ExperimentsPanel {...panelProps} />
          : tab === 'approvals' && panelProps ? <ApprovalsPanel {...panelProps} />
          : tab === 'settings' && panelProps ? <SettingsPanel {...panelProps} reloadBase={reloadBase} onWorkspaceDeleted={() => setTab('overview')} />
          : null}
      </main>
    </div>
  );
}
