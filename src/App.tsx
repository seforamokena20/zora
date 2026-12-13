import { useMemo, useState } from 'react';
import { LogOut, Plus, Settings } from 'lucide-react';
import {
  SEED_ANALYSES,
  SEED_APPROVALS,
  SEED_BRANDS,
  SEED_BRAND_FACTS,
  SEED_BYOK_KEYS,
  SEED_CSV_IMPORTS,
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
  computePseudoSha256,
  createIdempotencyKey,
} from './lib/api-client';
import type {
  AiProvider,
  ApprovalItem,
  AuthMethod,
  BrandFact,
  BrandFactProposal,
  BrandMemoryVersion,
  ByokCredential,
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
  WorkspaceMember,
} from './types/zora';
import { AuthGateway } from './components/AuthGateway';
import { OverviewScreen } from './components/OverviewScreen';
import { BrandIntelligenceScreen } from './components/BrandIntelligenceScreen';
import { StrategyStudioScreen } from './components/StrategyStudioScreen';
import { AnalyticsScreen } from './components/AnalyticsScreen';
import { RecommendationsScreen } from './components/RecommendationsScreen';
import { ExperimentsScreen } from './components/ExperimentsScreen';
import { ApprovalsScreen } from './components/ApprovalsScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { EvidenceDrawer } from './components/EvidenceDrawer';
import { CsvImportModal } from './components/CsvImportModal';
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

