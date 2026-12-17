import { ArrowRight } from 'lucide-react';
import type {
  Brand,
  BrandFactProposal,
  BrandMemoryVersion,
  EvidenceItem,
  KpiMetric,
  StrategyVersion,
} from '../../types/zora';
import { ConfidenceBadge, MockOutputBadge } from '../ui/Badges';

interface OverviewScreenProps {
  userName: string;
  brand: Brand;
  isDemoWorkspace: boolean;
  latestMemoryVersion: BrandMemoryVersion;
  approvedStrategy: StrategyVersion | undefined;
  pendingStrategy: StrategyVersion | undefined;
  pendingProposals: BrandFactProposal[];
  kpis: KpiMetric[];
  evidenceItems: EvidenceItem[];
  onInspectEvidence: (ev: EvidenceItem) => void;
  onNavigate: (
    tab:
      | 'overview'
      | 'brand'
      | 'strategy'
      | 'recommendations'
      | 'experiments'
      | 'approvals'
      | 'settings'
  ) => void;
  onOpenCsvModal: () => void;
}

export function OverviewScreen({
  userName,
  brand,
  isDemoWorkspace,
  latestMemoryVersion,
  approvedStrategy,
  pendingStrategy,
  pendingProposals,
  kpis,
  evidenceItems,
  onInspectEvidence,
  onNavigate,
  onOpenCsvModal,
}: OverviewScreenProps) {
  const firstName = userName.split(' ')[0] || 'Strategist';

  const pendingDecisions = [
    ...(pendingStrategy
      ? [
          {
            id: 'dec_strat',
            title: `Review ${pendingStrategy.version_label}`,
            detail: 'Awaiting team review',
            action: () => onNavigate('approvals'),
          },
        ]
      : []),
    ...(pendingProposals.length > 0
      ? [
          {
            id: 'dec_facts',
            title: `Review ${pendingProposals.length} suggested Brand Fact${
              pendingProposals.length > 1 ? 's' : ''
            }`,
            detail: 'Updates your verified Brand Memory',
            action: () => onNavigate('brand'),
          },
        ]
      : []),
    {
      id: 'dec_content',
      title: 'Schedule next week’s posts',
      detail: 'Complete the content calendar',
      action: () => onNavigate('experiments'),
    },
  ];

  return (
    <div className="space-y-8">
      {/* Warm Hero & Brand Profile Completion */}
      <section className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4 items-stretch">
        <div className="min-w-0 bg-[#FFFBF5] border border-[#E4D8C8] rounded-2xl p-5 flex flex-col justify-between gap-5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="px-3 py-1 rounded-full bg-[#F5E2B8] text-[#593E0A] text-[12px] font-medium">
              Nov 12 – Dec 12, 2026
            </span>
            {isDemoWorkspace && (
              <span className="px-3 py-1 rounded-full bg-[#F6EFE6] border border-[#E4D8C8] text-[#593E0A] text-[12px] font-medium">
                SAMPLE DATA — NOT A REAL BRAND
              </span>
            )}
          </div>
          <div>
            <h1 className="font-serif font-semibold text-[clamp(28px,3vw,36px)] leading-tight tracking-[-0.02em] text-[#2C2621]">
              Good morning, {firstName}.
            </h1>
            <p className="text-[15px] sm:text-[16px] text-[#6B5F55] mt-2.5 max-w-2xl leading-relaxed">
              {brand.id === 'brand_vespera' ? (
                <>
                  Your content workspace is ready for the week ahead. Review new ideas, refine drafts,
                  and keep your upcoming posts aligned with the verified brand profile.
                </>
              ) : (
                <>
                  {brand.name} is ready for a new week of content. Review ideas, drafts and the
                  upcoming calendar to keep publishing aligned with your brand profile.
                </>
              )}
            </p>
          </div>
        </div>

        {/* Terracotta Brand Profile Completion Card */}
        <aside className="min-w-0 bg-[#A8442A] text-white rounded-2xl p-5 flex flex-col justify-between gap-5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12px] font-semibold uppercase tracking-wider">
              Brand Profile Completion
            </span>
            <button
              type="button"
              onClick={() => onNavigate('strategy')}
              className="text-[12px] bg-[#FFFBF5] text-[#A8442A] font-semibold px-3 py-0.5 rounded-full hover:opacity-90 transition-opacity cursor-pointer truncate max-w-[170px]"
            >
              {approvedStrategy ? approvedStrategy.version_label : 'Draft Plan'}
            </button>
          </div>

          <div className="flex flex-col gap-3.5 text-[13px]">
            {[
              { label: 'Brand Identity', pct: brand.health_breakdown.identity },
              { label: 'Voice & Tone', pct: brand.health_breakdown.audience },
              { label: 'Content Pillars', pct: brand.health_breakdown.pillars },
            ].map((row) => (
              <div key={row.label}>
                <div className="flex justify-between mb-1.5 font-medium">
                  <span>{row.label}</span>
                  <span className="tabular-nums">{row.pct}%</span>
                </div>
                <div className="h-1.5 bg-white/25 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-white rounded-full"
                    style={{ width: `${row.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-white/20 flex items-center justify-between text-[12px] font-medium text-white/95">
            <button
              type="button"
              onClick={() => onNavigate('brand')}
              className="hover:underline cursor-pointer"
            >
              {latestMemoryVersion?.fact_count ?? 0} verified brand facts
            </button>
            <div className="flex items-center gap-2">
              {approvedStrategy?.is_mock_output && (
                <span className="px-2 py-0.5 rounded-full bg-white/20 text-[10px] font-semibold">
                  MOCK OUTPUT
                </span>
              )}
              <span>{approvedStrategy ? 'Approved' : 'Draft'}</span>
            </div>
          </div>
        </aside>
      </section>

      {/* Content Workspace Metric Cards */}
      <section className="grid grid-cols-[repeat(4,minmax(0,1fr))] gap-3">
        {kpis.map((kpi) => {
          const pillClass =
            kpi.delta_tone === 'positive'
              ? 'bg-[#E3EAD8] text-[#263B1E]'
              : kpi.delta_tone === 'amber'
                ? 'bg-[#F5E2B8] text-[#593E0A]'
                : 'bg-[#F6EFE6] text-[#6B5F55]';

          const cleanLabel =
            kpi.label === 'TOTAL DRAFTS'
              ? 'Total Drafts'
              : kpi.label === 'CONTENT IDEAS'
                ? 'Content Ideas'
                : kpi.label === 'PLANNED POSTS'
                  ? 'Planned Posts'
                  : kpi.label === 'UPCOMING POSTS'
                    ? 'Upcoming Posts'
                    : kpi.label;

          return (
            <div
              key={kpi.id}
              className="bg-[#FFFBF5] border border-[#E4D8C8] rounded-xl p-4 flex flex-col justify-between gap-2.5 min-w-0 overflow-hidden"
            >
              <span className="text-[12px] font-medium text-[#6B5F55]">{cleanLabel}</span>
              <p
                className={`font-serif font-semibold text-[30px] tabular-nums tracking-[-0.02em] leading-none ${
                  kpi.is_missing ? 'text-[#593E0A] italic' : 'text-[#2C2621]'
                }`}
              >
                {kpi.value_display}
              </p>
              <div className="flex flex-col items-start gap-1.5 pt-1">
                <span
                  className={`self-start px-2.5 py-0.5 rounded-full text-[12px] font-medium ${pillClass}`}
                >
                  {kpi.is_missing ? 'Missing (not zero)' : kpi.delta_label}
                </span>
                <span className="text-[12px] text-[#6B5F55] leading-snug">
                  {kpi.denominator_window}
                </span>
              </div>
            </div>
          );
        })}
      </section>

      {/* 3-Column Evidence & Decision Queue Cards */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-[18px] font-bold text-[#2C2621]">
            Content Workspace
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('strategy')}
            className="text-xs font-semibold text-[#A8442A] hover:underline cursor-pointer"
          >
            Open Content Studio →
          </button>
        </div>

        <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-4">
          <article className="bg-[#FFFBF5] rounded-xl p-6 flex flex-col justify-between gap-4 border border-[#E4D8C8]">
            <div>
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#F5E2B8] text-[#593E0A] text-[12px] font-medium">3 drafts</span>
                {pendingStrategy?.is_mock_output && <MockOutputBadge />}
              </div>
              <h3 className="text-[17px] font-bold text-[#2C2621] text-balance leading-snug">Recent Drafts</h3>
              <p className="text-[14px] text-[#6B5F55] mt-2 leading-relaxed">
                {pendingStrategy?.version_label ?? 'Your latest strategy draft'} is ready for review and refinement.
              </p>
            </div>
            <button type="button" onClick={() => onNavigate('strategy')} className="text-[12px] font-semibold text-[#2C2621] hover:text-[#A8442A] cursor-pointer inline-flex items-center gap-1">
              <span>Open drafts</span><ArrowRight className="w-3 h-3" />
            </button>
          </article>

          <article className="bg-[#FFFBF5] rounded-xl p-6 flex flex-col justify-between gap-4 border border-[#E4D8C8]">
            <div>
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#E3EAD8] text-[#263B1E] text-[12px] font-medium">{pendingProposals.length} suggestions</span>
              </div>
              <h3 className="text-[17px] font-bold text-[#2C2621] text-balance leading-snug">Content Suggestions</h3>
              <p className="text-[14px] text-[#6B5F55] mt-2 leading-relaxed">
                New hooks, captions and post ideas aligned with your verified Brand Profile.
              </p>
            </div>
            <button type="button" onClick={() => onNavigate('recommendations')} className="text-[12px] font-semibold text-[#2C2621] hover:text-[#A8442A] cursor-pointer inline-flex items-center gap-1">
              <span>Explore ideas</span><ArrowRight className="w-3 h-3" />
            </button>
          </article>

          <article className="bg-[#FFFBF5] rounded-xl p-6 flex flex-col justify-between gap-4 border border-[#E4D8C8]">
            <div>
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#F6EFE6] border border-[#E4D8C8] text-[#2C2621] text-[12px] font-medium">5 upcoming</span>
              </div>
              <h3 className="text-[17px] font-bold text-[#2C2621] text-balance leading-snug">Upcoming Posts</h3>
              <p className="text-[14px] text-[#6B5F55] mt-2 leading-relaxed">
                Review the next scheduled posts and prepare final captions or exports.
              </p>
            </div>
            <button type="button" onClick={() => onNavigate('experiments')} className="text-[12px] font-semibold text-[#2C2621] hover:text-[#A8442A] cursor-pointer inline-flex items-center gap-1">
              <span>Open calendar</span><ArrowRight className="w-3 h-3" />
            </button>
          </article>
        </div>
      </section>
    </div>
  );
}
