import { useState, type ChangeEvent } from 'react';
import { AlertCircle, CheckCircle2, FileSpreadsheet, Upload, X } from 'lucide-react';
import type { CsvImport, CsvImportRow } from '../types/zora';
import { createIdempotencyKey } from '../lib/api-client';

interface CsvImportModalProps {
  isOpen: boolean;
  brandId: string;
  userName: string;
  hasActiveImport: boolean;
  onClose: () => void;
  onCompleteImport: (csvImport: CsvImport, archiveExisting: boolean) => void;
}

const MAX_BYTES = 5 * 1024 * 1024;

const SAMPLE_ROWS: CsvImportRow[] = [
  {
    post_id: 'IG-2026-1201',
    published_at: '2026-10-19',
    channel: 'Instagram',
    format: 'Reel',
    reach: 12450,
    saves: 298,
    engagement_rate: 3.92,
    eligibility: 'MATURE',
  },
  {
    post_id: 'IG-2026-1204',
    published_at: '2026-10-25',
    channel: 'Instagram',
    format: 'Reel',
    reach: 11080,
    saves: 264,
    engagement_rate: 3.68,
    eligibility: 'MATURE',
  },
  {
    post_id: 'IG-2026-1219',
    published_at: '2026-11-28',
    channel: 'Instagram',
    format: 'Reel',
    reach: 8900,
    saves: 150,
    engagement_rate: 3.1,
    eligibility: 'TOO_NEW',
    exclusion_reason: 'Published under 30 days before export date',
  },
  {
    post_id: 'TT-2026-0411',
    published_at: null,
    channel: 'TikTok',
    format: 'Reel',
    reach: 6200,
    saves: 92,
    engagement_rate: 2.4,
    eligibility: 'AGE_UNKNOWN',
    exclusion_reason: 'Missing publication date',
  },
];

function evaluateRowsAgainstDate(rows: CsvImportRow[], observedAt: string): CsvImportRow[] {
  const obsTime = Date.parse(observedAt);
  if (Number.isNaN(obsTime)) return rows;
  return rows.map((row) => {
    if (!row.published_at) {
      return {
        ...row,
        eligibility: 'AGE_UNKNOWN',
        exclusion_reason: 'Missing publication date',
      };
    }
    if (row.reach === null || row.reach === undefined) {
      return {
        ...row,
        eligibility: 'WINDOW_UNKNOWN',
        exclusion_reason: 'Missing reach; cannot compute rate',
      };
    }
    const pubTime = Date.parse(row.published_at);
    const diffDays = (obsTime - pubTime) / (1000 * 60 * 60 * 24);
    if (diffDays < 30) {
      return {
        ...row,
        eligibility: 'TOO_NEW',
        exclusion_reason: `Only ${Math.max(0, Math.floor(diffDays))} days old (30-day minimum)`,
      };
    }
    return {
      ...row,
      eligibility: 'MATURE',
      exclusion_reason: undefined,
    };
  });
}

