import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  Grid2X2,
  Heart,
  LogOut,
  Plus,
  Settings,
  TrendingUp,
} from 'lucide-react';
import { UserButton } from '@clerk/react';
import {
  SEED_ANALYSES,
  SEED_APPROVALS,
  SEED_BRANDS,
  SEED_BRAND_FACTS,
  SEED_BYOK_KEYS,
  SEED_CALENDAR_ENTRIES,
  SEED_CSV_IMPORTS,
  SEED_DRAFTS,
  SEED_EVIDENCE,
  SEED_EXPERIMENTS,
  SEED_FACT_PROPOSALS,
  SEED_KPI_BY_BRAND,
  SEED_MEMBERS,
  SEED_MEMORY_VERSIONS,
  SEED_RECOMMENDATIONS,
  SEED_RESERVATIONS,
  SEED_STRATEGIES,
  SEED_WORKSPACES,
} from './data/seed';
import {
  authenticateSession,
  canPerformWrite,
  clearInMemorySession,
  computeDeterministicHash,
  createIdempotencyKey,
} from './lib/api-client';
import type {
  AiProvider,
  AnalysisResult,
  ApprovalItem,
  AuthMethod,
  Brand,
  BrandFact,
  BrandFactProposal,
  BrandMemoryVersion,
  ByokCredential,
  CalendarEntry,
  Draft,
  CsvImport,
  EvidenceItem,
  Experiment,
  FactCategory,
  MemberRole,
  Recommendation,
  SessionState,
  StrategyVersion,
  UsageReservation,
  Workspace,
  WorkspaceKind,
  WorkspaceMember,
} from './types/zora';
import { AuthGateway } from './components/auth/AuthGateway';
import { OverviewScreen } from './components/screens/OverviewScreen';
import { BrandIntelligenceScreen } from './components/screens/BrandIntelligenceScreen';
import { StrategyStudioScreen } from './components/screens/StrategyStudioScreen';
import { AnalyticsScreen } from './components/screens/AnalyticsScreen';
import { RecommendationsScreen } from './components/screens/RecommendationsScreen';
import { ContentCalendarScreen } from './components/screens/ContentCalendarScreen';
import { DraftManagementScreen } from './components/screens/DraftManagementScreen';
import { SettingsScreen } from './components/screens/SettingsScreen';
import { EvidenceDrawer } from './components/overlays/EvidenceDrawer';
import { CsvImportModal } from './components/overlays/CsvImportModal';
import { RoleTag } from './components/ui/Badges';

type NavTab =
  | 'overview'
  | 'brand'
  | 'strategy'
  | 'analytics'
  | 'recommendations'
  | 'experiments'
  | 'approvals'
  | 'settings';

interface ClerkAuthState {
  enabled: boolean;
  isLoaded: boolean;
  isSignedIn: boolean;
  user: { id: string; email: string; fullName: string } | null;
  signOut: () => Promise<void>;
}

interface AppProps {
  clerkAuth?: ClerkAuthState;
}

