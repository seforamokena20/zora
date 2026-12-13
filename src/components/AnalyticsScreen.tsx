import { useState } from 'react';
import { AlertTriangle, Archive, BarChart3, Info, Upload } from 'lucide-react';
import type { AnalysisResult, Brand, CsvImport, MemberRole } from '../types/zora';
import { canPerformWrite } from '../lib/api-client';
import { ConfidenceBadge } from './ui/Badges';

interface AnalyticsScreenProps {
  brand: Brand;
  role: MemberRole;
  analyses: AnalysisResult[];
  csvImports: CsvImport[];
  onOpenCsvModal: () => void;
  onArchiveImport: (importId: string) => void;
}

export function AnalyticsScreen({
  brand,
  role,
  analyses,
  csvImports,
  onOpenCsvModal,
  onArchiveImport,
}: AnalyticsScreenProps) {
  const writable = canPerformWrite(role);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string>(
    analyses[0]?.id ?? ''
  );
  const [simulateBudgetExceeded, setSimulateBudgetExceeded] = useState(false);

  const selectedAnalysis =
    analyses.find((a) => a.id === selectedAnalysisId) ?? analyses[0];

  const displayStatus = simulateBudgetExceeded
    ? 'NOT_COMPUTED'
    : selectedAnalysis?.status ?? 'INSUFFICIENT';

  return (
    <div className="space-y-6">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4D8C8] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#2C2621]">
            Analytics
          </h1>
          <p className="text-sm text-[#6B5F55]">
            Format comparisons for {brand.name} run only after each group reaches 20 mature posts
            (30+ days old).
          </p>
        </div>

        <button
          type="button"
          disabled={!writable}
          onClick={onOpenCsvModal}
          className="px-5 py-2.5 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Import CSV</span>
        </button>
      </div>

      {/* Analysis Selector + NOT_COMPUTED Preview Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {analyses.map((an) => (
            <button
              key={an.id}
              type="button"
              onClick={() => {
                setSelectedAnalysisId(an.id);
                setSimulateBudgetExceeded(false);
              }}
              className={`px-4 py-2 rounded-full text-[12px] font-medium border transition-colors cursor-pointer ${
                selectedAnalysis?.id === an.id && !simulateBudgetExceeded
                  ? 'bg-[#F5E2B8] border-[#E5CE9A] text-[#593E0A]'
                  : 'bg-[#FFFBF5] border-[#E4D8C8] text-[#6B5F55] hover:text-[#2C2621]'
              }`}
            >
              {an.title}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-[12px] font-medium text-[#6B5F55] bg-[#FFFBF5] border border-[#E4D8C8] px-3.5 py-2 rounded-full cursor-pointer">
          <input
            type="checkbox"
            checked={simulateBudgetExceeded}
            onChange={(e) => setSimulateBudgetExceeded(e.target.checked)}
            className="accent-[#A8442A]"
          />
          <span>Preview hourly limit state</span>
        </label>
      </div>

      {/* Main Comparison Card */}
      {selectedAnalysis && (
        <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4D8C8] pb-5">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-bold text-[#2C2621]">{selectedAnalysis.title}</h2>
                {displayStatus === 'NOT_COMPUTED' ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-[#F8E4E1] text-[#8C2D19] border border-[#E5C2BC]">
                    Not computed · Budget exceeded
                  </span>
                ) : (
                  <ConfidenceBadge level={selectedAnalysis.confidence} />
                )}
              </div>
              <p className="text-[13px] text-[#6B5F55]">
                {selectedAnalysis.dataset_label} · {selectedAnalysis.observation_window}
              </p>
            </div>
          </div>

          {displayStatus === 'NOT_COMPUTED' ? (
            <div className="rounded-2xl bg-[#F8E4E1] border border-[#E5C2BC] p-6 space-y-2.5">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-[#8C2D19] shrink-0 mt-0.5" />
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-[#8C2D19]">
                    Comparison Paused — Hourly Limit Reached
                  </h3>
                  <p className="text-sm text-[#2C2621] leading-relaxed">
                    Separate from sample size: this workspace reached its hourly compute limit
                    before format intervals could finish. Wait for the next reset or narrow the
                    channel filter.
                  </p>
                </div>
              </div>
            </div>
          ) : displayStatus === 'INSUFFICIENT' ? (
            <div className="space-y-6">
              <div className="rounded-2xl bg-[#F5E2B8] border border-[#E5CE9A] p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold text-[#593E0A]">
                    Needs More Posts · {selectedAnalysis.group_a.eligible_n} /{' '}
                    {selectedAnalysis.group_a.required_n} mature posts
                  </p>
                  <span className="text-[12px] font-medium text-[#593E0A]">
                    Waiting for 20 mature posts
                  </span>
                </div>
                <p className="text-sm text-[#2C2621] leading-relaxed">
                  {selectedAnalysis.guidance}
                </p>
              </div>

              {/* Exact Exclusions */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4">
                  <p className="text-[12px] font-medium text-[#6B5F55]">
                    Too new (&lt; 30 days)
                  </p>
                  <p className="font-serif text-2xl font-semibold text-[#2C2621] mt-1 tabular-nums">
                    {selectedAnalysis.exclusions.too_new}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4">
                  <p className="text-[12px] font-medium text-[#6B5F55]">Missing post date</p>
                  <p className="font-serif text-2xl font-semibold text-[#2C2621] mt-1 tabular-nums">
                    {selectedAnalysis.exclusions.age_unknown}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4">
                  <p className="text-[12px] font-medium text-[#6B5F55]">Missing reach window</p>
                  <p className="font-serif text-2xl font-semibold text-[#2C2621] mt-1 tabular-nums">
                    {selectedAnalysis.exclusions.window_unknown}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4">
                  <p className="text-[12px] font-medium text-[#6B5F55]">Unconfirmed tags</p>
                  <p className="font-serif text-2xl font-semibold text-[#2C2621] mt-1 tabular-nums">
                    {selectedAnalysis.exclusions.unconfirmed_tags}
                  </p>
                </div>
              </div>

              {/* Descriptive Medians & IQRs without ranking */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[selectedAnalysis.group_a, selectedAnalysis.group_b].map((group) => (
                  <div
                    key={group.label}
                    className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-5 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-bold text-[#2C2621]">{group.label}</p>
                      <span className="text-[12px] font-medium text-[#6B5F55]">
                        {group.eligible_n} / {group.required_n} posts
                      </span>
                    </div>
                    <p className="font-serif text-3xl font-semibold text-[#2C2621] tabular-nums tracking-[-0.02em]">
                      {group.median_engagement_pct.toFixed(2)}%
                    </p>
                    <p className="text-[12px] text-[#6B5F55] tabular-nums">
                      Typical range (IQR): {group.iqr_low_pct.toFixed(2)}% –{' '}
                      {group.iqr_high_pct.toFixed(2)}% · Median saves: {group.median_saves}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-6 grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
                <div>
                  <p className="text-[12px] font-medium text-[#6B5F55]">
                    Estimated Median Lift
                  </p>
                  <p className="font-serif text-4xl font-semibold text-[#A8442A] tabular-nums tracking-[-0.02em] mt-1">
                    +{selectedAnalysis.hodges_lehmann_shift_pct?.toFixed(2)} pp
                  </p>
                </div>
                <div>
                  <p className="text-[12px] font-medium text-[#6B5F55]">95% Confidence Range</p>
                  <p className="text-lg font-bold text-[#2C2621] tabular-nums mt-1">
                    +{selectedAnalysis.ci_95_low_pct?.toFixed(2)}% to +
                    {selectedAnalysis.ci_95_high_pct?.toFixed(2)}%
                  </p>
                </div>
                <div className="text-[13px] text-[#6B5F55] leading-relaxed">
                  {selectedAnalysis.guidance}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[selectedAnalysis.group_a, selectedAnalysis.group_b].map((group) => (
                  <div
                    key={group.label}
                    className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-5 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-bold text-[#2C2621]">{group.label}</p>
                      <span className="text-[12px] font-medium text-[#263B1E]">
                        {group.eligible_n} mature posts
                      </span>
                    </div>
                    <p className="font-serif text-3xl font-semibold text-[#2C2621] tabular-nums tracking-[-0.02em]">
                      {group.median_engagement_pct.toFixed(2)}%
                    </p>
                    <p className="text-[12px] text-[#6B5F55] tabular-nums">
                      Typical range (IQR): {group.iqr_low_pct.toFixed(2)}% –{' '}
                      {group.iqr_high_pct.toFixed(2)}% · Median saves: {group.median_saves}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* CSV Import Ledger */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#A8442A]" />
            <h2 className="text-[18px] font-bold text-[#2C2621]">
              Imported CSV Datasets ({csvImports.length})
            </h2>
          </div>
        </div>

        <div className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] divide-y divide-[#E4D8C8]">
          {csvImports.map((imp) => (
            <div
              key={imp.id}
              className="p-5 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-sm font-semibold text-[#2C2621]">{imp.filename}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                      imp.status === 'ACTIVE'
                        ? 'bg-[#E3EAD8] text-[#263B1E]'
                        : 'bg-[#F6EFE6] text-[#6B5F55]'
                    }`}
                  >
                    {imp.status === 'ACTIVE' ? 'Active' : 'Archived'}
                  </span>
                </div>
                <p className="text-[12px] text-[#6B5F55] tabular-nums">
                  Exported {imp.observed_at} · {imp.mature_count} mature · {imp.too_new_count} too
                  new · {imp.age_unknown_count + imp.window_unknown_count} missing metadata
                </p>
              </div>

              {imp.status === 'ACTIVE' && (
                <button
                  type="button"
                  disabled={!writable}
                  onClick={() => onArchiveImport(imp.id)}
                  className="px-3.5 py-1.5 rounded-full border border-[#E4D8C8] hover:bg-[#F6EFE6] text-[12px] font-medium text-[#6B5F55] hover:text-[#2C2621] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Archive Mapping</span>
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs text-[#6B5F55]">
          <Info className="w-3.5 h-3.5 shrink-0" />
          <span>
            Archived imports stay auditable while corrected uploads re-check post maturity against
            your export date.
          </span>
        </div>
      </section>
    </div>
  );
}