export function CsvImportModal({
  isOpen,
  brandId,
  userName,
  hasActiveImport,
  onClose,
  onCompleteImport,
}: CsvImportModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [filename, setFilename] = useState<string>('');
  const [fileSize, setFileSize] = useState<number>(0);
  const [parsedRows, setParsedRows] = useState<CsvImportRow[]>([]);
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [observedAt, setObservedAt] = useState<string>('');
  const [mappingVersion, setMappingVersion] = useState<string>('ig_li_unified_v2');
  const [archiveExisting, setArchiveExisting] = useState<boolean>(false);

  if (!isOpen) return null;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setSizeError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_BYTES) {
      setSizeError(
        `File rejected (${(file.size / (1024 * 1024)).toFixed(2)} MB). Maximum CSV upload size is 5.00 MB.`
      );
      return;
    }

    const text = await file.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const rows: CsvImportRow[] =
      lines.length > 1
        ? lines.slice(1, 26).map((line, idx) => {
            const cols = line.split(',').map((c) => c.trim());
            const reachVal = cols[4] ? Number(cols[4]) : null;
            const savesVal = cols[5] ? Number(cols[5]) : null;
            const engVal = cols[6] ? Number(cols[6]) : null;
            return {
              post_id: cols[0] || `CSV-ROW-${idx + 1}`,
              published_at: cols[1] || null,
              channel:
                cols[2] === 'LinkedIn' || cols[2] === 'TikTok' ? cols[2] : 'Instagram',
              format:
                cols[3] === 'Carousel' ||
                cols[3] === 'Static Image' ||
                cols[3] === 'Founder Text'
                  ? cols[3]
                  : 'Reel',
              reach: reachVal !== null && !Number.isNaN(reachVal) ? reachVal : null,
              saves: savesVal !== null && !Number.isNaN(savesVal) ? savesVal : null,
              engagement_rate: engVal !== null && !Number.isNaN(engVal) ? engVal : null,
              eligibility: 'MATURE',
            };
          })
        : SAMPLE_ROWS;

    setFilename(file.name);
    setFileSize(file.size);
    setParsedRows(rows);
  };

  const loadSampleCsv = () => {
    setSizeError(null);
    setFilename('vespera_reels_supplement_dec13.csv');
    setFileSize(18_420);
    setParsedRows(SAMPLE_ROWS);
  };

  const evaluatedRows = observedAt
    ? evaluateRowsAgainstDate(parsedRows, observedAt)
    : parsedRows;

  const matureCount = evaluatedRows.filter((r) => r.eligibility === 'MATURE').length;
  const tooNewCount = evaluatedRows.filter((r) => r.eligibility === 'TOO_NEW').length;
  const ageUnknownCount = evaluatedRows.filter((r) => r.eligibility === 'AGE_UNKNOWN').length;
  const windowUnknownCount = evaluatedRows.filter(
    (r) => r.eligibility === 'WINDOW_UNKNOWN'
  ).length;

  const handleFinalize = () => {
    const record: CsvImport = {
      id: createIdempotencyKey('csv'),
      brand_id: brandId,
      filename,
      file_size_bytes: fileSize,
      observed_at: observedAt,
      mapping_version: mappingVersion,
      status: 'ACTIVE',
      total_rows: evaluatedRows.length,
      mature_count: matureCount,
      too_new_count: tooNewCount,
      age_unknown_count: ageUnknownCount,
      window_unknown_count: windowUnknownCount,
      imported_at: new Date().toISOString(),
      imported_by: userName,
      rows: evaluatedRows,
    };
    onCompleteImport(record, archiveExisting);
    setStep(1);
    setObservedAt('');
    setFilename('');
    setParsedRows([]);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C2621]/40 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Bounded CSV Import Stepper"
    >
      <div className="w-full max-w-2xl rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-6">
        <div className="flex items-start justify-between gap-4 border-b border-[#E4D8C8] pb-4">
          <div>
            <p className="text-[12px] font-medium text-[#A8442A]">
              Step {step} of 3 · 5 MB max file limit
            </p>
            <h2 className="text-2xl font-bold text-[#2C2621] mt-1">
              Import Social Performance CSV
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-full border border-[#E4D8C8] bg-[#F6EFE6] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Stepper Indicator */}
        <div className="grid grid-cols-3 gap-2 text-[12px] font-medium">
          {[
            { num: 1, label: '1. Upload CSV' },
            { num: 2, label: '2. Export Date & Map' },
            { num: 3, label: '3. Maturity Summary' },
          ].map((item) => (
            <div
              key={item.num}
              className={`py-2 px-3 rounded-xl border text-center ${
                step === item.num
                  ? 'bg-[#F5E2B8] border-[#E5CE9A] text-[#593E0A]'
                  : step > item.num
                    ? 'bg-[#E3EAD8] border-[#C6D4B4] text-[#263B1E]'
                    : 'bg-[#F6EFE6] border-[#E4D8C8] text-[#6B5F55]'
              }`}
            >
              {item.label}
            </div>
          ))}
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-dashed border-[#E5CE9A] bg-[#F6EFE6] p-6 text-center space-y-3">
              <FileSpreadsheet className="w-8 h-8 text-[#A8442A] mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#2C2621]">
                  Upload a platform CSV export (Instagram, LinkedIn, or TikTok)
                </p>
                <p className="text-xs text-[#6B5F55]">
                  Files up to 5 MB are supported.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <label className="px-4 py-2 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Choose CSV File</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={loadSampleCsv}
                  className="px-4 py-2 rounded-full border border-[#E4D8C8] bg-[#FFFBF5] hover:bg-[#F5E2B8] text-xs font-semibold text-[#2C2621] cursor-pointer"
                >
                  Load Sample Reels CSV
                </button>
              </div>
            </div>

            {sizeError && (
              <div className="rounded-xl border border-[#E5C2BC] bg-[#F8E4E1] p-3.5 text-xs text-[#8C2D19] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{sizeError}</span>
              </div>
            )}

            {parsedRows.length > 0 && (
              <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4 space-y-3">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span className="text-[#2C2621]">{filename}</span>
                  <span className="text-[#6B5F55]">
                    {(fileSize / 1024).toFixed(1)} KB · {parsedRows.length} rows ready
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[#E4D8C8] text-[#6B5F55]">
                        <th className="py-1.5 pr-3">Post ID</th>
                        <th className="py-1.5 pr-3">Published</th>
                        <th className="py-1.5 pr-3">Channel</th>
                        <th className="py-1.5 pr-3">Format</th>
                        <th className="py-1.5 text-right">Reach</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4D8C8]">
                      {parsedRows.slice(0, 4).map((r) => (
                        <tr key={r.post_id}>
                          <td className="py-1.5 pr-3 font-medium">{r.post_id}</td>
                          <td className="py-1.5 pr-3 text-[#6B5F55]">
                            {r.published_at ?? 'Missing'}
                          </td>
                          <td className="py-1.5 pr-3">{r.channel}</td>
                          <td className="py-1.5 pr-3">{r.format}</td>
                          <td className="py-1.5 text-right">{r.reach ?? 'Missing'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-full border border-[#E4D8C8] text-xs font-medium text-[#6B5F55] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={parsedRows.length === 0}
                onClick={() => setStep(2)}
                className="px-5 py-2 rounded-full bg-[#A8442A] text-white text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                Continue to Export Date
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#F5E2B8] border border-[#E5CE9A] p-4 text-xs text-[#593E0A] leading-relaxed">
              <strong>Export Observation Date Required:</strong> Zora never guesses or silently
              defaults the export date. Enter the exact date this CSV was exported so the 30-day
              post maturity filter stays accurate.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#2C2621] mb-1.5">
                  CSV Export Date (observed_at) *
                </label>
                <input
                  type="date"
                  required
                  value={observedAt}
                  onChange={(e) => setObservedAt(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#2C2621] mb-1.5">
                  Column Mapping Template
                </label>
                <select
                  value={mappingVersion}
                  onChange={(e) => setMappingVersion(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-sm"
                >
                  <option value="ig_li_unified_v2">Instagram + LinkedIn Unified</option>
                  <option value="ig_insights_raw_v1">Instagram Insights Export</option>
                  <option value="tiktok_creator_v1">TikTok Creator Export</option>
                </select>
              </div>
            </div>

            {hasActiveImport && (
              <label className="flex items-start gap-2.5 rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={archiveExisting}
                  onChange={(e) => setArchiveExisting(e.target.checked)}
                  className="mt-0.5 accent-[#A8442A]"
                />
                <span className="text-[#2C2621] leading-relaxed">
                  <strong>Archive &amp; Re-import:</strong> Archive the previous active dataset and
                  replace it with this corrected mapping while keeping full audit history.
                </span>
              </label>
            )}

            <div className="flex justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2 rounded-full border border-[#E4D8C8] text-xs font-medium text-[#6B5F55] cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                disabled={!observedAt}
                onClick={() => setStep(3)}
                className="px-5 py-2 rounded-full bg-[#A8442A] text-white text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                Check 30-Day Maturity
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl bg-[#E3EAD8] border border-[#C6D4B4] p-3.5">
                <p className="text-[12px] font-medium text-[#263B1E]">Mature (30+ days)</p>
                <p className="font-serif text-2xl font-semibold text-[#2C2621] tabular-nums mt-1">
                  {matureCount}
                </p>
              </div>
              <div className="rounded-2xl bg-[#F5E2B8] border border-[#E5CE9A] p-3.5">
                <p className="text-[12px] font-medium text-[#593E0A]">Too new (&lt; 30d)</p>
                <p className="font-serif text-2xl font-semibold text-[#2C2621] tabular-nums mt-1">
                  {tooNewCount}
                </p>
              </div>
              <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-3.5">
                <p className="text-[12px] font-medium text-[#6B5F55]">Missing date</p>
                <p className="font-serif text-2xl font-semibold text-[#2C2621] tabular-nums mt-1">
                  {ageUnknownCount}
                </p>
              </div>
              <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-3.5">
                <p className="text-[12px] font-medium text-[#6B5F55]">Missing reach</p>
                <p className="font-serif text-2xl font-semibold text-[#2C2621] tabular-nums mt-1">
                  {windowUnknownCount}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] divide-y divide-[#E4D8C8] max-h-56 overflow-y-auto">
              {evaluatedRows.map((row) => (
                <div
                  key={row.post_id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <span className="font-semibold text-[#2C2621]">{row.post_id}</span>
                    <span className="text-[#6B5F55] ml-2">
                      {row.channel} · {row.format}
                    </span>
                    {row.exclusion_reason && (
                      <p className="text-[11px] text-[#593E0A] mt-0.5">{row.exclusion_reason}</p>
                    )}
                  </div>
                  <span
                    className={`text-[12px] font-medium px-2.5 py-0.5 rounded-full ${
                      row.eligibility === 'MATURE'
                        ? 'bg-[#E3EAD8] text-[#263B1E]'
                        : 'bg-[#F5E2B8] text-[#593E0A]'
                    }`}
                  >
                    {row.eligibility === 'MATURE' ? 'Mature' : 'Excluded'}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="px-4 py-2 rounded-full border border-[#E4D8C8] text-xs font-medium text-[#6B5F55] cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                onClick={handleFinalize}
                className="px-5 py-2.5 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Save Dataset ({observedAt})</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
