import { X } from 'lucide-react';
import type { EvidenceItem } from '../../types/zora';
import { ConfidenceBadge } from '../ui/Badges';

interface EvidenceDrawerProps {
  evidence: EvidenceItem | null;
  isDemoWorkspace?: boolean;
  onClose: () => void;
}

export function EvidenceDrawer({
  evidence,
  isDemoWorkspace = false,
  onClose,
}: EvidenceDrawerProps) {
  if (!evidence) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#2C2621]/30 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Evidence inspection drawer"
    >
      <div className="w-full max-w-lg bg-[#F6EFE6] border-l border-[#E4D8C8] h-full overflow-y-auto p-6 sm:p-8 flex flex-col justify-between gap-6">
        <div className="space-y-6">
          <div className="flex items-start justify-between gap-4 border-b border-[#E4D8C8] pb-4">
            <div className="space-y-1">
              <p className="text-[12px] font-medium uppercase tracking-wider text-[#6B5F55]">
                Reusable Evidence Item
              </p>
              <h2 className="text-xl font-semibold tracking-[-0.01em] text-[#2C2621]">
                {evidence.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close evidence drawer"
              className="p-2 rounded-full border border-[#E4D8C8] bg-[#FFFBF5] hover:bg-[#F6EFE6] text-[#2C2621] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {isDemoWorkspace && (
            <p className="text-[11px] font-semibold text-[#593E0A] bg-[#F5E2B8] border border-[#E5CE9A] px-3 py-1 rounded-full inline-block">
              SAMPLE DATA — NOT A REAL BRAND
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <ConfidenceBadge level={evidence.confidence} />
            <span className="text-xs font-medium text-[#6B5F55]">
              {evidence.sample_size} mature posts analyzed
            </span>
          </div>

          <div className="rounded-xl bg-[#FFFBF5] border border-[#E4D8C8] p-5 space-y-3">
            <p className="text-xs font-semibold text-[#6B5F55]">
              Deterministic Observation Summary
            </p>
            <p className="text-sm leading-relaxed text-[#2C2621]">{evidence.summary}</p>
          </div>

          <div className="rounded-xl bg-[#F6EFE6] border border-[#E4D8C8] p-5 space-y-4 text-xs">
            <div className="space-y-1">
              <p className="font-semibold text-[#6B5F55]">Evidence Key &amp; Analysis Result</p>
              <p className="font-mono text-[11px] text-[#2C2621] break-all">
                {evidence.evidence_key} · {evidence.analysis_result_id}
              </p>
            </div>
            <div className="border-t border-[#E4D8C8] pt-3 space-y-1">
              <p className="font-semibold text-[#6B5F55]">
                Dataset &amp; Date Window
              </p>
              <p className="text-[#2C2621]">{evidence.dataset_provenance}</p>
              <p className="text-[#6B5F55]">{evidence.observation_window}</p>
            </div>
            <div className="border-t border-[#E4D8C8] pt-3 space-y-1">
              <p className="font-semibold text-[#6B5F55]">
                Metric Definition &amp; Policy
              </p>
              <p className="text-[#2C2621] leading-relaxed">{evidence.metric_definition}</p>
            </div>
          </div>

          <div className="rounded-xl border border-[#E5CE9A] bg-[#F5E2B8] p-4 text-xs text-[#593E0A] leading-relaxed">
            Policy: Evidence items are generated from stored immutable{' '}
            <span className="font-mono">analysis_results</span> before any recommendation cites
            them. MVP observational comparisons carry <strong>LOW</strong> or{' '}
            <strong>INSUFFICIENT</strong> confidence only—never causal or confirmatory claims.
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 px-5 rounded-full bg-[#A8442A] hover:bg-[#8F3721] text-white text-sm font-medium transition-colors cursor-pointer"
        >
          Close
        </button>
      </div>
    </div>
  );
}
