import { useState } from 'react';
import { AlertTriangle, Archive, BarChart3, Check, Info, Upload, X } from 'lucide-react';
import type { AnalysisResult, Brand, CsvImport, MemberRole } from '../../types/zora';
import { canPerformWrite } from '../../lib/api-client';
import { ConfidenceBadge, StatusTag } from '../ui/Badges';

interface AnalyticsScreenProps {
  brand: Brand;
  role: MemberRole;
  analyses: AnalysisResult[];
  csvImports: CsvImport[];
  onOpenCsvModal: () => void;
  onArchiveImport: (importId: string) => void;
  onDecidePostTag: (importId: string, dedupKey: string, decision: 'CONFIRMED' | 'REJECTED') => void;
}

export function AnalyticsScreen({
  brand,
  role,
  analyses,
  csvImports,
  onOpenCsvModal,
  onArchiveImport,
  onDecidePostTag,
}: AnalyticsScreenProps) {
  const writable = canPerformWrite(role);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string>(
    analyses[0]?.id ?? ''
  );
  const [simulateBudgetExceeded, setSimulateBudgetExceeded] = useState(false);

  const selectedAnalysis =
    analyses.find((a) => a.id === selectedAnalysisId) ?? analyses[0];

  const computationStatus = simulateBudgetExceeded
    ? 'NOT_COMPUTED'
    : selectedAnalysis?.computation_status ?? 'COMPLETED';

  const unconfirmedTagRows = csvImports
    .filter((imp) => imp.status === 'CONFIRMED')
    .flatMap((imp) =>
      imp.rows
        .filter((r) => r.pillar_tag && r.pillar_review_status === 'PENDING')
        .map((r) => ({ importId: imp.id, filename: imp.filename, row: r }))
    );

  return (
    <div className="space-y-6">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4D8C8] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#2C2621]">
            Performance Analytics
          </h1>
          <p className="text-sm text-[#6B5F55]">
            Deterministic descriptive summaries &amp; exploratory comparisons for {brand.name} (
            <span className="font-mono text-xs">exploratory-location-shift-v1</span> · 20 mature
            posts/group minimum).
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
          <span>Preview NOT_COMPUTED (budget cap)</span>
        </label>
      </div>

      {/* Main Comparison Card */}
      {selectedAnalysis ? (
        <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4D8C8] pb-5">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-bold text-[#2C2621]">{selectedAnalysis.title}</h2>
                {computationStatus === 'NOT_COMPUTED' ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[12px] font-medium bg-[#F8E4E1] text-[#8C2D19] border border-[#E5C2BC]">
                    NOT_COMPUTED · ANALYSIS_BUDGET_EXCEEDED
                  </span>
                ) : (
                  <ConfidenceBadge level={selectedAnalysis.confidence_label} />
                )}
              </div>
              <p className="text-[13px] text-[#6B5F55]">
                {selectedAnalysis.dataset_label} · {selectedAnalysis.observation_window} ·{' '}
                {selectedAnalysis.metric_definition_version}
              </p>
            </div>
            <span className="font-mono text-[11px] text-[#6B5F55]">
              {selectedAnalysis.cohort_definition_version} · {selectedAnalysis.analysis_code_version}
            </span>
          </div>

          {computationStatus === 'NOT_COMPUTED' ? (
            <div className="space-y-5">
              <div className="rounded-2xl bg-[#F8E4E1] border border-[#E5C2BC] p-6 space-y-2.5">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-[#8C2D19] shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <h3 className="text-base font-bold text-[#8C2D19]">
                      NOT_COMPUTED — ANALYSIS_BUDGET_EXCEEDED
                    </h3>
                    <p className="text-sm text-[#2C2621] leading-relaxed">
                      Distinct from INSUFFICIENT evidence: the sample may be adequate, but the
                      exploratory calculation exceeded its deterministic compute/grid budget and was
                      not run. Descriptive summaries below remain preserved.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          ) : selectedAnalysis.confidence_label === 'INSUFFICIENT' ? (
            <div className="space-y-6">
              <div className="rounded-2xl bg-[#F5E2B8] border border-[#E5CE9A] p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold text-[#593E0A]">
                    INSUFFICIENT · {selectedAnalysis.group_a.eligible_n} /{' '}
                    {selectedAnalysis.group_a.required_n} mature posts in smaller group
                  </p>
                  <span className="text-[12px] font-medium text-[#593E0A]">
                    Exploratory comparison withheld
                  </span>
                </div>
                <p className="text-sm text-[#2C2621] leading-relaxed">
                  {selectedAnalysis.guidance}
                </p>
                <p className="text-xs text-[#593E0A] font-medium pt-1">
                  {selectedAnalysis.next_collection_guidance}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-6 grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
                <div>
                  <p className="text-[12px] font-medium text-[#6B5F55]">
                    Hodges–Lehmann Location Shift
                  </p>
                  <p className="font-serif text-4xl font-semibold text-[#A8442A] tabular-nums tracking-[-0.02em] mt-1">
                    +{selectedAnalysis.hodges_lehmann_shift_pct?.toFixed(2)} pp
                  </p>
                </div>
                <div>
                  <p className="text-[12px] font-medium text-[#6B5F55]">
                    95% Rank-Sum Interval (Exploratory)
                  </p>
                  <p className="text-lg font-bold text-[#2C2621] tabular-nums mt-1">
                    +{selectedAnalysis.ci_95_low_pct?.toFixed(2)}% to +
                    {selectedAnalysis.ci_95_high_pct?.toFixed(2)}%
                  </p>
                  <p className="text-[11px] text-[#6B5F55] mt-0.5">
                    {selectedAnalysis.test_mode}
                    {selectedAnalysis.p_value_exploratory !== null
                      ? ` · descriptive p=${selectedAnalysis.p_value_exploratory}`
                      : ''}
                  </p>
                </div>
                <div className="text-[13px] text-[#6B5F55] leading-relaxed">
                  {selectedAnalysis.guidance}
                </div>
              </div>

              {(selectedAnalysis.temporal_imbalance_warning ||
                selectedAnalysis.follower_confounder_note) && (
                <div className="rounded-2xl bg-[#F5E2B8]/70 border border-[#E5CE9A] p-4 text-xs text-[#593E0A] space-y-1">
                  {selectedAnalysis.temporal_imbalance_warning && (
                    <p>
                      <strong>Temporal note:</strong> {selectedAnalysis.temporal_imbalance_warning}
                    </p>
                  )}
                  <p>
                    <strong>Shape &amp; Confounders:</strong> {selectedAnalysis.common_shape_note}{' '}
                    {selectedAnalysis.follower_confounder_note}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Exclusions & Descriptive Layer (always shown) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4">
              <p className="text-[12px] font-medium text-[#6B5F55]">TOO_NEW (&lt; 30 days)</p>
              <p className="font-serif text-2xl font-semibold text-[#2C2621] mt-1 tabular-nums">
                {selectedAnalysis.exclusions.too_new}
              </p>
            </div>
            <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4">
              <p className="text-[12px] font-medium text-[#6B5F55]">AGE_UNKNOWN</p>
              <p className="font-serif text-2xl font-semibold text-[#2C2621] mt-1 tabular-nums">
                {selectedAnalysis.exclusions.age_unknown}
              </p>
            </div>
            <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4">
              <p className="text-[12px] font-medium text-[#6B5F55]">WINDOW_UNKNOWN</p>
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

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[selectedAnalysis.group_a, selectedAnalysis.group_b].map((group) => (
              <div
                key={group.label}
                className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-5 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold text-[#2C2621]">{group.label}</p>
                  <span
                    className={`text-[12px] font-medium ${
                      group.eligible_n >= group.required_n
                        ? 'text-[#263B1E]'
                        : 'text-[#593E0A]'
                    }`}
                  >
                    {group.eligible_n} / {group.required_n} mature posts
                  </span>
                </div>
                <p className="font-serif text-3xl font-semibold text-[#2C2621] tabular-nums tracking-[-0.02em]">
                  {group.median_engagement_pct.toFixed(2)}%
                </p>
                <p className="text-[12px] text-[#6B5F55] tabular-nums">
                  IQR: {group.iqr_low_pct.toFixed(2)}%–{group.iqr_high_pct.toFixed(2)}% · Min/Max:{' '}
                  {group.min_pct.toFixed(2)}%–{group.max_pct.toFixed(2)}% · Missing:{' '}
                  {group.missing_count} · Median saves: {group.median_saves}
                </p>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-8 space-y-2">
          <h2 className="text-lg font-bold text-[#2C2621]">
            INSUFFICIENT — No exploratory comparisons available yet
          </h2>
          <p className="text-sm text-[#6B5F55]">
            Import a CSV with at least 20 mature posts (&ge; 30 complete days old at observed_at)
            per comparison group to compute an exploratory location-shift summary.
          </p>
        </section>
      )}

      {/* Human Confirmation Gate for AI-Suggested Post Tags (§5.6) */}
      {unconfirmedTagRows.length > 0 && (
        <section className="rounded-3xl bg-[#FFFBF5] border border-[#E5CE9A] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#2C2621]">
                Pending Post Tag Confirmations ({unconfirmedTagRows.length})
              </h2>
              <p className="text-xs text-[#6B5F55]">
                AI-suggested pillar classifications remain excluded from comparisons until
                human-confirmed (§5.6).
              </p>
            </div>
          </div>

          <div className="divide-y divide-[#E4D8C8] border border-[#E4D8C8] rounded-2xl bg-[#F6EFE6]">
            {unconfirmedTagRows.map(({ importId, row }) => (
              <div
                key={`${importId}_${row.dedup_key}`}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <span className="font-semibold text-[#2C2621]">{row.post_id}</span>
                  <span className="text-[#6B5F55] ml-2">
                    {row.channel} · {row.format} · Suggested pillar:{' '}
                    <strong>{row.pillar_tag}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!writable}
                    onClick={() => onDecidePostTag(importId, row.dedup_key, 'CONFIRMED')}
                    className="px-3 py-1 rounded-full bg-[#A8442A] text-white font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                  >
                    <Check className="w-3 h-3" />
                    <span>Confirm</span>
                  </button>
                  <button
                    type="button"
                    disabled={!writable}
                    onClick={() => onDecidePostTag(importId, row.dedup_key, 'REJECTED')}
                    className="px-3 py-1 rounded-full bg-[#FFFBF5] border border-[#E4D8C8] text-[#6B5F55] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                  >
                    <X className="w-3 h-3" />
                    <span>Reject</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* CSV Import Ledger */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#A8442A]" />
            <h2 className="text-[18px] font-bold text-[#2C2621]">
              CSV Import Ledger ({csvImports.length})
            </h2>
          </div>
        </div>

        <div className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] divide-y divide-[#E4D8C8]">
          {csvImports.length === 0 ? (
            <div className="p-6 text-sm text-[#6B5F55]">
              No CSV datasets imported yet for {brand.name}.
            </div>
          ) : (
            csvImports.map((imp) => (
              <div
                key={imp.id}
                className="p-5 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-sm font-semibold text-[#2C2621]">{imp.filename}</span>
                    <StatusTag
                      status={imp.status === 'CONFIRMED' ? 'ACTIVE' : 'ARCHIVED'}
                    />
                    <span className="font-mono text-[11px] text-[#6B5F55]">
                      {imp.mapping_version}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#6B5F55] tabular-nums">
                    observed_at {imp.observed_at} · {imp.mature_count} mature · {imp.too_new_count}{' '}
                    TOO_NEW · {imp.age_unknown_count} AGE_UNKNOWN · {imp.window_unknown_count}{' '}
                    WINDOW_UNKNOWN · {imp.unconfirmed_tag_count} unconfirmed tags
                  </p>
                </div>

                {imp.status === 'CONFIRMED' && (
                  <button
                    type="button"
                    disabled={!writable}
                    onClick={() => onArchiveImport(imp.id)}
                    className="px-3.5 py-1.5 rounded-full border border-[#E4D8C8] hover:bg-[#F6EFE6] text-[12px] font-medium text-[#6B5F55] hover:text-[#2C2621] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>Archive Import</span>
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-[#6B5F55]">
          <Info className="w-3.5 h-3.5 shrink-0" />
          <span>
            Cumulative snapshots are point-in-time values and are never summed across different{' '}
            <span className="font-mono">observed_at</span> dates. To correct a column mapping,
            archive the old import and confirm a new one.
          </span>
        </div>
      </section>
    </div>
  );
}
