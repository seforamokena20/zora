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
      | 'analytics'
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
  const brandEvidence = evidenceItems.filter((item) => item.brand_id === brand.id);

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
      id: 'dec_csv',
      title:
        brand.id === 'brand_vespera'
          ? 'Import December CSV metrics'
          : 'Import baseline studio CSV export',
      detail:
        brand.id === 'brand_vespera'
          ? '6 more mature Reels needed for exploratory comparison'
          : '11 more mature posts needed for exploratory comparison',
      action: onOpenCsvModal,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Warm Hero & Terracotta Brand Health */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 bg-[#FFFBF5] border border-[#E4D8C8] rounded-3xl p-8 flex flex-col justify-between gap-6">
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
            <h1 className="font-serif font-semibold text-[36px] sm:text-[44px] leading-tight tracking-[-0.02em] text-[#2C2621]">
              Good morning, {firstName}.
            </h1>
            <p className="text-[15px] sm:text-[16px] text-[#6B5F55] mt-2.5 max-w-2xl leading-relaxed">
              {brand.id === 'brand_vespera' ? (
                <>
                  In the eligible matured-post cohort (30+ days old), educational carousels had a
                  4.62% median engagement rate versus 1.94% for single-image posts across 46 posts
                  (LOW exploratory confidence). Draft proposals stay in review until approved.
                </>
              ) : (
                <>
                  {brand.name} has {kpis.find((k) => k.label === 'MATURE POSTS')?.value_display ?? '0'}{' '}
                  verified mature posts imported. Format comparisons remain paused until at least
                  20 mature posts per group are available.
                </>
              )}
            </p>
          </div>
        </div>

        {/* Terracotta Brand Health Card */}
        <aside className="lg:col-span-4 bg-[#A8442A] text-white rounded-3xl p-8 flex flex-col justify-between gap-5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12px] font-semibold uppercase tracking-wider">
              Brand Health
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
              { label: 'Identity', pct: brand.health_breakdown.identity },
              { label: 'Audience', pct: brand.health_breakdown.audience },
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

      {/* 5 Sun-Washed Metric Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {kpis.map((kpi) => {
          const pillClass =
            kpi.delta_tone === 'positive'
              ? 'bg-[#E3EAD8] text-[#263B1E]'
              : kpi.delta_tone === 'amber'
                ? 'bg-[#F5E2B8] text-[#593E0A]'
                : 'bg-[#F6EFE6] text-[#6B5F55]';

          const cleanLabel =
            kpi.label === 'TOTAL REACH'
              ? 'Total Reach'
              : kpi.label === 'MEDIAN ENGAGEMENT'
                ? 'Median Engagement'
                : kpi.label === 'TOTAL INTERACTIONS'
                  ? 'Total Interactions'
                  : kpi.label === 'MATURE POSTS'
                    ? 'Mature Posts'
                    : kpi.label === 'FOLLOWER DELTA'
                      ? 'Follower Delta'
                      : kpi.label === 'PAID BOOST SPEND'
                        ? 'Paid Boost Spend'
                        : kpi.label;

          return (
            <div
              key={kpi.id}
              className="bg-[#FFFBF5] border border-[#E4D8C8] rounded-2xl p-5 flex flex-col justify-between gap-2.5 min-w-0"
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
            Field Notes &amp; Evidence
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('analytics')}
            className="text-xs font-semibold text-[#A8442A] hover:underline cursor-pointer"
          >
            View Analytics →
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {brandEvidence.map((item) => {
            const isInsufficient = item.confidence === 'INSUFFICIENT';
            const progressPct = Math.min(100, Math.round((item.sample_size / 20) * 100));

            return (
              <article
                key={item.id}
                className={`bg-[#FFFBF5] rounded-2xl p-6 flex flex-col justify-between gap-4 ${
                  isInsufficient
                    ? 'border border-dashed border-[#593E0A]/40'
                    : 'border border-[#E4D8C8]'
                }`}
              >
                <div>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    {isInsufficient ? (
                      <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#F5E2B8] text-[#593E0A] text-[12px] font-medium">
                        Insufficient ({item.sample_size}/20)
                      </span>
                    ) : (
                      <ConfidenceBadge level={item.confidence} />
                    )}
                  </div>
                  <h3 className="text-[17px] font-bold text-[#2C2621] text-balance leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-[14px] text-[#6B5F55] mt-2 leading-relaxed">
                    {item.summary}
                  </p>
                </div>

                <div className="space-y-3">
                  {isInsufficient && (
                    <div className="w-full h-2 bg-[#F6EFE6] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#A8442A] rounded-full"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-[#A8442A] truncate">
                      {item.dataset_provenance}
                    </span>
                    <button
                      type="button"
                      onClick={() => onInspectEvidence(item)}
                      className="text-[12px] font-semibold text-[#2C2621] hover:text-[#A8442A] shrink-0 cursor-pointer inline-flex items-center gap-1"
                    >
                      <span>View Proof</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}

          {/* Third Card: Pending Decisions Summary Card */}
          <article className="bg-[#FFFBF5] border border-[#E4D8C8] rounded-2xl p-6 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#F6EFE6] border border-[#E4D8C8] text-[#2C2621] text-[12px] font-medium">
                  {pendingDecisions.length} open
                </span>
                {pendingStrategy?.is_mock_output && <MockOutputBadge />}
              </div>
              <h3 className="text-[17px] font-bold text-[#2C2621]">Pending Decisions</h3>
              <div className="divide-y divide-[#E4D8C8]">
                {pendingDecisions.map((dec) => (
                  <button
                    key={dec.id}
                    type="button"
                    onClick={dec.action}
                    className="w-full text-left py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2 group cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[#2C2621] group-hover:text-[#A8442A] transition-colors truncate">
                        {dec.title}
                      </p>
                      <p className="text-[12px] text-[#6B5F55] truncate">{dec.detail}</p>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-[#A8442A] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
            <span className="text-[12px] font-medium text-[#A8442A]">Action Queue</span>
          </article>
        </div>
      </section>
    </div>
  );
}
