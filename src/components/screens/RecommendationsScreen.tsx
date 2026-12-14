import { useState } from 'react';
import { ArrowRight, Lock, Play, Send, ShieldCheck } from 'lucide-react';
import type {
  AnalysisResult,
  ByokCredential,
  EvidenceItem,
  MemberRole,
  Recommendation,
} from '../../types/zora';
import {
  canInvokeAi,
  canPerformWrite,
  validateModelRecommendationText,
} from '../../lib/api-client';
import {
  ConfidenceBadge,
  EvidenceRoleTag,
  MockOutputBadge,
  StatusTag,
} from '../ui/Badges';

interface RecommendationsScreenProps {
  role: MemberRole;
  aiEnabled: boolean;
  recommendations: Recommendation[];
  analyses: AnalysisResult[];
  evidenceItems: EvidenceItem[];
  byokKeys: ByokCredential[];
  onInspectEvidence: (ev: EvidenceItem) => void;
  onGenerateRecommendation: (params: {
    analysis: AnalysisResult;
    isMock: boolean;
    providerLabel: string;
    modelName: string;
  }) => void;
  onSubmitForApproval: (recId: string) => void;
}

export function RecommendationsScreen({
  role,
  aiEnabled,
  recommendations,
  analyses,
  evidenceItems,
  byokKeys,
  onInspectEvidence,
  onGenerateRecommendation,
  onSubmitForApproval,
}: RecommendationsScreenProps) {
  const writable = canPerformWrite(role);
  const aiPermitted = canInvokeAi(role, aiEnabled);
  const activeByok = byokKeys.find((k) => k.status === 'ACTIVE');

  const [filter, setFilter] = useState<
    'ALL' | 'APPROVED' | 'PENDING_APPROVAL' | 'PROPOSED'
  >('ALL');
  const [showGenPanel, setShowGenPanel] = useState(false);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string>(
    analyses[0]?.id ?? ''
  );
  const [genMode, setGenMode] = useState<'MOCK' | 'BYOK'>('MOCK');

  const visible = recommendations.filter((r) =>
    filter === 'ALL' ? true : r.status === filter
  );

  const selectedAnalysis =
    analyses.find((a) => a.id === selectedAnalysisId) ?? analyses[0];

  const handleGenerate = () => {
    if (!aiPermitted || !selectedAnalysis) return;
    if (genMode === 'BYOK' && !activeByok) return;
    onGenerateRecommendation({
      analysis: selectedAnalysis,
      isMock: genMode === 'MOCK',
      providerLabel: genMode === 'MOCK' ? 'MOCK' : activeByok?.provider ?? 'GOOGLE_GEMINI',
      modelName: genMode === 'MOCK' ? 'mock-strategist-v1' : 'gemini-2.5-flash',
    });
    setShowGenPanel(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4D8C8] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#2C2621]">
            Recommendations
          </h1>
          <p className="text-sm text-[#6B5F55]">
            Deterministic findings from stored analysis results stay locked and separate from
            allowlist-validated AI hypotheses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex p-1 rounded-full bg-[#FFFBF5] border border-[#E4D8C8]">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'APPROVED', label: 'Approved' },
                { id: 'PENDING_APPROVAL', label: 'Pending' },
                { id: 'PROPOSED', label: 'Proposed' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  filter === tab.id
                    ? 'bg-[#F5E2B8] text-[#593E0A]'
                    : 'text-[#6B5F55] hover:text-[#2C2621]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={!aiPermitted || analyses.length === 0}
            onClick={() => setShowGenPanel((v) => !v)}
            className="px-4 py-2 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Generate Recommendation</span>
          </button>
        </div>
      </div>

      {/* Generate Recommendation Panel (§9.4) */}
      {showGenPanel && selectedAnalysis && (
        <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium text-[#A8442A]">
                Evidence Truth Rule · Template Finding + Validated Hypothesis
              </p>
              <h2 className="text-lg font-bold text-[#2C2621]">
                Generate Recommendation Proposal
              </h2>
            </div>

            <div className="inline-flex p-1 rounded-full bg-[#F6EFE6] border border-[#E4D8C8]">
              <button
                type="button"
                onClick={() => setGenMode('MOCK')}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium cursor-pointer ${
                  genMode === 'MOCK' ? 'bg-[#F5E2B8] text-[#593E0A]' : 'text-[#6B5F55]'
                }`}
              >
                Mock Provider
              </button>
              <button
                type="button"
                disabled={!activeByok}
                onClick={() => setGenMode('BYOK')}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium cursor-pointer disabled:opacity-45 ${
                  genMode === 'BYOK' ? 'bg-[#A8442A] text-white' : 'text-[#6B5F55]'
                }`}
              >
                BYOK Key
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#2C2621] mb-1.5">
                Immutable Analysis Result Source
              </label>
              <select
                value={selectedAnalysis.id}
                onChange={(e) => setSelectedAnalysisId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-xs font-medium"
              >
                {analyses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} ({a.confidence_label})
                  </option>
                ))}
              </select>
            </div>
            <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-3.5 text-xs text-[#6B5F55] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#263B1E] shrink-0" />
              <span>
                {selectedAnalysis.confidence_label === 'INSUFFICIENT'
                  ? 'INSUFFICIENT analysis: output stays descriptive-only with data collection steps.'
                  : 'NestJS locks the numeric finding; AI prose is validated against numeric/comparative allowlists.'}
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowGenPanel(false)}
              className="px-4 py-2 rounded-full border border-[#E4D8C8] text-xs font-medium text-[#6B5F55] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleGenerate}
              className="px-5 py-2 rounded-full bg-[#A8442A] text-white text-xs font-semibold cursor-pointer"
            >
              Run &amp; Validate Proposal
            </button>
          </div>
        </section>
      )}

      {visible.length === 0 ? (
        <div className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-8 text-sm text-[#6B5F55]">
          No recommendations match the selected filter.
        </div>
      ) : (
        <div className="space-y-6">
          {visible.map((rec) => {
            const validation = validateModelRecommendationText({
              hypothesis: rec.ai_hypothesis,
              rationale: rec.ai_rationale,
              suggestedAction: rec.suggested_action,
              allowedNumbers: ['1', '5', '20', '30'],
            });

            return (
              <article
                key={rec.id}
                className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4D8C8] pb-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-xl font-bold text-[#2C2621]">{rec.title}</h2>
                      <StatusTag status={rec.status} />
                      <ConfidenceBadge level={rec.confidence_label} />
                      {rec.is_mock_output && <MockOutputBadge />}
                    </div>
                    <p className="text-[12px] text-[#6B5F55]">
                      {rec.model_provider} ({rec.model_name}) · {rec.confidence_method_version} ·{' '}
                      <span className="font-mono">{rec.prompt_hash}</span>
                    </p>
                  </div>

                  {rec.status === 'PROPOSED' && (
                    <button
                      type="button"
                      disabled={!writable}
                      onClick={() => onSubmitForApproval(rec.id)}
                      className="px-4 py-2 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Submit for Approval</span>
                    </button>
                  )}
                </div>

                {/* Dual-Pane Separation */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
                  {/* Pane 1: Locked Deterministic Finding */}
                  <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-5 space-y-4 flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#263B1E]">
                          <Lock className="w-3.5 h-3.5" />
                          <span>Verified Finding</span>
                        </span>
                        <span className="font-mono text-[10px] text-[#6B5F55]">
                          {rec.template_source}
                        </span>
                      </div>
                      <p className="text-[14px] text-[#2C2621] leading-relaxed">
                        {rec.locked_deterministic_finding}
                      </p>
                    </div>

                    {/* Linked Evidence Items */}
                    <div className="pt-3 border-t border-[#E4D8C8] space-y-2">
                      <p className="text-[12px] font-semibold text-[#6B5F55]">
                        Cited Reusable Evidence
                      </p>
                      <div className="space-y-2">
                        {rec.evidence_links.map((link) => {
                          const ev = evidenceItems.find((e) => e.id === link.evidence_id);
                          if (!ev) return null;
                          return (
                            <div
                              key={`${rec.id}_${link.evidence_id}_${link.role}`}
                              className="flex items-center justify-between gap-2 bg-[#FFFBF5] rounded-xl border border-[#E4D8C8] px-3 py-2 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <EvidenceRoleTag role={link.role} />
                                <span className="font-medium text-[#2C2621] truncate">
                                  {ev.title}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => onInspectEvidence(ev)}
                                className="text-[#A8442A] hover:underline font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                              >
                                <span>Inspect</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Pane 2: Proposed Next Step (AI-Authored, Allowlist-Validated) */}
                  <div className="rounded-2xl bg-[#FFFBF5] border border-[#E5CE9A] p-5 space-y-3 flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-block text-[12px] font-semibold text-[#A8442A]">
                          AI Hypothesis &amp; Proposed Action
                        </span>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                            validation.valid
                              ? 'bg-[#E3EAD8] text-[#263B1E]'
                              : 'bg-[#F8E4E1] text-[#8C2D19]'
                          }`}
                        >
                          {validation.valid ? 'Allowlist verified' : 'Claim policy warning'}
                        </span>
                      </div>
                      <p className="text-[15px] font-semibold text-[#2C2621] leading-relaxed">
                        {rec.ai_hypothesis}
                      </p>
                      <div className="pt-2 border-t border-[#E4D8C8]">
                        <p className="text-[12px] font-semibold text-[#6B5F55] mb-1">
                          Rationale &amp; Suggested Action
                        </p>
                        <p className="text-[13px] text-[#6B5F55] leading-relaxed">
                          {rec.ai_rationale}
                        </p>
                        <p className="text-[13px] text-[#2C2621] font-medium mt-2">
                          Action: {rec.suggested_action}
                        </p>
                      </div>
                    </div>

                    {rec.limitations.length > 0 && (
                      <div className="pt-3 border-t border-[#E4D8C8] text-[12px] text-[#593E0A]">
                        <p className="font-semibold mb-1">Limitations</p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {rec.limitations.map((lim) => (
                            <li key={lim}>{lim}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