export default function App({ clerkAuth }: AppProps = {}) {
  // In-memory session state only (never persisted to localStorage)
  const [session, setSession] = useState<SessionState | null>(null);
  const [activeRole, setActiveRole] = useState<MemberRole>('OWNER');
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  useEffect(() => {
    if (!clerkAuth?.enabled || !clerkAuth.isLoaded) return;

    if (!clerkAuth.isSignedIn || !clerkAuth.user) {
      if (session?.user.auth_method === 'CLERK') {
        clearInMemorySession();
        setSession(null);
      }
      return;
    }

    if (session?.user.auth_method === 'CLERK' && session.user.id === clerkAuth.user.id) {
      return;
    }

    let cancelled = false;
    void authenticateSession({
      email: clerkAuth.user.email,
      fullName: clerkAuth.user.fullName,
      method: 'CLERK',
      userId: clerkAuth.user.id,
    }).then((resolved) => {
      if (!cancelled) setSession(resolved);
    });

    return () => {
      cancelled = true;
    };
  }, [
    clerkAuth?.enabled,
    clerkAuth?.isLoaded,
    clerkAuth?.isSignedIn,
    clerkAuth?.user?.id,
    clerkAuth?.user?.email,
    clerkAuth?.user?.fullName,
    session?.user.auth_method,
    session?.user.id,
  ]);

  // Domain state
  const [workspaces, setWorkspaces] = useState<Workspace[]>(SEED_WORKSPACES);
  const [brands, setBrands] = useState<Brand[]>(SEED_BRANDS);
  const [members, setMembers] = useState<WorkspaceMember[]>(SEED_MEMBERS);
  const [facts, setFacts] = useState<BrandFact[]>(SEED_BRAND_FACTS);
  const [proposals, setProposals] = useState<BrandFactProposal[]>(SEED_FACT_PROPOSALS);
  const [memoryVersions, setMemoryVersions] =
    useState<BrandMemoryVersion[]>(SEED_MEMORY_VERSIONS);
  const [strategies, setStrategies] = useState<StrategyVersion[]>(SEED_STRATEGIES);
  const [calendarEntries, setCalendarEntries] = useState<CalendarEntry[]>(SEED_CALENDAR_ENTRIES);
  const [drafts, setDrafts] = useState<Draft[]>(SEED_DRAFTS);
  const [csvImports, setCsvImports] = useState<CsvImport[]>(SEED_CSV_IMPORTS);
  const [recommendations, setRecommendations] =
    useState<Recommendation[]>(SEED_RECOMMENDATIONS);
  const [experiments, setExperiments] = useState<Experiment[]>(SEED_EXPERIMENTS);
  const [approvals, setApprovals] = useState<ApprovalItem[]>(SEED_APPROVALS);
  const [byokKeys, setByokKeys] = useState<ByokCredential[]>(SEED_BYOK_KEYS);
  const [reservations, setReservations] =
    useState<UsageReservation[]>(SEED_RESERVATIONS);

  // Drawers & modals
  const [inspectedEvidence, setInspectedEvidence] = useState<EvidenceItem | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 4200);
  };

  const handleAuthenticate = async (params: {
    email: string;
    fullName: string;
    method: AuthMethod;
    role: MemberRole;
    workspaceId?: string;
    brandId?: string;
  }) => {
    const resolved = await authenticateSession(params);
    setSession(resolved);
    setActiveRole(params.role);
    setActiveTab('overview');
  };

  const handleSignOut = async () => {
    if (session?.user.auth_method === 'CLERK') {
      await clerkAuth?.signOut();
    }
    clearInMemorySession();
    setSession(null);
    setAccountMenuOpen(false);
  };

  const activeWorkspace = useMemo(
    () =>
      workspaces.find((w) => w.id === session?.active_workspace_id) ?? workspaces[0],
    [workspaces, session]
  );

  const workspaceBrands = useMemo(
    () => brands.filter((b) => b.workspace_id === activeWorkspace.id),
    [brands, activeWorkspace]
  );

  const activeBrand = useMemo(
    () =>
      brands.find((b) => b.id === session?.active_brand_id) ??
      workspaceBrands[0] ??
      brands[0],
    [brands, session, workspaceBrands]
  );

  const brandMemoryVersions = useMemo(
    () =>
      memoryVersions
        .filter((v) => v.brand_id === activeBrand.id)
        .sort((a, b) => b.version_number - a.version_number),
    [memoryVersions, activeBrand]
  );

  const latestMemoryVersion = brandMemoryVersions[0] ?? memoryVersions[0];

  const brandStrategies = useMemo(
    () =>
      strategies
        .filter((s) => s.brand_id === activeBrand.id)
        .sort((a, b) => b.version_number - a.version_number),
    [strategies, activeBrand]
  );

  const brandApprovals = useMemo(
    () => approvals.filter((a) => a.workspace_id === activeWorkspace.id),
    [approvals, activeWorkspace]
  );

  const pendingApprovalsCount = brandApprovals.filter((a) => a.status === 'PENDING').length;

  const brandProposals = proposals.filter((p) => p.brand_id === activeBrand.id);
  const pendingProposals = brandProposals.filter((p) => p.status === 'PENDING');
  const brandFacts = facts.filter((f) => f.brand_id === activeBrand.id);
  const brandCsvImports = csvImports.filter((c) => c.brand_id === activeBrand.id);
  const brandAnalyses = SEED_ANALYSES.filter((a) => a.brand_id === activeBrand.id);
  const brandEvidence = SEED_EVIDENCE.filter((e) => e.brand_id === activeBrand.id);
  const brandRecs = recommendations.filter((r) => r.brand_id === activeBrand.id);
  const brandExps = experiments.filter((e) => e.brand_id === activeBrand.id);
  const brandCalendarEntries = calendarEntries.filter((entry) => entry.brand_id === activeBrand.id);
  const brandDrafts = drafts.filter((draft) => draft.brand_id === activeBrand.id);
  const workspaceMembers = members.filter((m) => m.workspace_id === activeWorkspace.id);
  const workspaceByok = byokKeys.filter((k) => k.workspace_id === activeWorkspace.id);
  const workspaceReservations = reservations.filter(
    (r) => r.workspace_id === activeWorkspace.id
  );

  const workspaceWritable =
    activeWorkspace.status === 'ACTIVE' && canPerformWrite(activeRole);

  // Mutations (fenced by activeWorkspace.status === 'ACTIVE')
  const mintMemoryVersion = (
    newFact: BrandFact,
    source: BrandMemoryVersion['source'],
    note: string
  ) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    const nextNum = (latestMemoryVersion?.version_number ?? 0) + 1;
    const prevIds = latestMemoryVersion?.fact_ids ?? [];
    const nextIds = [...prevIds, newFact.id];
    const newVersion: BrandMemoryVersion = {
      id: createIdempotencyKey('bmv'),
      workspace_id: activeWorkspace.id,
      brand_id: activeBrand.id,
      version_number: nextNum,
      source,
      snapshot_hash: computeDeterministicHash(`${activeBrand.id}_${nextNum}_${nextIds.join(',')}`),
      fact_count: nextIds.length,
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      summary_note: note,
      fact_ids: nextIds,
    };
    setMemoryVersions((prev) => [newVersion, ...prev]);
    showToast(`Saved Brand Memory v${nextNum}`);
  };

  const handleConfirmProposal = (proposalId: string) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    const prop = proposals.find((p) => p.id === proposalId);
    if (!prop || prop.status !== 'PENDING') return;
    const nextVersion = (latestMemoryVersion?.version_number ?? 0) + 1;
    const newFact: BrandFact = {
      id: createIdempotencyKey('bf'),
      workspace_id: activeWorkspace.id,
      brand_id: activeBrand.id,
      category: prop.category,
      fact_key: prop.fact_key,
      statement: prop.proposed_statement,
      provenance: 'AI_PROPOSAL',
      verification_status: 'CONFIRMED',
      supersedes_fact_id: null,
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      version_introduced: nextVersion,
    };
    setFacts((prev) => [...prev, newFact]);
    setProposals((prev) =>
      prev.map((p) =>
        p.id === proposalId
          ? {
              ...p,
              status: 'CONFIRMED',
              confirmed_fact_id: newFact.id,
              decided_by: session?.user.full_name ?? 'Maya Lin',
              decided_at: new Date().toISOString(),
              audit_note: `Confirmed into Memory v${nextVersion}`,
            }
          : p
      )
    );
    mintMemoryVersion(newFact, 'CONFIRMED_AI_PROPOSAL', 'Confirmed AI fact proposal');
  };

  const handleRejectProposal = (proposalId: string, auditNote: string) => {
    setProposals((prev) =>
      prev.map((p) =>
        p.id === proposalId && p.status === 'PENDING'
          ? {
              ...p,
              status: 'REJECTED',
              decided_by: session?.user.full_name ?? 'Maya Lin',
              decided_at: new Date().toISOString(),
              audit_note: auditNote,
            }
          : p
      )
    );
    showToast('Proposal rejected and audited.');
  };

  const handleAddFact = (category: FactCategory, factKey: string, statement: string) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    const nextVersion = (latestMemoryVersion?.version_number ?? 0) + 1;
    const newFact: BrandFact = {
      id: createIdempotencyKey('bf'),
      workspace_id: activeWorkspace.id,
      brand_id: activeBrand.id,
      category,
      fact_key: factKey,
      statement,
      provenance: 'USER_EDIT',
      verification_status: 'CONFIRMED',
      supersedes_fact_id: null,
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      version_introduced: nextVersion,
    };
    setFacts((prev) => [...prev, newFact]);
    mintMemoryVersion(newFact, 'USER_EDIT', `Manual fact addition: ${factKey}`);
  };

  const handleEditFact = (factId: string, updatedStatement: string) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    const existing = facts.find((f) => f.id === factId);
    if (!existing) return;
    const nextVersion = (latestMemoryVersion?.version_number ?? 0) + 1;
    const revisedFact: BrandFact = {
      id: createIdempotencyKey('bf'),
      workspace_id: activeWorkspace.id,
      brand_id: activeBrand.id,
      category: existing.category,
      fact_key: existing.fact_key,
      statement: updatedStatement,
      provenance: 'USER_EDIT',
      verification_status: 'CONFIRMED',
      supersedes_fact_id: existing.id,
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      version_introduced: nextVersion,
    };
    const prevIds = latestMemoryVersion?.fact_ids ?? [];
    const nextIds = prevIds.map((id) => (id === factId ? revisedFact.id : id));
    const newVersion: BrandMemoryVersion = {
      id: createIdempotencyKey('bmv'),
      workspace_id: activeWorkspace.id,
      brand_id: activeBrand.id,
      version_number: nextVersion,
      source: 'USER_EDIT',
      snapshot_hash: computeDeterministicHash(`${activeBrand.id}_${nextVersion}_${nextIds.join(',')}`),
      fact_count: nextIds.length,
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      summary_note: `Updated ${existing.fact_key}`,
      fact_ids: nextIds,
    };
    setFacts((prev) => [
      ...prev.map((f) =>
        f.id === factId ? { ...f, verification_status: 'SUPERSEDED' as const } : f
      ),
      revisedFact,
    ]);
    setMemoryVersions((prev) => [newVersion, ...prev]);
    showToast(`Updated fact and saved Memory v${nextVersion}`);
  };

  const handleGenerateStrategyComplete = (params: {
    isMock: boolean;
    providerLabel: string;
    modelName: string;
    objectivePrompt: string;
    runId: string;
  }) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    const latestStrat = brandStrategies[0];
    const nextNum = (latestStrat?.version_number ?? 0) + 1;
    const label = `Plan Draft (v${nextNum})`;
    const newStrategy: StrategyVersion = {
      id: createIdempotencyKey('strat'),
      strategy_id: latestStrat?.strategy_id ?? createIdempotencyKey('strat_group'),
      workspace_id: activeWorkspace.id,
      brand_id: activeBrand.id,
      version_label: label,
      version_number: nextNum,
      status: 'DRAFT',
      brand_memory_version_id: latestMemoryVersion.id,
      brand_memory_version_label: `Memory v${latestMemoryVersion.version_number}`,
      ai_run_id: params.runId,
      model_provider: params.providerLabel,
      model_name: params.modelName,
      prompt_hash: computeDeterministicHash(params.objectivePrompt),
      canonical_payload_hash: computeDeterministicHash(`${label}_${params.runId}`),
      is_mock_output: params.isMock,
      objective: params.objectivePrompt,
      positioning_note:
        'Grounded in your verified Brand Profile; requires approval before adoption.',
      pillars: latestStrat?.pillars ?? [
        {
          title: 'Evidence-Led Educational Series',
          cadence: '2x weekly',
          channel_mix: 'Instagram Carousel',
          evidence_anchor: 'ev_carousel_saves',
        },
      ],
      guardrails: latestStrat?.guardrails ?? [
        'Hold format causal claims until planned-slot experiments conclude.',
      ],
      created_at: new Date().toISOString(),
      created_by_user_id: session?.user.id ?? 'usr_maya',
      created_by_name: session?.user.full_name ?? 'Maya Lin',
    };

    setStrategies((prev) => [newStrategy, ...prev]);
    setReservations((prev) => [
      {
        id: createIdempotencyKey('res'),
        workspace_id: activeWorkspace.id,
        run_id: params.runId,
        provider: params.providerLabel,
        model: params.modelName,
        mode: params.isMock ? 'MOCK' : 'BYOK',
        reserved_input_tokens: params.isMock ? 0 : 3200,
        reserved_output_tokens: params.isMock ? 0 : 1600,
        reserved_requests: 1,
        actual_input_tokens: params.isMock ? 0 : 2840,
        actual_output_tokens: params.isMock ? 0 : 1350,
        actual_requests: 1,
        estimated_cost_display: params.isMock ? '$0.00 (MOCK OUTPUT)' : '~$0.02 (display only)',
        status: 'SETTLED',
        created_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
        settled_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
      },
      ...prev,
    ]);
    showToast(`Created ${label}`);
  };

  const handleRecordUnknownOutcome = (params: {
    runId: string;
    providerLabel: string;
    modelName: string;
  }) => {
    setReservations((prev) => [
      {
        id: createIdempotencyKey('res'),
        workspace_id: activeWorkspace.id,
        run_id: params.runId,
        provider: params.providerLabel,
        model: params.modelName,
        mode: 'BYOK',
        reserved_input_tokens: 3200,
        reserved_output_tokens: 1600,
        reserved_requests: 1,
        actual_input_tokens: null,
        actual_output_tokens: null,
        actual_requests: null,
        estimated_cost_display: 'PROVIDER_OUTCOME_UNKNOWN',
        status: 'OUTCOME_UNKNOWN',
        created_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
        settled_at: null,
      },
      ...prev,
    ]);
    showToast('AI run failed closed (PROVIDER_OUTCOME_UNKNOWN); reservation retained.');
  };

  const handleSubmitStrategyForApproval = (strategyId: string) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    const target = strategies.find((s) => s.id === strategyId);
    if (!target) return;
    setStrategies((prev) =>
      prev.map((s) => (s.id === strategyId ? { ...s, status: 'PENDING_APPROVAL' } : s))
    );
    const newApproval: ApprovalItem = {
      id: createIdempotencyKey('apr'),
      workspace_id: activeWorkspace.id,
      brand_id: activeBrand.id,
      subject_type: 'STRATEGY_VERSION',
      subject_id: target.id,
      subject_title: target.version_label,
      subject_version: `v${target.version_number}`,
      payload_hash: target.canonical_payload_hash,
      requested_by_user_id: session?.user.id ?? 'usr_maya',
      requested_by_name: session?.user.full_name ?? 'Maya Lin',
      is_low_risk: true,
      status: 'PENDING',
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 14 * 86400 * 1000).toISOString(),
      audit_trail: [
        {
          id: createIdempotencyKey('aud'),
          action: 'SUBMITTED',
          actor_name: session?.user.full_name ?? 'Maya Lin',
          actor_role: activeRole,
          note: 'Submitted DRAFT strategy version for approval.',
          timestamp: new Date().toISOString(),
        },
      ],
    };
    setApprovals((prev) => [newApproval, ...prev]);
    showToast(`Submitted ${target.version_label} to Approvals Inbox`);
  };

  const handleCloneStrategyDraft = (source: StrategyVersion) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    const nextNum = (brandStrategies[0]?.version_number ?? source.version_number) + 1;
    const label = `Plan Draft (v${nextNum})`;
    const clone: StrategyVersion = {
      ...source,
      id: createIdempotencyKey('strat'),
      version_label: label,
      version_number: nextNum,
      status: 'DRAFT',
      brand_memory_version_id: latestMemoryVersion.id,
      brand_memory_version_label: `Memory v${latestMemoryVersion.version_number}`,
      canonical_payload_hash: computeDeterministicHash(`${source.id}_clone_${nextNum}`),
      created_at: new Date().toISOString(),
      approved_at: null,
      rejected_at: null,
      superseded_at: null,
      created_by_user_id: session?.user.id ?? 'usr_maya',
      created_by_name: session?.user.full_name ?? 'Maya Lin',
    };
    setStrategies((prev) => [clone, ...prev]);
    showToast(`Created ${label} from ${source.version_label}`);
  };

  const handleSaveStrategyToDraftLibrary = (source: StrategyVersion) => {
    if (!workspaceWritable) return;
    const existing = drafts.find((draft) => draft.source_strategy_id === source.id && draft.brand_id === activeBrand.id);
    if (existing) {
      showToast(`“${source.version_label}” is already in Draft Management.`);
      return;
    }
    const pillar = source.pillars[0];
    const now = new Date().toISOString();
    setDrafts((prev) => [...prev, {
      id: createIdempotencyKey('draft'),
      workspace_id: activeWorkspace.id,
      brand_id: activeBrand.id,
      title: source.version_label,
      hook: source.objective,
      caption: `${source.objective}\n\n${source.positioning_note}`,
      cta: 'Save this plan and turn one idea into a post.',
      hashtags: '#contentstrategy #brandvoice',
      platform: pillar?.channel_mix.includes('LinkedIn') ? 'LinkedIn' : 'Instagram',
      format: pillar?.channel_mix.includes('Reel') ? 'Reel' : pillar?.channel_mix.includes('Text') ? 'Founder Text' : 'Carousel',
      pillar: pillar?.title ?? 'General Content',
      internal_notes: 'Imported from AI Content Studio. Review before scheduling.',
      status: 'DRAFT',
      is_favorite: false,
      folder: 'AI Studio imports',
      tags: ['ai-generated', 'needs-edit'],
      campaign: source.version_label,
      source_strategy_id: source.id,
      calendar_entry_id: null,
      created_at: now,
      updated_at: now,
    }]);
    showToast(`Saved “${source.version_label}” to Draft Management.`);
  };

  const handleGenerateRecommendation = (params: {
    analysis: AnalysisResult;
    isMock: boolean;
    providerLabel: string;
    modelName: string;
  }) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    const { analysis } = params;
    const isInsufficient = analysis.confidence_label === 'INSUFFICIENT';
    const linkedEvidence = brandEvidence.find(
      (e) => e.analysis_result_id === analysis.id
    );

    const lockedFinding = isInsufficient
      ? `In the eligible matured-post cohort, ${analysis.group_a.label} held ${analysis.group_a.eligible_n} posts against the ${analysis.group_a.required_n}-post minimum gate; ${analysis.exclusions.too_new} TOO_NEW, ${analysis.exclusions.age_unknown} AGE_UNKNOWN, and ${analysis.exclusions.window_unknown} WINDOW_UNKNOWN posts were excluded (INSUFFICIENT confidence).`
      : `In the eligible matured-post cohort, median observed engagement was ${analysis.group_a.median_engagement_pct.toFixed(2)}% for ${analysis.group_a.label} and ${analysis.group_b.median_engagement_pct.toFixed(2)}% for ${analysis.group_b.label}; ${analysis.group_a.eligible_n} and ${analysis.group_b.eligible_n} posts were included (Hodges-Lehmann shift +${analysis.hodges_lehmann_shift_pct?.toFixed(2)} pp, LOW confidence).`;

    const runId = createIdempotencyKey('run_rec');
    const newRec: Recommendation = {
      id: createIdempotencyKey('rec'),
      workspace_id: activeWorkspace.id,
      brand_id: activeBrand.id,
      ai_run_id: runId,
      strategy_version_id: brandStrategies[0]?.id ?? null,
      title: isInsufficient
        ? `Collect additional mature posts for ${analysis.group_a.label}`
        : `Plan controlled test around ${analysis.group_a.label}`,
      locked_deterministic_finding: lockedFinding,
      template_source: 'DETERMINISTIC · NESTJS TEMPLATE',
      evidence_links: linkedEvidence
        ? [{ evidence_id: linkedEvidence.id, role: isInsufficient ? 'QUALIFIES' : 'SUPPORTS' }]
        : [],
      ai_hypothesis: isInsufficient
        ? 'Waiting until pending posts reach 30 complete days and importing complete metadata will allow an exploratory comparison.'
        : 'Testing this content format in planned experiment slots will clarify whether observed engagement patterns persist under balanced scheduling.',
      ai_rationale: isInsufficient
        ? 'Current cohort counts sit below the required threshold, so descriptive monitoring continues without format changes.'
        : 'Historical posts reflect observational scheduling; pre-assigned experiment slots address timing and topic variation.',
      suggested_action: isInsufficient
        ? 'Export updated CSV metrics once pending posts mature and confirm any pending pillar tags.'
        : 'Create a planned-slot experiment draft in Experiments with pre-declared guardrail metrics.',
      confidence_label: analysis.confidence_label,
      confidence_method_version: 'exploratory-location-shift-v1',
      limitations: [
        'Observational summary only; no causal impact claimed.',
        analysis.follower_confounder_note,
      ],
      model_provider: params.providerLabel,
      model_name: params.modelName,
      prompt_hash: computeDeterministicHash(`${analysis.id}_${runId}`),
      is_mock_output: params.isMock,
      status: 'PROPOSED',
      created_by_user_id: session?.user.id ?? 'usr_maya',
      created_at: new Date().toISOString(),
    };

    setRecommendations((prev) => [newRec, ...prev]);
    setReservations((prev) => [
      {
        id: createIdempotencyKey('res'),
        workspace_id: activeWorkspace.id,
        run_id: runId,
        provider: params.providerLabel,
        model: params.modelName,
        mode: params.isMock ? 'MOCK' : 'BYOK',
        reserved_input_tokens: params.isMock ? 0 : 1800,
        reserved_output_tokens: params.isMock ? 0 : 700,
        reserved_requests: 1,
        actual_input_tokens: params.isMock ? 0 : 1490,
        actual_output_tokens: params.isMock ? 0 : 580,
        actual_requests: 1,
        estimated_cost_display: params.isMock ? '$0.00 (MOCK OUTPUT)' : '~$0.01 (display only)',
        status: 'SETTLED',
        created_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
        settled_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
      },
      ...prev,
    ]);
    showToast('Generated recommendation proposal with locked deterministic finding.');
  };

  const handleSubmitRecForApproval = (recId: string) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    const target = recommendations.find((r) => r.id === recId);
    if (!target) return;
    setRecommendations((prev) =>
      prev.map((r) => (r.id === recId ? { ...r, status: 'PENDING_APPROVAL' } : r))
    );
    setApprovals((prev) => [
      {
        id: createIdempotencyKey('apr'),
        workspace_id: activeWorkspace.id,
        brand_id: activeBrand.id,
        subject_type: 'RECOMMENDATION',
        subject_id: target.id,
        subject_title: target.title,
        subject_version: 'v1',
        payload_hash: computeDeterministicHash(target.id + target.locked_deterministic_finding),
        requested_by_user_id: session?.user.id ?? 'usr_maya',
        requested_by_name: session?.user.full_name ?? 'Maya Lin',
        is_low_risk: true,
        status: 'PENDING',
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 14 * 86400 * 1000).toISOString(),
        audit_trail: [
          {
            id: createIdempotencyKey('aud'),
            action: 'SUBMITTED',
            actor_name: session?.user.full_name ?? 'Maya Lin',
            actor_role: activeRole,
            note: 'Submitted recommendation for governance review.',
            timestamp: new Date().toISOString(),
          },
        ],
      },
      ...prev,
    ]);
    showToast('Recommendation submitted to Approvals Inbox.');
  };

  const handleCreateExperiment = (params: {
    title: string;
    hypothesis: string;
    primaryMetric: string;
    guardrailMetrics: string[];
    baselineRatePct: number | null;
    mdeRelativePct: number;
    weeklyCadence: number;
    requiredNPerArm: number | null;
    estimatedWeeks: number | null;
    designStatus: Experiment['design_status'];
    designNote: string;
  }) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    const newExp: Experiment = {
      id: createIdempotencyKey('exp'),
      workspace_id: activeWorkspace.id,
      brand_id: activeBrand.id,
      recommendation_id: null,
      title: params.title,
      hypothesis: params.hypothesis,
      primary_metric: params.primaryMetric,
      guardrail_metrics: params.guardrailMetrics,
      baseline_data_reference: brandCsvImports[0]?.id ?? 'manual-baseline',
      baseline_rate_pct: params.baselineRatePct,
      mde_relative_pct: params.mdeRelativePct,
      alpha: 0.05,
      power: 0.8,
      weekly_cadence: params.weeklyCadence,
      required_n_per_arm: params.requiredNPerArm,
      estimated_weeks: params.estimatedWeeks,
      sample_size_method_version: 'two-proportion-z-v2',
      randomization_method_seed: `block-rand-${Math.floor(1000 + Math.random() * 9000)}`,
      observation_window: '30 days post-publication per slot',
      analysis_code_version: 'analytics-ts@1.0.0',
      design_status: params.designStatus,
      design_note: params.designNote,
      status: 'DRAFT',
      conclusion: null,
      created_by_user_id: session?.user.id ?? 'usr_maya',
      planned_slots: [1, 2, 3, 4].map((num) => ({
        id: createIdempotencyKey('slot'),
        slot_number: num,
        scheduled_window: `Week ${Math.ceil(num / 2)} · Planned Slot ${num}`,
        channel: 'Instagram',
        format: 'Carousel',
        assigned_variant: num % 2 === 1 ? 'Variant A (Treatment)' : 'Variant B (Control)',
        bound_post_id: null,
        observed_engagement_pct: null,
        maturity_status: 'UNBOUND',
      })),
    };
    setExperiments((prev) => [newExp, ...prev]);
    showToast(`Created experiment draft ${params.title}`);
  };

  const handleSubmitExperiment = (experimentId: string) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    const target = experiments.find((e) => e.id === experimentId);
    if (!target) return;
    setExperiments((prev) =>
      prev.map((e) => (e.id === experimentId ? { ...e, status: 'PENDING_APPROVAL' } : e))
    );
    setApprovals((prev) => [
      {
        id: createIdempotencyKey('apr'),
        workspace_id: activeWorkspace.id,
        brand_id: activeBrand.id,
        subject_type: 'EXPERIMENT',
        subject_id: target.id,
        subject_title: target.title,
        subject_version: 'v1',
        payload_hash: computeDeterministicHash(`${target.id}|${target.hypothesis}|${target.primary_metric}`),
        requested_by_user_id: session?.user.id ?? 'usr_maya',
        requested_by_name: session?.user.full_name ?? 'Maya Lin',
        is_low_risk: false,
        status: 'PENDING',
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 14 * 86400 * 1000).toISOString(),
        audit_trail: [
          {
            id: createIdempotencyKey('aud'),
            action: 'SUBMITTED',
            actor_name: session?.user.full_name ?? 'Maya Lin',
            actor_role: activeRole,
            note: 'Submitted experiment design and planned slots for OWNER/ADMIN approval.',
            timestamp: new Date().toISOString(),
          },
        ],
      },
      ...prev,
    ]);
    showToast(`Submitted ${target.title} to Approvals Inbox`);
  };

  const handleApprovalDecision = (
    approvalId: string,
    decision: 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED',
    note: string
  ) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    const item = approvals.find((a) => a.id === approvalId);
    if (!item || item.status !== 'PENDING') return;

    const decidedAt = new Date().toISOString();
    setApprovals((prev) =>
      prev.map((a) =>
        a.id === approvalId
          ? {
              ...a,
              status: decision,
              decided_at: decidedAt,
              audit_trail: [
                ...a.audit_trail,
                {
                  id: createIdempotencyKey('aud'),
                  action: decision,
                  actor_name: session?.user.full_name ?? 'Maya Lin',
                  actor_role: activeRole,
                  note,
                  timestamp: decidedAt,
                },
              ],
            }
          : a
      )
    );

    if (item.subject_type === 'STRATEGY_VERSION') {
      if (decision === 'APPROVED') {
        setStrategies((prev) =>
          prev.map((s) => {
            if (s.id === item.subject_id) return { ...s, status: 'APPROVED', approved_at: decidedAt };
            if (s.brand_id === item.brand_id && s.status === 'APPROVED') {
              return { ...s, status: 'SUPERSEDED', superseded_at: decidedAt };
            }
            return s;
          })
        );
      } else if (decision === 'REJECTED') {
        setStrategies((prev) =>
          prev.map((s) =>
            s.id === item.subject_id ? { ...s, status: 'REJECTED', rejected_at: decidedAt } : s
          )
        );
      } else if (decision === 'CHANGES_REQUESTED') {
        const source = strategies.find((s) => s.id === item.subject_id);
        if (source) handleCloneStrategyDraft(source);
      }
    } else if (item.subject_type === 'RECOMMENDATION') {
      setRecommendations((prev) =>
        prev.map((r) =>
          r.id === item.subject_id
            ? {
                ...r,
                status:
                  decision === 'APPROVED'
                    ? 'APPROVED'
                    : decision === 'REJECTED'
                      ? 'REJECTED'
                      : 'PROPOSED',
              }
            : r
        )
      );
    } else if (item.subject_type === 'EXPERIMENT') {
      setExperiments((prev) =>
        prev.map((e) =>
          e.id === item.subject_id
            ? {
                ...e,
                status:
                  decision === 'APPROVED'
                    ? 'APPROVED'
                    : decision === 'REJECTED'
                      ? 'CANCELLED'
                      : 'DRAFT',
              }
            : e
        )
      );
    }

    showToast(`Recorded ${decision} for ${item.subject_title}`);
  };

  const handleCompleteCsvImport = (newImport: CsvImport, archiveExisting: boolean) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    setCsvImports((prev) => {
      const updated = archiveExisting
        ? prev.map((imp) =>
            imp.brand_id === newImport.brand_id && imp.status === 'CONFIRMED'
              ? { ...imp, status: 'ARCHIVED' as const }
              : imp
          )
        : prev;
      return [newImport, ...updated];
    });
    showToast(
      `Confirmed ${newImport.filename} (${newImport.mature_count} mature, ${newImport.too_new_count} TOO_NEW)`
    );
  };

  const handleArchiveImport = (importId: string) => {
    setCsvImports((prev) =>
      prev.map((imp) => (imp.id === importId ? { ...imp, status: 'ARCHIVED' } : imp))
    );
    showToast('CSV import archived; ready for corrected mapping re-import.');
  };

  const handleDecidePostTag = (
    importId: string,
    dedupKey: string,
    decision: 'CONFIRMED' | 'REJECTED'
  ) => {
    setCsvImports((prev) =>
      prev.map((imp) => {
        if (imp.id !== importId) return imp;
        const nextRows = imp.rows.map((r) =>
          r.dedup_key === dedupKey
            ? {
                ...r,
                pillar_review_status: decision,
                classification_status:
                  decision === 'CONFIRMED'
                    ? ('HUMAN_CONFIRMED' as const)
                    : ('UNCLASSIFIED' as const),
              }
            : r
        );
        return {
          ...imp,
          unconfirmed_tag_count: nextRows.filter((r) => r.pillar_review_status === 'PENDING')
            .length,
          rows: nextRows,
        };
      })
    );
    showToast(`Post pillar tag ${decision.toLowerCase()}.`);
  };

  const handleBindExperimentSlot = (
    experimentId: string,
    slotId: string,
    postId: string
  ) => {
    const matchedPost = brandCsvImports
      .flatMap((imp) => imp.rows)
      .find((r) => r.post_id === postId);

    setExperiments((prev) =>
      prev.map((exp) =>
        exp.id === experimentId
          ? {
              ...exp,
              planned_slots: exp.planned_slots.map((slot) =>
                slot.id === slotId
                  ? {
                      ...slot,
                      bound_post_id: postId,
                      observed_engagement_pct: matchedPost?.engagement_rate ?? null,
                      maturity_status:
                        matchedPost?.eligibility === 'MATURE' ? 'MATURE' : 'TOO_NEW',
                    }
                  : slot
              ),
            }
          : exp
      )
    );
    showToast(`Bound ${postId} to planned experiment slot.`);
  };

  const handleSwitchWorkspace = (workspaceId: string) => {
    const targetBrand =
      brands.find((b) => b.workspace_id === workspaceId) ?? brands[0];
    setSession((prev) =>
      prev
        ? {
            ...prev,
            active_workspace_id: workspaceId,
            active_brand_id: targetBrand.id,
          }
        : null
    );
    setAccountMenuOpen(false);
    setActiveTab('overview');
  };

  const handleCreateWorkspace = (name: string, kind: WorkspaceKind) => {
    const wsId = createIdempotencyKey('ws');
    const brId = createIdempotencyKey('brand');
    const memId = createIdempotencyKey('bmv');
    const factId = createIdempotencyKey('bf');

    const newWs: Workspace = {
      id: wsId,
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      kind,
      ai_enabled: false,
      status: 'ACTIVE',
      write_generation: 1,
      member_count: 1,
      daily_token_limit: 50000,
      monthly_token_limit: 500000,
      daily_request_limit: 25,
    };
    const newBrand: Brand = {
      id: brId,
      workspace_id: wsId,
      name: `${name} Primary`,
      industry: 'Social Brand',
      description: 'Initial brand profile created in workspace.',
      timezone: 'Asia/Kolkata',
      primary_language: 'en',
      status: 'ACTIVE',
      primary_channels: ['Instagram', 'LinkedIn'],
      health_breakdown: { identity: 50, audience: 40, pillars: 40 },
    };
    const initialFact: BrandFact = {
      id: factId,
      workspace_id: wsId,
      brand_id: brId,
      category: 'IDENTITY',
      fact_key: 'initial_brand_profile',
      statement: `Initial brand profile for ${name}.`,
      provenance: 'USER_PROFILE',
      verification_status: 'CONFIRMED',
      supersedes_fact_id: null,
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      version_introduced: 1,
    };
    const initialMemory: BrandMemoryVersion = {
      id: memId,
      workspace_id: wsId,
      brand_id: brId,
      version_number: 1,
      source: 'USER_PROFILE',
      snapshot_hash: computeDeterministicHash(`${brId}_v1_${factId}`),
      fact_count: 1,
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      summary_note: 'Initial Memory v1 created by NestJS from brand profile.',
      fact_ids: [factId],
    };

    setWorkspaces((prev) => [...prev, newWs]);
    setBrands((prev) => [...prev, newBrand]);
    setMembers((prev) => [
      ...prev,
      {
        id: createIdempotencyKey('mem'),
        workspace_id: wsId,
        user_id: session?.user.id ?? 'usr_maya',
        full_name: session?.user.full_name ?? 'Maya Lin',
        email: session?.user.email ?? 'maya@vespera.co',
        role: 'OWNER',
        status: 'ACTIVE',
        joined_at: new Date().toISOString().slice(0, 10),
        is_active_user: true,
      },
    ]);
    setFacts((prev) => [...prev, initialFact]);
    setMemoryVersions((prev) => [initialMemory, ...prev]);
    setSession((prev) =>
      prev ? { ...prev, active_workspace_id: wsId, active_brand_id: brId } : null
    );
    showToast(`Created ${kind} workspace "${name}" with Memory v1`);
  };

  const handleCreateBrand = (params: {
    name: string;
    industry: string;
    description: string;
    timezone: string;
  }) => {
    if (activeWorkspace.status !== 'ACTIVE') return;
    const brId = createIdempotencyKey('brand');
    const factId = createIdempotencyKey('bf');
    const newBrand: Brand = {
      id: brId,
      workspace_id: activeWorkspace.id,
      name: params.name,
      industry: params.industry,
      description: params.description,
      timezone: params.timezone,
      primary_language: 'en',
      status: 'ACTIVE',
      primary_channels: ['Instagram', 'LinkedIn'],
      health_breakdown: { identity: 60, audience: 45, pillars: 45 },
    };
    const initialFact: BrandFact = {
      id: factId,
      workspace_id: activeWorkspace.id,
      brand_id: brId,
      category: 'IDENTITY',
      fact_key: 'initial_brand_profile',
      statement: params.description,
      provenance: 'USER_PROFILE',
      verification_status: 'CONFIRMED',
      supersedes_fact_id: null,
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      version_introduced: 1,
    };
    const initialMemory: BrandMemoryVersion = {
      id: createIdempotencyKey('bmv'),
      workspace_id: activeWorkspace.id,
      brand_id: brId,
      version_number: 1,
      source: 'USER_PROFILE',
      snapshot_hash: computeDeterministicHash(`${brId}_v1_${factId}`),
      fact_count: 1,
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      summary_note: 'Initial Memory v1 from brand profile.',
      fact_ids: [factId],
    };

    setBrands((prev) => [...prev, newBrand]);
    setFacts((prev) => [...prev, initialFact]);
    setMemoryVersions((prev) => [initialMemory, ...prev]);
    setSession((prev) => (prev ? { ...prev, active_brand_id: brId } : null));
    showToast(`Created brand "${params.name}" with Memory v1`);
  };

  const handleArchiveBrand = (brandId: string) => {
    setBrands((prev) =>
      prev.map((b) => (b.id === brandId ? { ...b, status: 'ARCHIVED' } : b))
    );
    showToast('Brand archived.');
  };

  type CalendarEntryInput = Omit<CalendarEntry, 'id' | 'created_at' | 'updated_at'>;
  type DraftInput = Omit<Draft, 'id' | 'created_at' | 'updated_at'>;

  const draftStatusFromCalendar = (status: CalendarEntry['status']): Draft['status'] =>
    status === 'PLANNED' ? 'PLANNED' : status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT';

  const handleCreateCalendarEntry = (params: CalendarEntryInput) => {
    if (!workspaceWritable) return;
    const now = new Date().toISOString();
    const draftId = params.draft_id ?? createIdempotencyKey('draft');
    const calendarId = createIdempotencyKey('cal');
    const linkedDraft = drafts.find((draft) => draft.id === params.draft_id);
    if (!linkedDraft) {
      setDrafts((prev) => [
        ...prev,
        {
          id: draftId,
          workspace_id: params.workspace_id,
          brand_id: params.brand_id,
          title: params.title,
          hook: params.title,
          caption: params.caption,
          cta: '',
          hashtags: params.hashtags,
          platform: params.platform,
          format: params.format,
          pillar: params.pillar,
          internal_notes: params.internal_notes,
          status: draftStatusFromCalendar(params.status),
          is_favorite: false,
          folder: 'Calendar queue',
          tags: [],
          campaign: '',
          source_strategy_id: params.source_strategy_id,
          calendar_entry_id: calendarId,
          created_at: now,
          updated_at: now,
        },
      ]);
    }
    const entry: CalendarEntry = {
      ...params,
      draft_id: draftId,
      id: calendarId,
      workspace_id: activeWorkspace.id,
      created_at: now,
      updated_at: now,
    };
    setCalendarEntries((prev) => [...prev, entry]);
    setSession((prev) => (prev ? { ...prev, active_brand_id: entry.brand_id } : prev));
    showToast(`${entry.status === 'PLANNED' ? 'Planned' : 'Saved'} “${entry.title}” to the calendar.`);
  };

  const handleUpdateCalendarEntry = (
    entryId: string,
    patch: Partial<CalendarEntryInput>
  ) => {
    if (!workspaceWritable) return;
    setCalendarEntries((prev) =>
      prev.map((entry) =>
        entry.id === entryId
          ? { ...entry, ...patch, updated_at: new Date().toISOString() }
          : entry
      )
    );
    const entry = calendarEntries.find((item) => item.id === entryId);
    if (entry?.draft_id) {
      const draftPatch: Partial<DraftInput> = {};
      if (patch.title !== undefined) draftPatch.title = patch.title;
      if (patch.caption !== undefined) draftPatch.caption = patch.caption;
      if (patch.hashtags !== undefined) draftPatch.hashtags = patch.hashtags;
      if (patch.platform !== undefined) draftPatch.platform = patch.platform;
      if (patch.format !== undefined) draftPatch.format = patch.format;
      if (patch.pillar !== undefined) draftPatch.pillar = patch.pillar;
      if (patch.internal_notes !== undefined) draftPatch.internal_notes = patch.internal_notes;
      if (patch.status !== undefined) draftPatch.status = draftStatusFromCalendar(patch.status);
      setDrafts((prev) => prev.map((draft) => draft.id === entry.draft_id ? { ...draft, ...draftPatch, updated_at: new Date().toISOString() } : draft));
    }
    showToast('Calendar content updated.');
  };

  const handleDeleteCalendarEntry = (entryId: string) => {
    if (!workspaceWritable) return;
    setCalendarEntries((prev) => prev.filter((entry) => entry.id !== entryId));
    setDrafts((prev) => prev.map((draft) => draft.calendar_entry_id === entryId ? { ...draft, calendar_entry_id: null, status: 'READY', updated_at: new Date().toISOString() } : draft));
    showToast('Calendar content deleted.');
  };

  const handleDuplicateCalendarEntry = (entryId: string) => {
    if (!workspaceWritable) return;
    const source = calendarEntries.find((entry) => entry.id === entryId);
    if (!source) return;
    const now = new Date().toISOString();
    const calendarId = createIdempotencyKey('cal');
    const draftId = createIdempotencyKey('draft');
    setDrafts((prev) => [...prev, {
      id: draftId,
      workspace_id: source.workspace_id,
      brand_id: source.brand_id,
      title: `${source.title} (copy)`,
      hook: source.title,
      caption: source.caption,
      cta: '',
      hashtags: source.hashtags,
      platform: source.platform,
      format: source.format,
      pillar: source.pillar,
      internal_notes: source.internal_notes,
      status: 'DRAFT',
      is_favorite: false,
      folder: 'Calendar queue',
      tags: [],
      campaign: '',
      source_strategy_id: source.source_strategy_id,
      calendar_entry_id: calendarId,
      created_at: now,
      updated_at: now,
    }]);
    setCalendarEntries((prev) => [
      ...prev,
      {
        ...source,
        id: calendarId,
        draft_id: draftId,
        title: `${source.title} (copy)`,
        status: 'DRAFT',
        created_at: now,
        updated_at: now,
      },
    ]);
    showToast('Duplicated as a new draft.');
  };

  const handleCreateDraft = (params: DraftInput): string | void => {
    if (!workspaceWritable) return undefined;
    const now = new Date().toISOString();
    const draftId = createIdempotencyKey('draft');
    setDrafts((prev) => [...prev, { ...params, id: draftId, created_at: now, updated_at: now }]);
    showToast(`Saved “${params.title || 'Untitled draft'}” to Draft Management.`);
    return draftId;
  };

  const handleUpdateDraft = (draftId: string, patch: Partial<DraftInput>) => {
    if (!workspaceWritable) return;
    const current = drafts.find((draft) => draft.id === draftId);
    setDrafts((prev) => prev.map((draft) => draft.id === draftId ? { ...draft, ...patch, updated_at: new Date().toISOString() } : draft));
    if (current?.calendar_entry_id) {
      const calendarPatch: Partial<CalendarEntryInput> = {};
      if (patch.title !== undefined) calendarPatch.title = patch.title;
      if (patch.caption !== undefined) calendarPatch.caption = patch.caption;
      if (patch.hashtags !== undefined) calendarPatch.hashtags = patch.hashtags;
      if (patch.platform !== undefined) calendarPatch.platform = patch.platform;
      if (patch.format !== undefined) calendarPatch.format = patch.format;
      if (patch.pillar !== undefined) calendarPatch.pillar = patch.pillar;
      if (patch.internal_notes !== undefined) calendarPatch.internal_notes = patch.internal_notes;
      if (patch.status === 'PLANNED' || patch.status === 'PUBLISHED' || patch.status === 'DRAFT') calendarPatch.status = patch.status;
      setCalendarEntries((prev) => prev.map((entry) => entry.id === current.calendar_entry_id ? { ...entry, ...calendarPatch, updated_at: new Date().toISOString() } : entry));
    }
  };

  const handleDeleteDraft = (draftId: string) => {
    if (!workspaceWritable) return;
    const current = drafts.find((draft) => draft.id === draftId);
    setDrafts((prev) => prev.filter((draft) => draft.id !== draftId));
    if (current?.calendar_entry_id) setCalendarEntries((prev) => prev.filter((entry) => entry.id !== current.calendar_entry_id));
    showToast('Draft removed.');
  };

  const handleDuplicateDraft = (draftId: string) => {
    if (!workspaceWritable) return;
    const source = drafts.find((draft) => draft.id === draftId);
    if (!source) return;
    const now = new Date().toISOString();
    setDrafts((prev) => [...prev, { ...source, id: createIdempotencyKey('draft'), title: `${source.title} (copy)`, status: 'DRAFT', is_favorite: false, calendar_entry_id: null, created_at: now, updated_at: now }]);
    showToast('Duplicated as a new draft.');
  };

  const handleToggleDraftFavorite = (draftId: string) => {
    if (!workspaceWritable) return;
    setDrafts((prev) => prev.map((draft) => draft.id === draftId ? { ...draft, is_favorite: !draft.is_favorite, updated_at: new Date().toISOString() } : draft));
  };

  const handleAddDraftToCalendar = (draftId: string, scheduledAt: string) => {
    if (!workspaceWritable) return;
    const draft = drafts.find((item) => item.id === draftId);
    if (!draft) return;
    const now = new Date().toISOString();
    if (draft.calendar_entry_id) {
      setCalendarEntries((prev) => prev.map((entry) => entry.id === draft.calendar_entry_id ? { ...entry, scheduled_at: scheduledAt, status: 'PLANNED', updated_at: now } : entry));
    } else {
      const calendarId = createIdempotencyKey('cal');
      setCalendarEntries((prev) => [...prev, { id: calendarId, workspace_id: draft.workspace_id, brand_id: draft.brand_id, title: draft.title, platform: draft.platform, format: draft.format, pillar: draft.pillar, caption: draft.caption, hashtags: draft.hashtags, scheduled_at: scheduledAt, internal_notes: draft.internal_notes, status: 'PLANNED', draft_id: draft.id, source_strategy_id: draft.source_strategy_id, created_at: now, updated_at: now }]);
      setDrafts((prev) => prev.map((item) => item.id === draftId ? { ...item, calendar_entry_id: calendarId, status: 'PLANNED', updated_at: now } : item));
    }
    setDrafts((prev) => prev.map((item) => item.id === draftId ? { ...item, status: 'PLANNED', updated_at: now } : item));
    showToast('Draft added to the Content Calendar.');
  };

  const handleDeleteWorkspace = (workspaceId: string) => {
    // §14.1 Deletion fence: ACTIVE -> DELETING -> DELETED, increment write_generation, revoke keys
    setWorkspaces((prev) =>
      prev.map((w) =>
        w.id === workspaceId
          ? {
              ...w,
              status: 'DELETED',
              write_generation: w.write_generation + 1,
              ai_enabled: false,
            }
          : w
      )
    );
    setByokKeys((prev) =>
      prev.map((k) =>
        k.workspace_id === workspaceId
          ? { ...k, status: 'REVOKED', revoked_at: new Date().toISOString().slice(0, 10) }
          : k
      )
    );
    showToast('Workspace deletion fence executed; tenant writes blocked and keys revoked.');
  };

  if (!session) {
    return (
      <AuthGateway
        clerkEnabled={Boolean(clerkAuth?.enabled)}
        onAuthenticate={handleAuthenticate}
      />
    );
  }

  const primaryNavItems: {
    id: NavTab;
    label: string;
  }[] = [
    { id: 'overview', label: 'Dashboard' },
    { id: 'brand', label: 'Brand & Content' },
    { id: 'strategy', label: 'AI Content Studio' },
    { id: 'approvals', label: pendingApprovalsCount > 0 ? `Draft Management (${pendingApprovalsCount})` : 'Draft Management' },
    { id: 'experiments', label: 'Content Calendar' },
    { id: 'recommendations', label: 'Post Preview & Export' },
  ];

  const pageContext: Record<NavTab, { section: string; page: string }> = {
    overview: { section: 'Overview', page: 'Brand Dashboard' },
    brand: { section: 'Brand', page: 'Brand & Content' },
    strategy: { section: 'Content', page: 'AI Content Studio' },
    analytics: { section: 'Analytics', page: 'Analytics' },
    recommendations: { section: 'Content', page: 'Post Preview & Export' },
    experiments: { section: 'Content', page: 'Content Calendar' },
    approvals: { section: 'Management', page: 'Draft Management' },
    settings: { section: 'Workspace', page: 'Settings' },
  };

  const kpis = SEED_KPI_BY_BRAND[activeBrand.id] ?? [
    {
      id: 'kpi_empty_reach',
      label: 'TOTAL REACH',
      value_display: 'Missing',
      is_missing: true,
      is_zero: false,
      delta_label: 'No CSV imported',
      delta_tone: 'amber' as const,
      denominator_window: 'Import CSV to compute descriptive reach',
    },
    {
      id: 'kpi_empty_posts',
      label: 'MATURE POSTS',
      value_display: '0',
      is_missing: false,
      is_zero: true,
      delta_label: '20 needed per group',
      delta_tone: 'amber' as const,
      denominator_window: 'Age >= 30d at observed_at',
    },
  ];
  const approvedStrategy = brandStrategies.find((s) => s.status === 'APPROVED');
  const pendingStrategy = brandStrategies.find((s) => s.status === 'PENDING_APPROVAL');

  const navIcons = {
    overview: Grid2X2,
    brand: Heart,
    strategy: CalendarDays,
    analytics: BarChart3,
    recommendations: TrendingUp,
    experiments: CalendarDays,
    approvals: Grid2X2,
    settings: Settings,
  };

  return (
    <div className="min-h-screen bg-[#F6EFE6] text-[#2C2621] flex">
      <aside className="fixed inset-y-0 left-0 z-40 w-[72px] bg-[#FFFBF5] border-r border-[#E4D8C8] flex flex-col items-center">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className="h-16 w-16 flex items-center justify-center border-b border-[#E4D8C8] cursor-pointer"
          aria-label="ZORA overview"
        >
          <span className="w-8 h-8 rounded-lg bg-[#A8442A] text-white flex items-center justify-center font-serif font-bold text-[20px]">Z</span>
        </button>

        <nav aria-label="Primary workspace navigation" className="flex-1 w-full pt-3 flex flex-col items-center gap-1">
          {primaryNavItems.map((item) => {
            const active = activeTab === item.id;
            const NavIcon = navIcons[item.id];
            return (
              <button
                key={`${item.id}-${item.label}`}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                title={item.label}
                className={`w-full h-16 flex flex-col items-center justify-center gap-1 text-[10px] cursor-pointer transition-colors ${
                  active
                    ? 'text-[#A8442A] bg-[#F6EFE6] border-l-2 border-[#A8442A]'
                    : 'text-[#6B5F55] hover:text-[#2C2621] hover:bg-[#F6EFE6]/60'
                }`}
              >
                <NavIcon className="w-[18px] h-[18px]" strokeWidth={1.8} />
                <span className="truncate max-w-14">{item.label.split(' ')[0]}</span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          title="Settings"
          aria-label="Settings"
          className="h-16 w-16 flex flex-col items-center justify-center gap-1 border-t border-[#E4D8C8] text-[10px] text-[#6B5F55] hover:text-[#2C2621] cursor-pointer"
        >
          <Settings className="w-[18px] h-[18px]" strokeWidth={1.8} />
          <span>Settings</span>
        </button>
      </aside>

      <div className="ml-[72px] flex-1 min-w-0">
        <header className="relative z-30 h-[72px] bg-[#FFFBF5] border-b border-[#E4D8C8] px-4 md:px-6 flex items-center justify-between gap-3 md:gap-4">
          <div className="flex items-baseline gap-2 min-w-0 shrink-0 whitespace-nowrap">
            <span className="text-[13px] text-[#6B5F55]">{pageContext[activeTab].section}</span>
            <span className="text-[#A8442A]">›</span>
            <span className="text-[13px] font-semibold text-[#2C2621]">{pageContext[activeTab].page}</span>
          </div>

          <div className="flex items-center gap-2 md:gap-3 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#6B5F55] hover:text-[#2C2621] transition-colors whitespace-nowrap cursor-pointer"
                title="Switch workspace, role, settings, or sign out"
              >
                <span className="hidden xl:inline">{activeBrand.name}</span>
                <span className="hidden xl:inline" aria-hidden="true">
                  ·
                </span>
                <span
                  className={`hidden sm:inline ${
                    activeWorkspace.kind === 'DEMO' ? 'text-[#593E0A]' : ''
                  }`}
                >
                  {activeWorkspace.kind === 'DEMO' ? 'Sample Data' : activeBrand.name}
                </span>
                <span
                  className={`sm:hidden ${
                    activeWorkspace.kind === 'DEMO' ? 'text-[#593E0A]' : ''
                  }`}
                >
                  {activeWorkspace.kind === 'DEMO' ? 'Sample' : 'Account'}
                </span>
              </button>

              {accountMenuOpen && (
                <div className="absolute right-0 mt-3 w-76 rounded-2xl bg-[#FFFBF5] border border-[#E4D8C8] p-3.5 z-40 space-y-3">
                  <div className="border-b border-[#E4D8C8] pb-2.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#2C2621]">
                        {session.user.full_name}
                      </p>
                      <p className="text-[12px] text-[#6B5F55] truncate">
                        {session.user.email}
                      </p>
                    </div>
                    <RoleTag role={activeRole} />
                    {session.user.auth_method === 'CLERK' && (
                      <UserButton />
                    )}
                  </div>

                  {activeWorkspace.kind === 'DEMO' && (
                    <p className="text-[11px] font-medium text-[#593E0A] bg-[#F5E2B8] px-2.5 py-1 rounded-full text-center">
                      SAMPLE DATA — NOT A REAL BRAND
                    </p>
                  )}

                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold text-[#6B5F55]">
                      Switch Workspace &amp; Brand
                    </p>
                    {workspaces.map((ws) => {
                      const b = brands.find((br) => br.workspace_id === ws.id);
                      const isSelected = ws.id === activeWorkspace.id;
                      return (
                        <button
                          key={ws.id}
                          type="button"
                          onClick={() => handleSwitchWorkspace(ws.id)}
                          className={`w-full text-left px-2.5 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#F5E2B8]/70 text-[#2C2621]'
                              : 'hover:bg-[#F6EFE6] text-[#2C2621]'
                          }`}
                        >
                          <div className="flex items-center justify-between font-medium">
                            <span>{b?.name ?? ws.name}</span>
                            <span className="text-[11px] text-[#6B5F55]">{ws.kind}</span>
                          </div>
                          <p className="text-[11px] text-[#6B5F55]">
                            {ws.member_count > 1
                              ? `${ws.member_count} members · Two-person approval`
                              : '1 member · Solo self-approval'}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-1.5 border-t border-[#E4D8C8] pt-2.5">
                    <p className="text-[11px] font-semibold text-[#6B5F55]">Role Preview</p>
                    <div className="grid grid-cols-4 gap-1">
                      {(['OWNER', 'ADMIN', 'EDITOR', 'VIEWER'] as MemberRole[]).map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            setActiveRole(r);
                            setAccountMenuOpen(false);
                          }}
                          className={`py-1 px-1.5 rounded-lg text-[11px] font-medium cursor-pointer ${
                            activeRole === r
                              ? 'bg-[#A8442A] text-white'
                              : 'bg-[#F6EFE6] text-[#6B5F55] hover:text-[#2C2621]'
                          }`}
                        >
                          {r[0] + r.slice(1).toLowerCase()}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-[#E4D8C8] pt-2.5 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('settings');
                        setAccountMenuOpen(false);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs font-medium text-[#2C2621] hover:bg-[#F6EFE6] inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5 text-[#A8442A]" />
                      <span>Settings &amp; AI Usage</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSignOut()}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs font-medium text-[#8C2D19] hover:bg-[#F8E4E1] inline-flex items-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={!workspaceWritable}
              onClick={() => setCsvModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 rounded-full bg-[#A8442A] text-white text-[13px] font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Import CSV</span>
              <span className="sm:hidden">CSV</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 w-full min-w-0 px-5 py-5 overflow-hidden">
        {activeTab === 'overview' && (
          <OverviewScreen
            userName={session.user.full_name}
            brand={activeBrand}
            isDemoWorkspace={activeWorkspace.kind === 'DEMO'}
            latestMemoryVersion={latestMemoryVersion}
            approvedStrategy={approvedStrategy}
            pendingStrategy={pendingStrategy}
            pendingProposals={pendingProposals}
            kpis={kpis}
            evidenceItems={brandEvidence}
            onInspectEvidence={setInspectedEvidence}
            onNavigate={setActiveTab}
            onOpenCsvModal={() => setCsvModalOpen(true)}
          />
        )}

        {activeTab === 'brand' && (
          <BrandIntelligenceScreen
            brand={activeBrand}
            role={activeRole}
            facts={brandFacts}
            proposals={brandProposals}
            memoryVersions={brandMemoryVersions}
            onConfirmProposal={handleConfirmProposal}
            onRejectProposal={handleRejectProposal}
            onAddFact={handleAddFact}
            onEditFact={handleEditFact}
          />
        )}

        {activeTab === 'strategy' && (
          <StrategyStudioScreen
            brand={activeBrand}
            role={activeRole}
            aiEnabled={activeWorkspace.ai_enabled && activeWorkspace.status === 'ACTIVE'}
            strategies={brandStrategies}
            latestMemory={latestMemoryVersion}
            byokKeys={workspaceByok}
            onGenerateComplete={handleGenerateStrategyComplete}
            onRecordUnknownOutcome={handleRecordUnknownOutcome}
            onSubmitForApproval={handleSubmitStrategyForApproval}
            onCloneNewDraft={handleCloneStrategyDraft}
            onSaveToDraftLibrary={handleSaveStrategyToDraftLibrary}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsScreen
            brand={activeBrand}
            role={activeRole}
            analyses={brandAnalyses}
            csvImports={brandCsvImports}
            onOpenCsvModal={() => setCsvModalOpen(true)}
            onArchiveImport={handleArchiveImport}
            onDecidePostTag={handleDecidePostTag}
          />
        )}

        {activeTab === 'recommendations' && (
          <RecommendationsScreen
            role={activeRole}
            aiEnabled={activeWorkspace.ai_enabled && activeWorkspace.status === 'ACTIVE'}
            recommendations={brandRecs}
            analyses={brandAnalyses}
            evidenceItems={brandEvidence}
            byokKeys={workspaceByok}
            onInspectEvidence={setInspectedEvidence}
            onGenerateRecommendation={handleGenerateRecommendation}
            onSubmitForApproval={handleSubmitRecForApproval}
          />
        )}

        {activeTab === 'experiments' && (
          <ContentCalendarScreen
            brand={activeBrand}
            brands={workspaceBrands}
            role={activeRole}
            entries={brandCalendarEntries}
            strategies={brandStrategies}
            onCreate={handleCreateCalendarEntry}
            onUpdate={handleUpdateCalendarEntry}
            onDelete={handleDeleteCalendarEntry}
            onDuplicate={handleDuplicateCalendarEntry}
          />
        )}

        {activeTab === 'approvals' && (
          <DraftManagementScreen
            brand={activeBrand}
            brands={workspaceBrands}
            role={activeRole}
            drafts={brandDrafts}
            strategies={brandStrategies}
            onCreate={handleCreateDraft}
            onUpdate={handleUpdateDraft}
            onDelete={handleDeleteDraft}
            onDuplicate={handleDuplicateDraft}
            onToggleFavorite={handleToggleDraftFavorite}
            onAddToCalendar={handleAddDraftToCalendar}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsScreen
            workspace={activeWorkspace}
            activeBrand={activeBrand}
            activeRole={activeRole}
            members={workspaceMembers}
            brands={workspaceBrands}
            byokKeys={workspaceByok}
            reservations={workspaceReservations}
            onSwitchRole={setActiveRole}
            onToggleAiEnabled={() =>
              setWorkspaces((prev) =>
                prev.map((w) =>
                  w.id === activeWorkspace.id ? { ...w, ai_enabled: !w.ai_enabled } : w
                )
              )
            }
            onCreateWorkspace={handleCreateWorkspace}
            onCreateBrand={handleCreateBrand}
            onArchiveBrand={handleArchiveBrand}
            onDeleteWorkspace={handleDeleteWorkspace}
            onInviteMember={(fullName, email, role) => {
              const newMem: WorkspaceMember = {
                id: createIdempotencyKey('mem'),
                workspace_id: activeWorkspace.id,
                user_id: createIdempotencyKey('usr'),
                full_name: fullName,
                email,
                role,
                status: 'ACTIVE',
                joined_at: new Date().toISOString().slice(0, 10),
              };
              setMembers((prev) => [...prev, newMem]);
              setWorkspaces((prev) =>
                prev.map((w) =>
                  w.id === activeWorkspace.id
                    ? { ...w, member_count: w.member_count + 1 }
                    : w
                )
              );
              showToast(`Invited ${fullName} as ${role}`);
            }}
            onAddByokKey={(provider: AiProvider, label: string, rawKey: string) => {
              const newKey: ByokCredential = {
                id: createIdempotencyKey('byok'),
                workspace_id: activeWorkspace.id,
                provider,
                label,
                last_four: rawKey.slice(-4),
                encryption_key_version: 'kms-v1',
                status: 'ACTIVE',
                created_at: new Date().toISOString().slice(0, 10),
              };
              setByokKeys((prev) => [newKey, ...prev]);
              showToast(`Encrypted ${provider} key (••••${newKey.last_four})`);
            }}
            onRotateByokKey={(keyId, newRawKey) => {
              setByokKeys((prev) =>
                prev.map((k) =>
                  k.id === keyId
                    ? {
                        ...k,
                        last_four: newRawKey.slice(-4),
                        encryption_key_version: 'kms-v2',
                        status: 'ACTIVE',
                      }
                    : k
                )
              );
              showToast(`Rotated BYOK key (••••${newRawKey.slice(-4)})`);
            }}
            onRevokeByokKey={(keyId) => {
              setByokKeys((prev) =>
                prev.map((k) =>
                  k.id === keyId
                    ? {
                        ...k,
                        status: 'REVOKED',
                        revoked_at: new Date().toISOString().slice(0, 10),
                      }
                    : k
                )
              );
              showToast('BYOK credential revoked.');
            }}
          />
        )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <EvidenceDrawer
        evidence={inspectedEvidence}
        isDemoWorkspace={activeWorkspace.kind === 'DEMO'}
        onClose={() => setInspectedEvidence(null)}
      />

      <CsvImportModal
        isOpen={csvModalOpen}
        workspaceId={activeWorkspace.id}
        brandId={activeBrand.id}
        userName={session.user.full_name}
        hasActiveImport={brandCsvImports.some((c) => c.status === 'CONFIRMED')}
        onClose={() => setCsvModalOpen(false)}
        onCompleteImport={handleCompleteCsvImport}
      />

      {/* Non-intrusive Action Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-full bg-[#2C2621] text-[#F6EFE6] px-5 py-2.5 text-xs font-medium border border-[#6B5F55]/30"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
