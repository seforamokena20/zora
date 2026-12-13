import type { ConfidenceLevel, EvidenceRole, MemberRole, StrategyStatus } from '../../types/zora';

export function ConfidenceBadge({ level }: { level: ConfidenceLevel }) {
  if (level === 'LOW') {
    return (
      <span
        className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-[#E3EAD8] text-[#263B1E] whitespace-nowrap shrink-0"
        title="Exploratory observational association only — never causal"
      >
        Low confidence
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-[#F5E2B8] text-[#593E0A] whitespace-nowrap shrink-0"
      title="Sample size or metadata gate unmet"
    >
      Insufficient data
    </span>
  );
}

export function StatusTag({
  status,
}: {
  status: StrategyStatus | 'PENDING' | 'APPROVED' | 'REJECTED' | 'CHANGES_REQUESTED' | 'DRAFT';
}) {
  const map: Record<string, { bg: string; text: string; border: string; label: string }> = {
    APPROVED: {
      bg: 'bg-[#E3EAD8]',
      text: 'text-[#263B1E]',
      border: 'border-[#C6D4B4]',
      label: 'Approved',
    },
    PENDING_APPROVAL: {
      bg: 'bg-[#F5E2B8]',
      text: 'text-[#593E0A]',
      border: 'border-[#E5CE9A]',
      label: 'Pending approval',
    },
    PENDING: {
      bg: 'bg-[#F5E2B8]',
      text: 'text-[#593E0A]',
      border: 'border-[#E5CE9A]',
      label: 'Pending review',
    },
    DRAFT: {
      bg: 'bg-[#F6EFE6]',
      text: 'text-[#6B5F55]',
      border: 'border-[#E4D8C8]',
      label: 'Draft',
    },
    REJECTED: {
      bg: 'bg-[#F8E4E1]',
      text: 'text-[#8C2D19]',
      border: 'border-[#E5C2BC]',
      label: 'Rejected',
    },
    CHANGES_REQUESTED: {
      bg: 'bg-[#F5E2B8]',
      text: 'text-[#593E0A]',
      border: 'border-[#E5CE9A]',
      label: 'Changes requested',
    },
    SUPERSEDED: {
      bg: 'bg-[#F6EFE6]',
      text: 'text-[#6B5F55]',
      border: 'border-[#E4D8C8]',
      label: 'Superseded',
    },
  };
  const style = map[status] ?? map.DRAFT;
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium border whitespace-nowrap shrink-0 ${style.bg} ${style.text} ${style.border}`}
    >
      {style.label}
    </span>
  );
}

export function RoleTag({ role }: { role: MemberRole }) {
  const labels: Record<MemberRole, string> = {
    OWNER: 'Owner',
    ADMIN: 'Admin',
    EDITOR: 'Editor',
    VIEWER: 'Viewer',
  };
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-[#F5E2B8] text-[#593E0A] border border-[#E5CE9A] whitespace-nowrap shrink-0">
      {labels[role]}
    </span>
  );
}

export function EvidenceRoleTag({ role }: { role: EvidenceRole }) {
  const styles: Record<EvidenceRole, { cls: string; label: string }> = {
    SUPPORTS: {
      cls: 'bg-[#E3EAD8] text-[#263B1E] border-[#C6D4B4]',
      label: 'Supports',
    },
    QUALIFIES: {
      cls: 'bg-[#F6EFE6] text-[#2C2621] border-[#E4D8C8]',
      label: 'Qualifies',
    },
    CONTRADICTS: {
      cls: 'bg-[#F5E2B8] text-[#593E0A] border-[#E5CE9A]',
      label: 'Contradicts',
    },
  };
  const item = styles[role];
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium border whitespace-nowrap shrink-0 ${item.cls}`}
    >
      {item.label}
    </span>
  );
}
