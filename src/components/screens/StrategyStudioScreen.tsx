import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  FileCheck2,
  FileSearch,
  Loader2,
  Play,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  AiRun,
  Brand,
  BrandMemoryVersion,
  ByokCredential,
  MemberRole,
  StrategyVersion,
} from '../../types/zora';
import {
  ALLOWLISTED_MODELS,
  canInvokeAi,
  canPerformWrite,
  createIdempotencyKey,
} from '../../lib/api-client';
import { MockOutputBadge, StatusTag } from '../ui/Badges';

interface StrategyStudioScreenProps {
  brand: Brand;
  role: MemberRole;
  aiEnabled: boolean;
  strategies: StrategyVersion[];
  latestMemory: BrandMemoryVersion;
  byokKeys: ByokCredential[];
  onGenerateComplete: (params: {
    isMock: boolean;
    providerLabel: string;
    modelName: string;
    objectivePrompt: string;
    runId: string;
  }) => void;
  onRecordUnknownOutcome: (params: {
    runId: string;
    providerLabel: string;
    modelName: string;
  }) => void;
  onSubmitForApproval: (strategyId: string) => void;
  onCloneNewDraft: (sourceStrategy: StrategyVersion) => void;
}

const BACKOFF_SCHEDULE = [1000, 2000, 3000, 5000];

