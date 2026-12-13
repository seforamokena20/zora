import { useMemo, useState } from 'react';
import { Calculator, FlaskConical, Link2 } from 'lucide-react';
import type { CsvImport, Experiment, MemberRole } from '../types/zora';
import { canPerformWrite } from '../lib/api-client';
import { StatusTag } from './ui/Badges';

interface ExperimentsScreenProps {
  role: MemberRole;
  experiments: Experiment[];
  csvImports: CsvImport[];
  onBindSlot: (experimentId: string, slotId: string, postId: string) => void;
}

export function ExperimentsScreen({
  role,
  experiments,
  csvImports,
  onBindSlot,
}: ExperimentsScreenProps) {
  const writable = canPerformWrite(role);
  const activeExperiment = experiments[0];

  const [baselineRate, setBaselineRate] = useState<string>('3.1');
  const [mdePct, setMdePct] = useState<number>(20);
  const [weeklyCadence, setWeeklyCadence] = useState<number>(4);

  const calcResult = useMemo(() => {
    const p = Number(baselineRate) / 100;
    if (!baselineRate || Number.isNaN(p) || p <= 0 || p >= 1) {
      return {
        status: 'Not Estimable' as const,
        nPerArm: null,
        weeks: null,
        message:
          'A valid baseline save rate above 0% is required before calculating sample size.',
      };
    }
    const delta = p * (mdePct / 100);
    const p2 = Math.min(0.95, p + delta);
    const pooled = (p + p2) / 2;
    const rawN = Math.ceil(
      (7.84 * (2 * pooled * (1 - pooled))) / Math.max(0.00001, (p2 - p) ** 2)
    );
    const boundedN = Math.max(20, rawN);
    const weeks = Math.ceil((boundedN * 2) / Math.max(1, weeklyCadence));

    if (weeks > 26 || boundedN > 1500) {
      return {
        status: 'Inconclusive Horizon' as const,
        nPerArm: boundedN,
        weeks,
        message: `At ${weeklyCadence} posts/week, detecting a ${mdePct}% lift requires ${boundedN} mature posts per variant (~${weeks} weeks, over the 26-week limit). Try testing a larger shift (>= 35%).`,
      };
    }
    return {
      status: 'Estimable' as const,
      nPerArm: boundedN,
      weeks,
      message: `Requires ${boundedN} mature posts per variant (${boundedN * 2} total) over ~${weeks} weeks at ${weeklyCadence} planned slots/week.`,
    };
  }, [baselineRate, mdePct, weeklyCadence]);

  const importedPosts = useMemo(
    () => csvImports.flatMap((imp) => imp.rows),
    [csvImports]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4D8C8] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#2C2621]">
            Experiments
          </h1>
          <p className="text-sm text-[#6B5F55]">
            Plan sample sizes honestly and bind published posts to pre-assigned test slots.
          </p>
        </div>
      </div>

      {/* Deterministic Sample-Size & Duration Calculator */}
      <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-2.5">
          <Calculator className="w-5 h-5 text-[#A8442A]" />
          <h2 className="text-lg font-bold text-[#2C2621]">
            Sample-Size &amp; Timeline Planner
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          <div>
            <label className="block text-xs font-semibold text-[#2C2621] mb-1.5">
              Baseline Save Rate (%)
            </label>
            <input
              type="number"
              step="0.1"
              value={baselineRate}
              onChange={(e) => setBaselineRate(e.target.value)}
              placeholder="e.g. 3.1"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-sm tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#2C2621] mb-1.5">
              Target Relative Lift ({mdePct}%)
            </label>
            <input
              type="range"
              min={10}
              max={60}
              step={5}
              value={mdePct}
              onChange={(e) => setMdePct(Number(e.target.value))}
              className="w-full accent-[#A8442A] mt-2"
            />
            <div className="flex justify-between text-[12px] text-[#6B5F55] mt-1">
              <span>10%</span>
              <span>35%</span>
              <span>60%</span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#2C2621] mb-1.5">
              Weekly Planned Slots ({weeklyCadence}/wk)
            </label>
            <input
              type="range"
              min={1}
              max={10}
              value={weeklyCadence}
              onChange={(e) => setWeeklyCadence(Number(e.target.value))}
              className="w-full accent-[#A8442A] mt-2"
            />
            <div className="flex justify-between text-[12px] text-[#6B5F55] mt-1">
              <span>1/wk</span>
              <span>5/wk</span>
              <span>10/wk</span>
            </div>
          </div>
        </div>

        <div
          className={`rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 ${
            calcResult.status === 'Estimable'
              ? 'bg-[#F6EFE6] border-[#C6D4B4]'
              : 'bg-[#F5E2B8] border-[#E5CE9A]'
          }`}
        >
          <div className="space-y-1 max-w-2xl">
            <p className="text-xs font-bold text-[#2C2621]">Feasibility: {calcResult.status}</p>
            <p className="text-sm text-[#2C2621] leading-relaxed">{calcResult.message}</p>
          </div>
          {calcResult.nPerArm !== null && (
            <div className="flex items-center gap-6 tabular-nums">
              <div>
                <p className="text-[12px] font-medium text-[#6B5F55]">Posts / Variant</p>
                <p className="font-serif text-3xl font-semibold text-[#2C2621]">
                  {calcResult.nPerArm}
                </p>
              </div>
              <div>
                <p className="text-[12px] font-medium text-[#6B5F55]">Duration</p>
                <p className="font-serif text-3xl font-semibold text-[#A8442A]">
                  {calcResult.weeks}w
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Active Experiment & Planned Slots Table */}
      {activeExperiment && (
        <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4D8C8] pb-5">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <FlaskConical className="w-5 h-5 text-[#A8442A]" />
                <h2 className="text-xl font-bold text-[#2C2621]">{activeExperiment.title}</h2>
                <StatusTag status={activeExperiment.approval_status} />
              </div>
              <p className="text-[13px] text-[#6B5F55]">
                Primary Metric: {activeExperiment.primary_metric} · Guardrails:{' '}
                {activeExperiment.guardrail_metrics.join(' / ')}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E4D8C8] text-[12px] font-semibold text-[#6B5F55]">
                  <th className="py-2.5 pr-4">Slot</th>
                  <th className="py-2.5 pr-4">Window</th>
                  <th className="py-2.5 pr-4">Channel</th>
                  <th className="py-2.5 pr-4">Assigned Variant</th>
                  <th className="py-2.5 pr-4">Linked Post</th>
                  <th className="py-2.5 pr-4 text-right">Observed Rate</th>
                  <th className="py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4D8C8] tabular-nums">
                {activeExperiment.planned_slots.map((slot) => (
                  <tr key={slot.id} className="hover:bg-[#F6EFE6]/60">
                    <td className="py-3 pr-4 font-semibold">Slot {slot.slot_number}</td>
                    <td className="py-3 pr-4 text-[#2C2621]">{slot.scheduled_window}</td>
                    <td className="py-3 pr-4 text-[#6B5F55]">{slot.channel}</td>
                    <td className="py-3 pr-4 font-semibold text-[#A8442A]">
                      {slot.assigned_variant}
                    </td>
                    <td className="py-3 pr-4">
                      {slot.bound_post_id ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#2C2621]">
                          <Link2 className="w-3.5 h-3.5 text-[#263B1E]" />
                          {slot.bound_post_id}
                        </span>
                      ) : (
                        <select
                          disabled={!writable}
                          defaultValue=""
                          onChange={(e) => {
                            if (e.target.value) {
                              onBindSlot(activeExperiment.id, slot.id, e.target.value);
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-[#E4D8C8] bg-[#F6EFE6] text-[12px] disabled:opacity-45"
                        >
                          <option value="">Link imported post...</option>
                          {importedPosts.map((p) => (
                            <option key={p.post_id} value={p.post_id}>
                              {p.post_id} ({p.channel})
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-right font-medium">
                      {slot.observed_engagement_pct !== null
                        ? `${slot.observed_engagement_pct.toFixed(2)}%`
                        : '—'}
                    </td>
                    <td className="py-3 text-right">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                          slot.maturity_status === 'MATURE'
                            ? 'bg-[#E3EAD8] text-[#263B1E]'
                            : slot.maturity_status === 'TOO_NEW'
                              ? 'bg-[#F5E2B8] text-[#593E0A]'
                              : 'bg-[#F6EFE6] text-[#6B5F55]'
                        }`}
                      >
                        {slot.maturity_status === 'MATURE'
                          ? 'Mature'
                          : slot.maturity_status === 'TOO_NEW'
                            ? 'Too new'
                            : 'Open'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
