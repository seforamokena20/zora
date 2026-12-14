import { useMemo, useState, type FormEvent } from 'react';
import { Calculator, FlaskConical, Link2, Plus, Send } from 'lucide-react';
import type { CsvImport, Experiment, MemberRole } from '../../types/zora';
import { canPerformWrite } from '../../lib/api-client';
import { StatusTag } from '../ui/Badges';

interface ExperimentsScreenProps {
  role: MemberRole;
  experiments: Experiment[];
  csvImports: CsvImport[];
  onCreateExperiment: (params: {
    title: string;
    hypothesis: string;
    primaryMetric: string;
    guardrailMetrics: string[];
    baselineRatePct: number | null;
    mdeRelativePct: number;
    weeklyCadence: number;
    requiredNPerArm: number | null;
    estimatedWeeks: number | null;
    designStatus: Experiment['design_status'];
    designNote: string;
  }) => void;
  onSubmitExperiment: (experimentId: string) => void;
  onBindSlot: (experimentId: string, slotId: string, postId: string) => void;
}

export function ExperimentsScreen({
  role,
  experiments,
  csvImports,
  onCreateExperiment,
  onSubmitExperiment,
  onBindSlot,
}: ExperimentsScreenProps) {
  const writable = canPerformWrite(role);
  const [selectedExpId, setSelectedExpId] = useState<string>(experiments[0]?.id ?? '');
  const activeExperiment =
    experiments.find((e) => e.id === selectedExpId) ?? experiments[0];

  const [baselineRate, setBaselineRate] = useState<string>('3.1');
  const [mdePct, setMdePct] = useState<number>(20);
  const [weeklyCadence, setWeeklyCadence] = useState<number>(4);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newHypothesis, setNewHypothesis] = useState('');
  const [newMetric, setNewMetric] = useState('30-Day Save Rate (Saves / Reach)');
  const [newGuardrail, setNewGuardrail] = useState('30-Day Hide/Mute Rate (< 0.4%)');

  const calcResult = useMemo(() => {
    const p = Number(baselineRate) / 100;
    if (!baselineRate || Number.isNaN(p) || p <= 0 || p >= 1) {
      return {
        designStatus: 'DESIGN_NOT_ESTIMABLE' as const,
        label: 'DESIGN_NOT_ESTIMABLE',
        nPerArm: null,
        weeks: null,
        message:
          'Baseline rate/variance is inadequate (> 0% required). Returning DESIGN_NOT_ESTIMABLE rather than claiming a powered test.',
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
        designStatus: 'INCONCLUSIVE' as const,
        label: 'Exploratory / High INCONCLUSIVE risk',
        nPerArm: boundedN,
        weeks,
        message: `At ${weeklyCadence} slots/week, detecting a ${mdePct}% lift needs ${boundedN} mature posts per variant (~${weeks} weeks, exceeding 26 weeks). Small brands default to INCONCLUSIVE if sample requirements are unmet.`,
      };
    }
    return {
      designStatus: 'ESTIMABLE' as const,
      label: 'ESTIMABLE (alpha 0.05, 80% power)',
      nPerArm: boundedN,
      weeks,
      message: `Requires ${boundedN} mature posts per variant (${boundedN * 2} total) over ~${weeks} weeks at ${weeklyCadence} planned slots/week.`,
    };
  }, [baselineRate, mdePct, weeklyCadence]);

  const importedPosts = useMemo(
    () => csvImports.flatMap((imp) => imp.rows),
    [csvImports]
  );

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!writable || !newTitle.trim() || !newHypothesis.trim()) return;
    onCreateExperiment({
      title: newTitle.trim(),
      hypothesis: newHypothesis.trim(),
      primaryMetric: newMetric.trim(),
      guardrailMetrics: [newGuardrail.trim()],
      baselineRatePct:
        baselineRate && !Number.isNaN(Number(baselineRate)) ? Number(baselineRate) : null,
      mdeRelativePct: mdePct,
      weeklyCadence,
      requiredNPerArm: calcResult.nPerArm,
      estimatedWeeks: calcResult.weeks,
      designStatus: calcResult.designStatus,
      designNote: calcResult.message,
    });
    setNewTitle('');
    setNewHypothesis('');
    setShowCreateForm(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4D8C8] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#2C2621]">
            Experiments
          </h1>
          <p className="text-sm text-[#6B5F55]">
            Deterministic sample-size planning, pre-publication slot assignment, and manual CSV
            post binding.
          </p>
        </div>

        <button
          type="button"
          disabled={!writable}
          onClick={() => setShowCreateForm((v) => !v)}
          className="px-4 py-2 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Experiment Draft</span>
        </button>
      </div>

      {/* Deterministic Sample-Size & Duration Calculator */}
      <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Calculator className="w-5 h-5 text-[#A8442A]" />
            <h2 className="text-lg font-bold text-[#2C2621]">
              Deterministic Sample-Size &amp; Timeline Planner
            </h2>
          </div>
          <span className="font-mono text-[11px] text-[#6B5F55]">
            two-proportion-z-v2 · 1 primary metric
          </span>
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
            calcResult.designStatus === 'ESTIMABLE'
              ? 'bg-[#F6EFE6] border-[#C6D4B4]'
              : 'bg-[#F5E2B8] border-[#E5CE9A]'
          }`}
        >
          <div className="space-y-1 max-w-2xl">
            <p className="text-xs font-bold text-[#2C2621]">
              Design Status: {calcResult.label}
            </p>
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

        {showCreateForm && (
          <form
            onSubmit={handleCreateSubmit}
            className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-[#2C2621]">
              Create Experiment Draft &amp; Pre-Publication Planned Slots
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#2C2621] mb-1">
                  Experiment Name *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. EXP-05 · Kiln Firing Video vs Carousel"
                  className="w-full px-3 py-2 rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#2C2621] mb-1">
                  Primary Metric (1 per experiment)
                </label>
                <input
                  type="text"
                  required
                  value={newMetric}
                  onChange={(e) => setNewMetric(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#2C2621] mb-1">
                  Hypothesis *
                </label>
                <input
                  type="text"
                  required
                  value={newHypothesis}
                  onChange={(e) => setNewHypothesis(e.target.value)}
                  placeholder="Describe what the two variants test..."
                  className="w-full px-3 py-2 rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#2C2621] mb-1">
                  Pre-Launch Guardrail Metric
                </label>
                <input
                  type="text"
                  required
                  value={newGuardrail}
                  onChange={(e) => setNewGuardrail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-4 py-2 rounded-full border border-[#E4D8C8] text-xs font-medium text-[#6B5F55] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full bg-[#A8442A] text-white text-xs font-semibold cursor-pointer"
              >
                Save Draft &amp; Generate 4 Planned Slots
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Experiment Selector */}
      {experiments.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          {experiments.map((exp) => (
            <button
              key={exp.id}
              type="button"
              onClick={() => setSelectedExpId(exp.id)}
              className={`px-4 py-2 rounded-full text-xs font-medium border cursor-pointer ${
                activeExperiment?.id === exp.id
                  ? 'bg-[#F5E2B8] border-[#E5CE9A] text-[#593E0A]'
                  : 'bg-[#FFFBF5] border-[#E4D8C8] text-[#6B5F55]'
              }`}
            >
              {exp.title}
            </button>
          ))}
        </div>
      )}

      {/* Active Experiment & Planned Slots Table */}
      {activeExperiment ? (
        <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4D8C8] pb-5">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <FlaskConical className="w-5 h-5 text-[#A8442A]" />
                <h2 className="text-xl font-bold text-[#2C2621]">{activeExperiment.title}</h2>
                <StatusTag status={activeExperiment.status} />
                <span className="px-2.5 py-0.5 rounded-full bg-[#F6EFE6] border border-[#E4D8C8] text-[11px] font-medium text-[#6B5F55]">
                  {activeExperiment.design_status}
                </span>
              </div>
              <p className="text-[13px] text-[#6B5F55]">
                Primary Metric: {activeExperiment.primary_metric} · Guardrails:{' '}
                {activeExperiment.guardrail_metrics.join(' / ')}
              </p>
              <p className="text-[12px] text-[#6B5F55]">
                Seed: <span className="font-mono">{activeExperiment.randomization_method_seed}</span>{' '}
                · Window: {activeExperiment.observation_window} ·{' '}
                <span className="font-mono">{activeExperiment.analysis_code_version}</span>
              </p>
            </div>

            {activeExperiment.status === 'DRAFT' && (
              <button
                type="button"
                disabled={!writable}
                onClick={() => onSubmitExperiment(activeExperiment.id)}
                className="px-4 py-2 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Submit for Approval</span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E4D8C8] text-[12px] font-semibold text-[#6B5F55]">
                  <th className="py-2.5 pr-4">Planned Slot</th>
                  <th className="py-2.5 pr-4">Window</th>
                  <th className="py-2.5 pr-4">Channel &amp; Format</th>
                  <th className="py-2.5 pr-4">Assigned Variant</th>
                  <th className="py-2.5 pr-4">Bound Post (CSV)</th>
                  <th className="py-2.5 pr-4 text-right">Observed Rate</th>
                  <th className="py-2.5 text-right">Maturity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4D8C8] tabular-nums">
                {activeExperiment.planned_slots.map((slot) => (
                  <tr key={slot.id} className="hover:bg-[#F6EFE6]/60">
                    <td className="py-3 pr-4 font-semibold">Slot {slot.slot_number}</td>
                    <td className="py-3 pr-4 text-[#2C2621]">{slot.scheduled_window}</td>
                    <td className="py-3 pr-4 text-[#6B5F55]">
                      {slot.channel} · {slot.format}
                    </td>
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
                          <option value="">Bind imported post...</option>
                          {importedPosts.map((p) => (
                            <option key={p.dedup_key} value={p.post_id}>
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
                          ? 'MATURE'
                          : slot.maturity_status === 'TOO_NEW'
                            ? 'TOO_NEW'
                            : 'UNBOUND'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-8 text-sm text-[#6B5F55]">
          No experiments created for this brand yet. Use the Sample-Size &amp; Timeline Planner
          above to draft a controlled experiment with planned slots.
        </section>
      )}
    </div>
  );
}