export function StrategyStudioScreen({
  brand,
  role,
  aiEnabled,
  strategies,
  latestMemory,
  byokKeys,
  onGenerateComplete,
  onRecordUnknownOutcome,
  onSubmitForApproval,
  onCloneNewDraft,
}: StrategyStudioScreenProps) {
  const writable = canPerformWrite(role);
  const aiPermitted = canInvokeAi(role, aiEnabled);
  const [selectedId, setSelectedId] = useState<string>(strategies[0]?.id ?? '');
  const [showGenPanel, setShowGenPanel] = useState(false);
  const [showAuditDrawer, setShowAuditDrawer] = useState(false);
  const [generationMode, setGenerationMode] = useState<'BYOK' | 'MOCK'>('MOCK');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [simulateTimeout, setSimulateTimeout] = useState(false);
  const [objectivePrompt, setObjectivePrompt] = useState(
    'Design Q1 content mix prioritizing save-oriented carousels while holding Reels format conclusions until 20 mature posts are collected.'
  );
  const [activeRun, setActiveRun] = useState<AiRun | null>(null);

  const activeByok = byokKeys.find((k) => k.status === 'ACTIVE');
  const allowlistedForProvider = activeByok
    ? ALLOWLISTED_MODELS[activeByok.provider]
    : ALLOWLISTED_MODELS.GOOGLE_GEMINI;
  const [selectedModel, setSelectedModel] = useState<string>(
    allowlistedForProvider[0]?.id ?? 'gemini-2.5-flash'
  );

  useEffect(() => {
    if (allowlistedForProvider[0] && !allowlistedForProvider.some((m) => m.id === selectedModel)) {
      setSelectedModel(allowlistedForProvider[0].id);
    }
  }, [allowlistedForProvider, selectedModel]);

  const selectedStrategy =
    strategies.find((s) => s.id === selectedId) ?? strategies[0];

  useEffect(() => {
    if (!strategies.some((s) => s.id === selectedId) && strategies[0]) {
      setSelectedId(strategies[0].id);
    }
  }, [strategies, selectedId]);

  useEffect(() => {
    if (
      !activeRun ||
      activeRun.status === 'COMPLETED' ||
      activeRun.status === 'FAILED' ||
      activeRun.status === 'CANCELLED'
    ) {
      return;
    }

    const attempt = activeRun.poll_attempt;
    const delay = BACKOFF_SCHEDULE[Math.min(attempt, BACKOFF_SCHEDULE.length - 1)];

    const timer = setTimeout(() => {
      if (attempt >= 2) {
        const completedRunId = activeRun.id;
        if (simulateTimeout && !activeRun.is_mock) {
          setActiveRun((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'FAILED',
                  error_code: 'PROVIDER_OUTCOME_UNKNOWN',
                  error_message:
                    'Provider request timed out before response settlement. Failed closed: usage reservation kept as OUTCOME_UNKNOWN; start a new request with a fresh Idempotency-Key.',
                  poll_attempt: attempt + 1,
                  updated_at: new Date().toISOString(),
                  completed_at: new Date().toISOString(),
                }
              : null
          );
          onRecordUnknownOutcome({
            runId: completedRunId,
            providerLabel: activeRun.provider,
            modelName: activeRun.model_name,
          });
          setSimulateTimeout(false);
          return;
        }

        setActiveRun((prev) =>
          prev
            ? {
                ...prev,
                status: 'COMPLETED',
                progress: {
                  stage: 'PERSISTED',
                  message: 'Immutable DRAFT strategy version saved',
                },
                poll_attempt: attempt + 1,
                updated_at: new Date().toISOString(),
                completed_at: new Date().toISOString(),
              }
            : null
        );
        onGenerateComplete({
          isMock: activeRun.is_mock,
          providerLabel: activeRun.provider,
          modelName: activeRun.model_name,
          objectivePrompt,
          runId: completedRunId,
        });
        setShowGenPanel(false);
        setConsentAccepted(false);
      } else {
        const nextDelay = BACKOFF_SCHEDULE[Math.min(attempt + 1, BACKOFF_SCHEDULE.length - 1)];
        setActiveRun((prev) =>
          prev
            ? {
                ...prev,
                status: 'RUNNING',
                progress: {
                  stage: 'GENERATING_STRATEGY',
                  message: 'Preparing your strategy proposal inside bounded request',
                },
                poll_attempt: attempt + 1,
                current_backoff_ms: nextDelay,
                updated_at: new Date().toISOString(),
              }
            : null
        );
      }
    }, Math.min(delay, 1000));

    return () => clearTimeout(timer);
  }, [activeRun, objectivePrompt, onGenerateComplete, onRecordUnknownOutcome, simulateTimeout]);

  const startGeneration = () => {
    if (!aiPermitted) return;
    if (generationMode === 'BYOK' && (!consentAccepted || !activeByok)) return;

    const runId = createIdempotencyKey('run');
    const idemKey = createIdempotencyKey('idem_strat');
    setActiveRun({
      id: runId,
      workspace_id: brand.workspace_id,
      brand_id: brand.id,
      workflow: 'STRATEGY_GENERATION',
      status: 'RUNNING',
      progress: {
        stage: 'GENERATING_STRATEGY',
        message: 'Preparing your strategy proposal',
      },
      provider: generationMode === 'MOCK' ? 'MOCK' : activeByok?.provider ?? 'GOOGLE_GEMINI',
      model_name: generationMode === 'MOCK' ? 'mock-strategist-v1' : selectedModel,
      is_mock: generationMode === 'MOCK',
      idempotency_key: idemKey,
      poll_attempt: 0,
      current_backoff_ms: BACKOFF_SCHEDULE[0],
      backoff_schedule: BACKOFF_SCHEDULE,
      started_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      proposal_id: null,
      error_code: null,
    });
  };

  return (
    <div className="space-y-6">
      {/* Compact Single-Row Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4D8C8] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#2C2621]">
            Strategy Studio
          </h1>
          <p className="text-sm text-[#6B5F55]">
            Quarterly content plans grounded in your verified Brand Profile (Memory v
            {latestMemory?.version_number ?? 1}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!aiEnabled && (
            <span className="text-[12px] font-medium text-[#8C2D19] bg-[#F8E4E1] border border-[#E5C2BC] px-3 py-1.5 rounded-full">
              Workspace AI disabled
            </span>
          )}
          <button
            type="button"
            disabled={!aiPermitted || activeRun?.status === 'RUNNING'}
            onClick={() => setShowGenPanel((v) => !v)}
            className="px-5 py-2.5 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-[13px] font-semibold inline-flex items-center gap-2 transition-opacity cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Create Strategy</span>
          </button>
        </div>
      </div>

      {/* Synchronous Bounded Generation & Recovery Polling Panel */}
      {(showGenPanel || (activeRun && activeRun.status !== 'COMPLETED')) && (
        <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[12px] font-medium text-[#A8442A]">
                Synchronous Bounded Run · Grounded in Memory v{latestMemory?.version_number ?? 1}
              </p>
              <h2 className="text-lg font-bold text-[#2C2621] mt-0.5">
                Draft a Strategy Version
              </h2>
            </div>

            <div className="inline-flex p-1 rounded-full bg-[#F6EFE6] border border-[#E4D8C8]">
              <button
                type="button"
                onClick={() => setGenerationMode('MOCK')}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium transition-colors cursor-pointer ${
                  generationMode === 'MOCK'
                    ? 'bg-[#F5E2B8] text-[#593E0A]'
                    : 'text-[#6B5F55]'
                }`}
              >
                Mock Provider (Demo)
              </button>
              <button
                type="button"
                onClick={() => setGenerationMode('BYOK')}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium transition-colors cursor-pointer ${
                  generationMode === 'BYOK'
                    ? 'bg-[#A8442A] text-white'
                    : 'text-[#6B5F55]'
                }`}
              >
                BYOK Hosted Provider
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#2C2621] mb-1.5">
              What should this strategy prioritize?
            </label>
            <textarea
              rows={2}
              value={objectivePrompt}
              onChange={(e) => setObjectivePrompt(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-sm"
            />
          </div>

          {generationMode === 'BYOK' ? (
            <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4 space-y-3">
              <div className="flex items-start gap-2.5 text-xs text-[#2C2621]">
                <ShieldAlert className="w-4 h-4 text-[#593E0A] shrink-0 mt-0.5" />
                <div className="space-y-1 flex-1">
                  <p className="font-semibold">BYOK Cost &amp; Allowlist Confirmation</p>
                  <p className="text-[#6B5F55] leading-relaxed">
                    {activeByok
                      ? `Uses encrypted key ••••${activeByok.last_four} (${activeByok.provider}). BYOK charges your provider account, not ZORA's. Runs synchronously inside the HTTP request.`
                      : 'No active BYOK key configured. Add a key in Workspace Settings or use Mock Provider.'}
                  </p>
                </div>
              </div>

              {activeByok && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#6B5F55] mb-1">
                      Allowlisted Model
                    </label>
                    <select
                      value={selectedModel}
                      onChange={(e) => {
                        setSelectedModel(e.target.value);
                        setConsentAccepted(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] text-xs font-medium"
                    >
                      {allowlistedForProvider.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-[#6B5F55] cursor-pointer self-end pb-2">
                    <input
                      type="checkbox"
                      checked={simulateTimeout}
                      onChange={(e) => setSimulateTimeout(e.target.checked)}
                      className="accent-[#A8442A]"
                    />
                    <span>Simulate ambiguous provider timeout</span>
                  </label>
                </div>
              )}

              {activeByok && (
                <label className="flex items-center gap-2 text-xs text-[#2C2621] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentAccepted}
                    onChange={(e) => setConsentAccepted(e.target.checked)}
                    className="accent-[#A8442A]"
                  />
                  <span>
                    I confirm calling {selectedModel} via my BYOK key (charges apply on my provider
                    account) and saving as an unapproved DRAFT.
                  </span>
                </label>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-[#F5E2B8] border border-[#E5CE9A] p-3.5 text-xs text-[#593E0A]">
              <strong>MOCK OUTPUT Mode:</strong> Generates a deterministic illustrative draft
              clearly labelled <span className="font-mono">MOCK OUTPUT</span> without calling a
              live hosted model.
            </div>
          )}

          {/* Live Recovery Polling Status (no SSE) */}
          {activeRun && activeRun.status === 'RUNNING' && (
            <div className="rounded-2xl bg-[#F6EFE6] border border-[#E5CE9A] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-medium text-[#A8442A]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {activeRun.status} · {activeRun.progress.message}
                  </span>
                </div>
                <span className="text-[#6B5F55] font-mono text-[11px]">
                  GET /ai-runs/{activeRun.id.slice(0, 12)} · Poll #{activeRun.poll_attempt + 1} (
                  {activeRun.current_backoff_ms / 1000}s)
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {BACKOFF_SCHEDULE.map((ms, idx) => (
                  <div
                    key={ms}
                    className={`py-1.5 px-2 rounded-lg text-center text-[12px] font-medium border ${
                      activeRun.poll_attempt >= idx
                        ? 'bg-[#F5E2B8] border-[#E5CE9A] text-[#593E0A]'
                        : 'bg-[#FFFBF5] border-[#E4D8C8] text-[#6B5F55]'
                    }`}
                  >
                    {ms / 1000}s backoff
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Fail-closed PROVIDER_OUTCOME_UNKNOWN state */}
          {activeRun && activeRun.status === 'FAILED' && (
            <div className="rounded-2xl bg-[#F8E4E1] border border-[#E5C2BC] p-4 space-y-2 text-xs text-[#8C2D19]">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Run Failed Closed · {activeRun.error_code ?? 'FAILED'}
                </span>
              </div>
              <p className="text-[#2C2621] leading-relaxed">{activeRun.error_message}</p>
              <p className="font-mono text-[11px] text-[#6B5F55]">
                Prior Idempotency-Key: {activeRun.idempotency_key} (terminal; click Generate Draft
                to retry with a new key)
              </p>
            </div>
          )}

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setShowGenPanel(false);
                if (activeRun?.status === 'FAILED') setActiveRun(null);
              }}
              className="px-4 py-2 rounded-full border border-[#E4D8C8] bg-[#FFFBF5] text-xs font-medium text-[#6B5F55] cursor-pointer"
            >
              Dismiss
            </button>
            <button
              type="button"
              onClick={startGeneration}
              disabled={
                !aiPermitted ||
                (generationMode === 'BYOK' && (!consentAccepted || !activeByok)) ||
                activeRun?.status === 'RUNNING'
              }
              className="px-5 py-2 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {activeRun?.status === 'FAILED' ? 'Retry with New Idempotency Key' : 'Generate Draft'}
            </button>
          </div>
        </section>
      )}

      {/* Version Selector + Detail Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Version List */}
        <aside className="lg:col-span-4 space-y-3">
          <p className="text-[12px] font-semibold text-[#6B5F55]">
            Immutable Strategy Versions ({strategies.length})
          </p>
          <div className="space-y-2.5">
            {strategies.map((strat) => {
              const selected = selectedStrategy?.id === strat.id;
              return (
                <button
                  key={strat.id}
                  type="button"
                  onClick={() => setSelectedId(strat.id)}
                  className={`w-full text-left rounded-2xl p-4 border transition-colors cursor-pointer space-y-2 ${
                    selected
                      ? 'bg-[#FFFBF5] border-[#A8442A]'
                      : 'bg-[#FFFBF5]/75 border-[#E4D8C8] hover:bg-[#FFFBF5]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base font-bold text-[#2C2621]">
                      {strat.version_label}
                    </span>
                    <StatusTag status={strat.status} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-[#6B5F55]">
                    <span>{strat.brand_memory_version_label}</span>
                    {strat.is_mock_output && <MockOutputBadge />}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right: Selected Strategy Card */}
        {selectedStrategy && (
          <section className="lg:col-span-8 rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4D8C8] pb-5">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-2xl font-bold text-[#2C2621]">
                    {selectedStrategy.version_label}
                  </h2>
                  <StatusTag status={selectedStrategy.status} />
                  {selectedStrategy.is_mock_output && <MockOutputBadge />}
                </div>
                <p className="text-[13px] text-[#6B5F55]">
                  Created by {selectedStrategy.created_by_name} ·{' '}
                  {selectedStrategy.brand_memory_version_label} · {selectedStrategy.model_provider} (
                  {selectedStrategy.model_name})
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAuditDrawer(true)}
                  className="px-3.5 py-2 rounded-full border border-[#E4D8C8] bg-[#F6EFE6] text-[12px] font-medium text-[#6B5F55] hover:text-[#2C2621] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSearch className="w-3.5 h-3.5 text-[#A8442A]" />
                  <span>Plan Details</span>
                </button>
                {selectedStrategy.status === 'DRAFT' && (
                  <button
                    type="button"
                    disabled={!writable}
                    onClick={() => onSubmitForApproval(selectedStrategy.id)}
                    className="px-4 py-2 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Submit for Approval</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={!writable}
                  onClick={() => onCloneNewDraft(selectedStrategy)}
                  className="px-4 py-2 rounded-full border border-[#E4D8C8] bg-[#F6EFE6] hover:bg-[#F5E2B8] text-xs font-semibold text-[#2C2621] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Create New Draft</span>
                </button>
              </div>
            </div>

            {/* Strategic Objective */}
            <div className="space-y-2">
              <h3 className="text-[12px] font-semibold text-[#6B5F55]">
                Objective &amp; Positioning
              </h3>
              <p className="text-[15px] font-semibold text-[#2C2621] leading-relaxed">
                {selectedStrategy.objective}
              </p>
              <p className="text-[14px] text-[#6B5F55] leading-relaxed">
                {selectedStrategy.positioning_note}
              </p>
            </div>

            {/* Content Pillars */}
            <div className="space-y-3">
              <h3 className="text-[12px] font-semibold text-[#6B5F55]">
                Content Pillars &amp; Cadence
              </h3>
              <div className="divide-y divide-[#E4D8C8] border border-[#E4D8C8] rounded-2xl">
                {selectedStrategy.pillars.map((pillar) => (
                  <div
                    key={pillar.title}
                    className="p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <p className="text-sm font-bold text-[#2C2621]">{pillar.title}</p>
                      <p className="text-[13px] text-[#6B5F55]">
                        {pillar.channel_mix} · {pillar.cadence}
                      </p>
                    </div>
                    <span className="text-[12px] font-medium px-3 py-1 rounded-full bg-[#F5E2B8] text-[#593E0A]">
                      {pillar.evidence_anchor}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Guardrails */}
            <div className="space-y-2">
              <h3 className="text-[12px] font-semibold text-[#6B5F55]">Team Guardrails</h3>
              <ul className="space-y-2 text-[14px] text-[#2C2621]">
                {selectedStrategy.guardrails.map((g) => (
                  <li key={g} className="flex items-start gap-2">
                    <FileCheck2 className="w-4 h-4 text-[#263B1E] shrink-0 mt-0.5" />
                    <span>{g}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}
      </div>

      {/* Plan Details Drawer */}
      {showAuditDrawer && selectedStrategy && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#2C2621]/30 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Strategy Plan Details"
        >
          <div className="w-full max-w-lg bg-[#FFFBF5] border-l border-[#E4D8C8] h-full overflow-y-auto p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-4 border-b border-[#E4D8C8] pb-4">
                <div>
                  <p className="text-[12px] font-medium text-[#A8442A]">Immutable Version Provenance</p>
                  <h2 className="text-xl font-bold text-[#2C2621] mt-1">
                    {selectedStrategy.version_label}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAuditDrawer(false)}
                  aria-label="Close plan details"
                  className="p-2 rounded-full border border-[#E4D8C8] bg-[#F6EFE6] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-5 space-y-4 text-xs">
                <div>
                  <p className="text-[#6B5F55] font-medium">Provider &amp; Model</p>
                  <p className="text-[#2C2621] mt-1 font-semibold">
                    {selectedStrategy.model_provider} · {selectedStrategy.model_name}
                  </p>
                </div>
                <div className="border-t border-[#E4D8C8] pt-3">
                  <p className="text-[#6B5F55] font-medium">Brand Memory Snapshot</p>
                  <p className="text-[#2C2621] mt-1">
                    {selectedStrategy.brand_memory_version_label} ({selectedStrategy.brand_memory_version_id})
                  </p>
                </div>
                <div className="border-t border-[#E4D8C8] pt-3">
                  <p className="text-[#6B5F55] font-medium">Prompt Hash</p>
                  <p className="font-mono text-[11px] text-[#2C2621] mt-1 break-all">
                    {selectedStrategy.prompt_hash}
                  </p>
                </div>
                <div className="border-t border-[#E4D8C8] pt-3">
                  <p className="text-[#6B5F55] font-medium">Canonical Payload Hash (SHA-256)</p>
                  <p className="font-mono text-[11px] text-[#2C2621] mt-1 break-all">
                    {selectedStrategy.canonical_payload_hash}
                  </p>
                </div>
                <div className="border-t border-[#E4D8C8] pt-3">
                  <p className="text-[#6B5F55] font-medium">AI Run &amp; Author</p>
                  <p className="text-[#2C2621] mt-1">
                    {selectedStrategy.ai_run_id} · {selectedStrategy.created_by_name} (
                    {selectedStrategy.created_at.slice(0, 10)})
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowAuditDrawer(false)}
              className="w-full py-2.5 px-5 rounded-full bg-[#A8442A] text-white text-xs font-semibold cursor-pointer"
            >
              Close Details
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