export default function App() {
  // In-memory session state only (never persisted to localStorage)
  const [session, setSession] = useState<SessionState | null>(null);
  const [activeRole, setActiveRole] = useState<MemberRole>('OWNER');
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  // Domain state
  const [workspaces, setWorkspaces] = useState<Workspace[]>(SEED_WORKSPACES);
  const [members, setMembers] = useState<WorkspaceMember[]>(SEED_MEMBERS);
  const [facts, setFacts] = useState<BrandFact[]>(SEED_BRAND_FACTS);
  const [proposals, setProposals] = useState<BrandFactProposal[]>(SEED_FACT_PROPOSALS);
  const [memoryVersions, setMemoryVersions] =
    useState<BrandMemoryVersion[]>(SEED_MEMORY_VERSIONS);
  const [strategies, setStrategies] = useState<StrategyVersion[]>(SEED_STRATEGIES);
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

  const handleSignOut = () => {
    clearInMemorySession();
    setSession(null);
    setAccountMenuOpen(false);
  };

  const activeWorkspace = useMemo(
    () =>
      workspaces.find((w) => w.id === session?.active_workspace_id) ?? workspaces[0],
    [workspaces, session]
  );

  const activeBrand = useMemo(
    () =>
      SEED_BRANDS.find((b) => b.id === session?.active_brand_id) ??
      SEED_BRANDS.find((b) => b.workspace_id === activeWorkspace.id) ??
      SEED_BRANDS[0],
    [session, activeWorkspace]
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
  const brandRecs = recommendations.filter((r) => r.brand_id === activeBrand.id);
  const brandExps = experiments.filter((e) => e.brand_id === activeBrand.id);
  const workspaceMembers = members.filter((m) => m.workspace_id === activeWorkspace.id);
  const workspaceByok = byokKeys.filter((k) => k.workspace_id === activeWorkspace.id);
  const workspaceReservations = reservations.filter(
    (r) => r.workspace_id === activeWorkspace.id
  );

  // Mutations
  const mintMemoryVersion = (newFact: BrandFact, note: string) => {
    const nextNum = (latestMemoryVersion?.version_number ?? 0) + 1;
    const prevIds = latestMemoryVersion?.fact_ids ?? [];
    const nextIds = [...prevIds, newFact.id];
    const newVersion: BrandMemoryVersion = {
      id: createIdempotencyKey('bmv'),
      brand_id: activeBrand.id,
      version_number: nextNum,
      snapshot_hash: computePseudoSha256(`${activeBrand.id}_${nextNum}_${nextIds.join(',')}`),
      fact_count: nextIds.length,
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      summary_note: note,
      fact_ids: nextIds,
    };
    setMemoryVersions((prev) => [newVersion, ...prev]);
    showToast(`Saved Brand Profile update (Revision ${nextNum})`);
  };

  const handleConfirmProposal = (proposalId: string) => {
    const prop = proposals.find((p) => p.id === proposalId);
    if (!prop) return;
    const nextVersion = (latestMemoryVersion?.version_number ?? 0) + 1;
    const newFact: BrandFact = {
      id: createIdempotencyKey('bf'),
      brand_id: activeBrand.id,
      category: prop.category,
      fact_key: prop.fact_key,
      statement: prop.proposed_statement,
      provenance: 'CONFIRMED_AI_PROPOSAL',
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      version_introduced: nextVersion,
    };
    setFacts((prev) => [...prev, newFact]);
    setProposals((prev) =>
      prev.map((p) =>
        p.id === proposalId
          ? { ...p, status: 'CONFIRMED', audit_note: `Saved in Revision ${nextVersion}` }
          : p
      )
    );
    mintMemoryVersion(newFact, `Confirmed suggested update`);
  };

  const handleRejectProposal = (proposalId: string, auditNote: string) => {
    setProposals((prev) =>
      prev.map((p) =>
        p.id === proposalId ? { ...p, status: 'REJECTED', audit_note: auditNote } : p
      )
    );
    showToast('Suggestion dismissed.');
  };

  const handleAddFact = (category: FactCategory, factKey: string, statement: string) => {
    const nextVersion = (latestMemoryVersion?.version_number ?? 0) + 1;
    const newFact: BrandFact = {
      id: createIdempotencyKey('bf'),
      brand_id: activeBrand.id,
      category,
      fact_key: factKey,
      statement,
      provenance: 'USER_EDIT',
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      version_introduced: nextVersion,
    };
    setFacts((prev) => [...prev, newFact]);
    mintMemoryVersion(newFact, `Manual fact addition: ${factKey}`);
  };

  const handleEditFact = (factId: string, updatedStatement: string) => {
    const existing = facts.find((f) => f.id === factId);
    if (!existing) return;
    const nextVersion = (latestMemoryVersion?.version_number ?? 0) + 1;
    const revisedFact: BrandFact = {
      id: createIdempotencyKey('bf'),
      brand_id: activeBrand.id,
      category: existing.category,
      fact_key: existing.fact_key,
      statement: updatedStatement,
      provenance: 'USER_EDIT',
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      version_introduced: nextVersion,
    };
    const prevIds = latestMemoryVersion?.fact_ids ?? [];
    const nextIds = prevIds.map((id) => (id === factId ? revisedFact.id : id));
    const newVersion: BrandMemoryVersion = {
      id: createIdempotencyKey('bmv'),
      brand_id: activeBrand.id,
      version_number: nextVersion,
      snapshot_hash: computePseudoSha256(`${activeBrand.id}_${nextVersion}_${nextIds.join(',')}`),
      fact_count: nextIds.length,
      created_at: new Date().toISOString(),
      created_by: session?.user.full_name ?? 'Maya Lin',
      summary_note: `Updated ${existing.fact_key}`,
      fact_ids: nextIds,
    };
    setFacts((prev) => [...prev, revisedFact]);
    setMemoryVersions((prev) => [newVersion, ...prev]);
    showToast(`Updated fact and saved Revision ${nextVersion}`);
  };

  const handleGenerateStrategyComplete = (params: {
    isMock: boolean;
    providerLabel: string;
    objectivePrompt: string;
    runId: string;
  }) => {
    const latestStrat = brandStrategies[0];
    const nextNum = (latestStrat?.version_number ?? 0) + 1;
    const label = `Plan Draft ${nextNum}`;
    const newStrategy: StrategyVersion = {
      id: createIdempotencyKey('strat'),
      brand_id: activeBrand.id,
      version_label: label,
      version_number: nextNum,
      status: 'DRAFT',
      brand_memory_version_id: latestMemoryVersion.id,
      brand_memory_version_label: `Revision ${latestMemoryVersion.version_number}`,
      model_provider: params.providerLabel,
      prompt_hash: computePseudoSha256(params.objectivePrompt),
      canonical_payload_hash: computePseudoSha256(`${label}_${params.runId}`),
      is_mock_output: params.isMock,
      objective: params.objectivePrompt,
      positioning_note:
        'Grounded in your verified Brand Profile; requires team approval before publishing.',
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
        mode: params.isMock ? 'MOCK' : 'BYOK',
        estimated_tokens: params.isMock ? 0 : 4800,
        settled_tokens: params.isMock ? 0 : 4190,
        status: 'SETTLED',
        created_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
      },
      ...prev,
    ]);
    showToast(`Created ${label}`);
  };

  const handleSubmitStrategyForApproval = (strategyId: string) => {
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
      subject_version: 'Draft',
      payload_hash: target.canonical_payload_hash,
      requested_by_user_id: session?.user.id ?? 'usr_maya',
      requested_by_name: session?.user.full_name ?? 'Maya Lin',
      status: 'PENDING',
      created_at: new Date().toISOString(),
      audit_trail: [
        {
          id: createIdempotencyKey('aud'),
          action: 'SUBMITTED',
          actor_name: session?.user.full_name ?? 'Maya Lin',
          actor_role: activeRole,
          note: 'Submitted strategy draft for team review.',
          timestamp: new Date().toISOString(),
        },
      ],
    };
    setApprovals((prev) => [newApproval, ...prev]);
    showToast(`Submitted ${target.version_label} to Approvals Inbox`);
  };

  const handleCloneStrategyDraft = (source: StrategyVersion) => {
    const nextNum = (brandStrategies[0]?.version_number ?? source.version_number) + 1;
    const label = `Plan Draft ${nextNum}`;
    const clone: StrategyVersion = {
      ...source,
      id: createIdempotencyKey('strat'),
      version_label: label,
      version_number: nextNum,
      status: 'DRAFT',
      brand_memory_version_id: latestMemoryVersion.id,
      brand_memory_version_label: `Revision ${latestMemoryVersion.version_number}`,
      canonical_payload_hash: computePseudoSha256(`${source.id}_clone_${nextNum}`),
      created_at: new Date().toISOString(),
      created_by_user_id: session?.user.id ?? 'usr_maya',
      created_by_name: session?.user.full_name ?? 'Maya Lin',
    };
    setStrategies((prev) => [clone, ...prev]);
    showToast(`Created ${label} from ${source.version_label}`);
  };

  const handleSubmitRecForApproval = (recId: string) => {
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
        subject_version: 'New',
        payload_hash: computePseudoSha256(target.id + target.locked_deterministic_finding),
        requested_by_user_id: session?.user.id ?? 'usr_maya',
        requested_by_name: session?.user.full_name ?? 'Maya Lin',
        status: 'PENDING',
        created_at: new Date().toISOString(),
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

  const handleApprovalDecision = (
    approvalId: string,
    decision: 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED',
    note: string
  ) => {
    const item = approvals.find((a) => a.id === approvalId);
    if (!item) return;

    setApprovals((prev) =>
      prev.map((a) =>
        a.id === approvalId
          ? {
              ...a,
              status: decision,
              audit_trail: [
                ...a.audit_trail,
                {
                  id: createIdempotencyKey('aud'),
                  action: decision,
                  actor_name: session?.user.full_name ?? 'Maya Lin',
                  actor_role: activeRole,
                  note,
                  timestamp: new Date().toISOString(),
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
            if (s.id === item.subject_id) return { ...s, status: 'APPROVED' };
            if (s.brand_id === item.brand_id && s.status === 'APPROVED') {
              return { ...s, status: 'SUPERSEDED' };
            }
            return s;
          })
        );
      } else if (decision === 'REJECTED') {
        setStrategies((prev) =>
          prev.map((s) => (s.id === item.subject_id ? { ...s, status: 'REJECTED' } : s))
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
                      : 'DRAFT',
              }
            : r
        )
      );
    }

    showToast(`Recorded ${decision} for ${item.subject_title}`);
  };

  const handleCompleteCsvImport = (newImport: CsvImport, archiveExisting: boolean) => {
    setCsvImports((prev) => {
      const updated = archiveExisting
        ? prev.map((imp) =>
            imp.brand_id === newImport.brand_id && imp.status === 'ACTIVE'
              ? { ...imp, status: 'ARCHIVED' as const }
              : imp
          )
        : prev;
      return [newImport, ...updated];
    });
    showToast(
      `Imported ${newImport.filename} (${newImport.mature_count} mature, ${newImport.too_new_count} TOO_NEW)`
    );
  };

  const handleArchiveImport = (importId: string) => {
    setCsvImports((prev) =>
      prev.map((imp) => (imp.id === importId ? { ...imp, status: 'ARCHIVED' } : imp))
    );
    showToast('CSV import archived; ready for corrected mapping re-import.');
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
      SEED_BRANDS.find((b) => b.workspace_id === workspaceId) ?? SEED_BRANDS[0];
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

  if (!session) {
    return <AuthGateway onAuthenticate={handleAuthenticate} />;
  }

  const primaryNavItems: {
    id: NavTab;
    label: string;
  }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'brand', label: 'Brand Profile' },
    { id: 'strategy', label: 'Strategy' },
    { id: 'analytics', label: 'Analytics' },
    { id: 'recommendations', label: 'Recommendations' },
    { id: 'experiments', label: 'Experiments' },
    {
      id: 'approvals',
      label:
        pendingApprovalsCount > 0 ? `Approvals (${pendingApprovalsCount})` : 'Approvals',
    },
  ];

  const writable = canPerformWrite(activeRole);
  const kpis = SEED_KPI_BY_BRAND[activeBrand.id] ?? SEED_KPI_BY_BRAND.brand_vespera;
  const approvedStrategy = brandStrategies.find((s) => s.status === 'APPROVED');
  const pendingStrategy = brandStrategies.find((s) => s.status === 'PENDING_APPROVAL');

  return (
    <div className="min-h-screen bg-[#F6EFE6] text-[#2C2621] flex flex-col">
      <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 pt-5 lg:pt-8">
        {/* Sunlit Pill Header with primary navigation directly beside ZORA */}
        <header className="relative z-30 bg-[#FFFBF5] border border-[#E4D8C8] rounded-full px-4 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-3 sm:gap-4">
          {/* Left: ZORA Wordmark + Inline Nav Links directly beside it */}
          <div className="flex items-center gap-4 sm:gap-5 xl:gap-6 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="font-serif font-bold text-[21px] text-[#A8442A] tracking-[-0.02em] whitespace-nowrap shrink-0 cursor-pointer"
            >
              ZORA
            </button>

            <nav
              aria-label="Primary workspace navigation"
              className="flex items-center gap-3 md:gap-4 xl:gap-5 text-[13px] font-medium text-[#6B5F55] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden min-w-0 py-0.5"
            >
              {primaryNavItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'text-[#A8442A] font-semibold'
                        : 'text-[#6B5F55] hover:text-[#2C2621]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right: Unboxed Workspace/Sample trigger + Single Terracotta Pill CTA */}
          <div className="flex items-center gap-3 shrink-0">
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
                      const b = SEED_BRANDS.find((br) => br.workspace_id === ws.id);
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
                            <span className="text-[11px] text-[#6B5F55]">
                              {ws.kind === 'DEMO' ? 'Demo' : 'Live'}
                            </span>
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
                    <p className="text-[11px] font-semibold text-[#6B5F55]">
                      Role Preview
                    </p>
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
                      <span>Workspace Settings &amp; Usage</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs font-medium text-[#8C2D19] hover:bg-[#F8E4E1] inline-flex items-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign out (clear memory session)</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Single Terracotta Pill CTA */}
            <button
              type="button"
              disabled={!writable}
              onClick={() => setCsvModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 sm:px-5 py-2 rounded-full bg-[#A8442A] text-white text-[13px] font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Import CSV</span>
              <span className="sm:hidden">CSV</span>
            </button>
          </div>
        </header>
      </div>

      {/* Main Viewport */}
      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 lg:px-10 py-8">
        {activeTab === 'overview' && (
          <OverviewScreen
            userName={session.user.full_name}
            brand={activeBrand}
            latestMemoryVersion={latestMemoryVersion}
            approvedStrategy={approvedStrategy}
            pendingStrategy={pendingStrategy}
            pendingProposals={pendingProposals}
            kpis={kpis}
            evidenceItems={SEED_EVIDENCE}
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
            aiEnabled={activeWorkspace.ai_enabled}
            strategies={brandStrategies}
            latestMemory={latestMemoryVersion}
            byokKeys={workspaceByok}
            onGenerateComplete={handleGenerateStrategyComplete}
            onSubmitForApproval={handleSubmitStrategyForApproval}
            onCloneNewDraft={handleCloneStrategyDraft}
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
          />
        )}

        {activeTab === 'recommendations' && (
          <RecommendationsScreen
            role={activeRole}
            recommendations={brandRecs}
            evidenceItems={SEED_EVIDENCE}
            onInspectEvidence={setInspectedEvidence}
            onSubmitForApproval={handleSubmitRecForApproval}
          />
        )}

        {activeTab === 'experiments' && (
          <ExperimentsScreen
            role={activeRole}
            experiments={brandExps}
            csvImports={brandCsvImports}
            onBindSlot={handleBindExperimentSlot}
          />
        )}

        {activeTab === 'approvals' && (
          <ApprovalsScreen
            workspace={activeWorkspace}
            currentUserId={session.user.id}
            role={activeRole}
            approvals={brandApprovals}
            onDecide={handleApprovalDecision}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsScreen
            workspace={activeWorkspace}
            activeRole={activeRole}
            members={workspaceMembers}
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
            onInviteMember={(fullName, email, role) => {
              const newMem: WorkspaceMember = {
                id: createIdempotencyKey('mem'),
                workspace_id: activeWorkspace.id,
                user_id: createIdempotencyKey('usr'),
                full_name: fullName,
                email,
                role,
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
                status: 'ACTIVE',
                created_at: new Date().toISOString().slice(0, 10),
              };
              setByokKeys((prev) => [newKey, ...prev]);
              showToast(`Encrypted ${provider} key (••••${newKey.last_four})`);
            }}
            onRevokeByokKey={(keyId) => {
              setByokKeys((prev) =>
                prev.map((k) => (k.id === keyId ? { ...k, status: 'REVOKED' } : k))
              );
              showToast('BYOK credential revoked.');
            }}
          />
        )}
      </main>

      {/* Modals & Drawers */}
      <EvidenceDrawer
        evidence={inspectedEvidence}
        onClose={() => setInspectedEvidence(null)}
      />

      <CsvImportModal
        isOpen={csvModalOpen}
        brandId={activeBrand.id}
        userName={session.user.full_name}
        hasActiveImport={brandCsvImports.some((c) => c.status === 'ACTIVE')}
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
