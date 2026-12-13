import { useState } from 'react';
import { ArrowRight, Lock, Send } from 'lucide-react';
import type { EvidenceItem, MemberRole, Recommendation } from '../types/zora';
import { canPerformWrite } from '../lib/api-client';
import { EvidenceRoleTag, StatusTag } from './ui/Badges';

interface RecommendationsScreenProps {
  role: MemberRole;
  recommendations: Recommendation[];
  evidenceItems: EvidenceItem[];
  onInspectEvidence: (ev: EvidenceItem) => void;
  onSubmitForApproval: (recId: string) => void;
}

export function RecommendationsScreen({
  role,
  recommendations,
  evidenceItems,
  onInspectEvidence,
  onSubmitForApproval,
}: RecommendationsScreenProps) {
  const writable = canPerformWrite(role);
  const [filter, setFilter] = useState<'ALL' | 'APPROVED' | 'PENDING_APPROVAL' | 'DRAFT'>(
    'ALL'
  );

  const visible = recommendations.filter((r) =>
    filter === 'ALL' ? true : r.status === filter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4D8C8] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#2C2621]">
            Recommendations
          </h1>
          <p className="text-sm text-[#6B5F55]">
            Verified performance findings stay clearly separated from proposed next steps.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-full bg-[#FFFBF5] border border-[#E4D8C8]">
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'APPROVED', label: 'Approved' },
              { id: 'PENDING_APPROVAL', label: 'Pending' },
              { id: 'DRAFT', label: 'Draft' },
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
      </div>

      {visible.length === 0 ? (
        <div className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-8 text-sm text-[#6B5F55]">
          No recommendations match the selected filter.
        </div>
      ) : (
        <div className="space-y-6">
          {visible.map((rec) => (
            <article
              key={rec.id}
              className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4D8C8] pb-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-xl font-bold text-[#2C2621]">{rec.title}</h2>
                    <StatusTag status={rec.status} />
                    {rec.is_mock_output && (
                      <span className="px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-[#F5E2B8] text-[#593E0A]">
                        Sample Draft
                      </span>
                    )}
                  </div>
                </div>

                {rec.status === 'DRAFT' && (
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
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#263B1E]">
                      <Lock className="w-3.5 h-3.5" />
                      <span>Verified Finding</span>
                    </span>
                    <p className="text-[14px] text-[#2C2621] leading-relaxed">
                      {rec.locked_deterministic_finding}
                    </p>
                  </div>

                  {/* Linked Evidence Items */}
                  <div className="pt-3 border-t border-[#E4D8C8] space-y-2">
                    <p className="text-[12px] font-semibold text-[#6B5F55]">
                      Supporting Evidence
                    </p>
                    <div className="space-y-2">
                      {rec.evidence_links.map((link) => {
                        const ev = evidenceItems.find((e) => e.id === link.evidence_id);
                        if (!ev) return null;
                        return (
                          <div
                            key={`${rec.id}_${link.evidence_id}`}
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

                {/* Pane 2: Proposed Next Step */}
                <div className="rounded-2xl bg-[#FFFBF5] border border-[#E5CE9A] p-5 space-y-3">
                  <span className="inline-block text-[12px] font-semibold text-[#A8442A]">
                    Proposed Next Step · Needs Approval
                  </span>
                  <p className="text-[15px] font-semibold text-[#2C2621] leading-relaxed">
                    {rec.ai_hypothesis}
                  </p>
                  <div className="pt-3 border-t border-[#E4D8C8]">
                    <p className="text-[12px] font-semibold text-[#6B5F55] mb-1">
                      Proposed Rationale
                    </p>
                    <p className="text-[14px] text-[#6B5F55] leading-relaxed">
                      {rec.ai_rationale}
                    </p>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
