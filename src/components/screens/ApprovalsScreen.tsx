import { useState } from 'react';
import { Check, FileSearch, RotateCcw, ShieldAlert, X } from 'lucide-react';
import type {
  ApprovalItem,
  ApprovalSubjectType,
  MemberRole,
  Workspace,
} from '../../types/zora';
import { canApproveItem } from '../../lib/api-client';
import { StatusTag } from '../ui/Badges';

interface ApprovalsScreenProps {
  workspace: Workspace;
  currentUserId: string;
  role: MemberRole;
  approvals: ApprovalItem[];
  onDecide: (
    approvalId: string,
    decision: 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED',
    note: string
  ) => void;
}

const SUBJECT_LABELS: Record<ApprovalSubjectType, string> = {
  STRATEGY_VERSION: 'Strategy',
  RECOMMENDATION: 'Recommendation',
  EXPERIMENT: 'Experiment',
};

export function ApprovalsScreen({
  workspace,
  currentUserId,
  role,
  approvals,
  onDecide,
}: ApprovalsScreenProps) {
  const [typeFilter, setTypeFilter] = useState<'ALL' | ApprovalSubjectType>('ALL');
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [expandedProofId, setExpandedProofId] = useState<string | null>(null);

  const visible = approvals.filter((item) =>
    typeFilter === 'ALL' ? true : item.subject_type === typeFilter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4D8C8] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#2C2621]">
            Approvals Inbox
          </h1>
          <p className="text-sm text-[#6B5F55]">
            {workspace.member_count > 1
              ? `Multi-member workspace (${workspace.member_count} members) · Self-approval disabled; non-author EDITOR limited to low-risk Strategy/Recommendation.`
              : 'Solo workspace (1 active member) · Self-approval enabled for low-risk non-executing drafts.'}
          </p>
        </div>

        <div className="inline-flex p-1 rounded-full bg-[#FFFBF5] border border-[#E4D8C8]">
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'STRATEGY_VERSION', label: 'Strategy' },
              { id: 'RECOMMENDATION', label: 'Recommendations' },
              { id: 'EXPERIMENT', label: 'Experiments' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTypeFilter(t.id)}
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                typeFilter === t.id
                  ? 'bg-[#F5E2B8] text-[#593E0A]'
                  : 'text-[#6B5F55] hover:text-[#2C2621]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-8 text-sm text-[#6B5F55]">
          No items waiting in this workspace inbox.
        </div>
      ) : (
        <div className="space-y-5">
          {visible.map((item) => {
            const check = canApproveItem({
              role,
              subjectType: item.subject_type,
              isLowRisk: item.is_low_risk,
              workspaceMemberCount: workspace.member_count,
              requesterUserId: item.requested_by_user_id,
              currentUserId,
            });
            const noteValue = notesById[item.id] ?? '';
            const proofOpen = expandedProofId === item.id;

            return (
              <article
                key={item.id}
                className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-7 space-y-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4D8C8] pb-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#F6EFE6] border border-[#E4D8C8] text-[12px] font-medium text-[#6B5F55]">
                        {SUBJECT_LABELS[item.subject_type]} · {item.subject_version}
                      </span>
                      <StatusTag status={item.status} />
                      {item.is_low_risk && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#F6EFE6] text-[11px] font-medium text-[#6B5F55]">
                          Low risk
                        </span>
                      )}
                    </div>
                    <h2 className="text-xl font-bold text-[#2C2621]">{item.subject_title}</h2>
                    <p className="text-[13px] text-[#6B5F55]">
                      Submitted by {item.requested_by_name}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setExpandedProofId(proofOpen ? null : item.id)}
                    className="px-3 py-1.5 rounded-full bg-[#F6EFE6] border border-[#E4D8C8] text-[12px] font-medium text-[#6B5F55] hover:text-[#2C2621] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileSearch className="w-3.5 h-3.5 text-[#A8442A]" />
                    <span>{proofOpen ? 'Hide Hash & Version' : 'View Hash & Version'}</span>
                  </button>
                </div>

                {proofOpen && (
                  <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4 text-xs text-[#6B5F55] space-y-1.5">
                    <p>
                      <strong className="text-[#2C2621]">Subject:</strong> {item.subject_type} (
                      {item.subject_id}) · Version {item.subject_version}
                    </p>
                    <p className="font-mono text-[11px] break-all">
                      <strong className="font-sans text-[#2C2621]">Canonical Payload SHA-256:</strong>{' '}
                      {item.payload_hash}
                    </p>
                    <p>
                      <strong className="text-[#2C2621]">Submitted:</strong>{' '}
                      {item.created_at.slice(0, 10)}
                      {item.expires_at ? ` · Expires ${item.expires_at.slice(0, 10)}` : ''}
                    </p>
                  </div>
                )}

                {/* Activity History */}
                <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4 space-y-2.5">
                  <p className="text-[12px] font-semibold text-[#6B5F55]">Activity Log</p>
                  <div className="space-y-2">
                    {item.audit_trail.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex flex-wrap items-baseline justify-between gap-2 text-[13px]"
                      >
                        <p className="text-[#2C2621]">
                          <span className="font-semibold text-[#A8442A]">
                            {entry.action.replace('_', ' ')}
                          </span>{' '}
                          by {entry.actor_name} ({entry.actor_role}) — {entry.note}
                        </p>
                        <span className="text-[12px] text-[#6B5F55]">
                          {entry.timestamp.slice(0, 10)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Pending Actions */}
                {item.status === 'PENDING' && (
                  <div className="space-y-3 pt-1">
                    {!check.allowed && (
                      <div className="rounded-2xl bg-[#F5E2B8] border border-[#E5CE9A] p-3.5 text-xs text-[#593E0A] flex items-start gap-2">
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{check.reason}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        type="text"
                        value={noteValue}
                        onChange={(e) =>
                          setNotesById((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        placeholder="Add an optional review note..."
                        className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-xs"
                      />
                      <button
                        type="button"
                        disabled={!check.allowed}
                        onClick={() =>
                          onDecide(
                            item.id,
                            'APPROVED',
                            noteValue.trim() || 'Verified subject version, payload hash & alignment.'
                          )
                        }
                        className="px-4 py-2 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        disabled={!check.allowed}
                        onClick={() =>
                          onDecide(
                            item.id,
                            'CHANGES_REQUESTED',
                            noteValue.trim() || 'Terminal decision; created new DRAFT version.'
                          )
                        }
                        className="px-4 py-2 rounded-full border border-[#E5CE9A] bg-[#F5E2B8] text-[#593E0A] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Request Changes</span>
                      </button>
                      <button
                        type="button"
                        disabled={!check.allowed}
                        onClick={() =>
                          onDecide(
                            item.id,
                            'REJECTED',
                            noteValue.trim() || 'Rejected during review.'
                          )
                        }
                        className="px-4 py-2 rounded-full border border-[#E5C2BC] bg-[#F8E4E1] text-[#8C2D19] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
