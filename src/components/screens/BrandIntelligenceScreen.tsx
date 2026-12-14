import { useState, type FormEvent } from 'react';
import { Check, History, Pencil, Plus, X } from 'lucide-react';
import type {
  Brand,
  BrandFact,
  BrandFactProposal,
  BrandMemoryVersion,
  FactCategory,
  FactProvenance,
  MemberRole,
} from '../../types/zora';
import { canPerformWrite } from '../../lib/api-client';

interface BrandIntelligenceScreenProps {
  brand: Brand;
  role: MemberRole;
  facts: BrandFact[];
  proposals: BrandFactProposal[];
  memoryVersions: BrandMemoryVersion[];
  onConfirmProposal: (proposalId: string) => void;
  onRejectProposal: (proposalId: string, auditNote: string) => void;
  onAddFact: (category: FactCategory, factKey: string, statement: string) => void;
  onEditFact: (factId: string, updatedStatement: string) => void;
}

const HUMAN_TITLES: Record<string, string> = {
  voice_clinical_warmth: 'Brand Voice',
  icp_ingredient_readers: 'Target Audience',
  pillar_five_slide_glossary: 'Core Content Pillar',
  claim_compliance_no_rx: 'Compliance Guardrail',
  solis_material_honesty: 'Brand Voice',
  tiktok_vertical_caption_ceiling: 'Video Caption Rule',
  linkedin_formulator_window: 'Peak Publishing Window',
};

const CATEGORY_LABELS: Record<FactCategory, string> = {
  IDENTITY: 'Identity',
  AUDIENCE: 'Audience',
  CONTENT_PILLARS: 'Content Pillars',
  CONSTRAINTS: 'Guardrails',
};

const PROVENANCE_LABELS: Record<FactProvenance, string> = {
  USER_PROFILE: 'User profile',
  USER_EDIT: 'User edit',
  DOCUMENT: 'Document',
  IMPORT: 'Import',
  AI_PROPOSAL: 'AI proposal · Verified',
};

function getHumanTitle(factKey: string): string {
  if (HUMAN_TITLES[factKey]) return HUMAN_TITLES[factKey];
  return factKey
    .split('_')
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

export function BrandIntelligenceScreen({
  brand,
  role,
  facts,
  proposals,
  memoryVersions,
  onConfirmProposal,
  onRejectProposal,
  onAddFact,
  onEditFact,
}: BrandIntelligenceScreenProps) {
  const writable = canPerformWrite(role);
  const [selectedVersionId, setSelectedVersionId] = useState<string>(
    memoryVersions[0]?.id ?? ''
  );
  const [showAuditDrawer, setShowAuditDrawer] = useState(false);

  // Add Fact form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newCategory, setNewCategory] = useState<FactCategory>('IDENTITY');
  const [newTitle, setNewTitle] = useState('');
  const [newStatement, setNewStatement] = useState('');

  // Inline Edit Fact state
  const [editingFactId, setEditingFactId] = useState<string | null>(null);
  const [editingStatement, setEditingStatement] = useState('');

  // Dismiss proposal state
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [dismissNote, setDismissNote] = useState('');

  const activeVersion =
    memoryVersions.find((v) => v.id === selectedVersionId) ?? memoryVersions[0];

  const versionFacts = activeVersion
    ? facts.filter((f) => activeVersion.fact_ids.includes(f.id))
    : facts;

  const pendingProposals = proposals.filter((p) => p.status === 'PENDING');
  const resolvedProposals = proposals.filter((p) => p.status !== 'PENDING');

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!writable || !newTitle.trim() || !newStatement.trim()) return;
    const key = newTitle.trim().toLowerCase().replace(/\s+/g, '_');
    onAddFact(newCategory, key, newStatement.trim());
    setNewTitle('');
    setNewStatement('');
    setShowAddForm(false);
  };

  const handleSaveEdit = (factId: string) => {
    if (!writable || !editingStatement.trim()) return;
    onEditFact(factId, editingStatement.trim());
    setEditingFactId(null);
    setEditingStatement('');
  };

  return (
    <div className="space-y-6">
      {/* Compact Single-Row Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E4D8C8] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#2C2621]">
            Brand Profile
          </h1>
          <p className="text-sm text-[#6B5F55]">
            Everything Zora knows about {brand.name}—verified by you.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Compact Profile Revision Dropdown Pill */}
          <select
            aria-label="Select brand profile revision"
            value={activeVersion?.id ?? ''}
            onChange={(e) => setSelectedVersionId(e.target.value)}
            className="px-3.5 py-2 rounded-full bg-[#FFFBF5] border border-[#E4D8C8] text-[12px] font-medium text-[#2C2621] cursor-pointer focus:outline-none focus:border-[#A8442A]"
          >
            {memoryVersions.map((ver) => (
              <option key={ver.id} value={ver.id}>
                Revision {ver.version_number} · {ver.fact_count} verified facts
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowAuditDrawer(true)}
            className="px-3.5 py-2 rounded-full bg-[#FFFBF5] border border-[#E4D8C8] hover:bg-[#F5E2B8]/50 text-[12px] font-medium text-[#6B5F55] hover:text-[#2C2621] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-[#A8442A]" />
            <span>History</span>
          </button>

          {!writable && (
            <span className="text-[12px] font-medium text-[#593E0A] bg-[#F5E2B8] px-3 py-1.5 rounded-full">
              Viewer mode
            </span>
          )}

          <button
            type="button"
            disabled={!writable}
            onClick={() => setShowAddForm((v) => !v)}
            className="px-4 py-2 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 transition-opacity cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Brand Fact</span>
          </button>
        </div>
      </div>

      {/* Add Brand Fact Inline Panel */}
      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="rounded-3xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#2C2621]">Add a New Brand Fact</h2>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs font-medium text-[#6B5F55] hover:text-[#2C2621] cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#2C2621] mb-1.5">Category</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as FactCategory)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-sm"
              >
                <option value="IDENTITY">Identity</option>
                <option value="AUDIENCE">Audience</option>
                <option value="CONTENT_PILLARS">Content Pillars</option>
                <option value="CONSTRAINTS">Guardrails</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#2C2621] mb-1.5">
                Fact Title
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Packaging Claim Rule"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#2C2621] mb-1.5">
              Verified Brand Truth
            </label>
            <textarea
              required
              rows={2}
              value={newStatement}
              onChange={(e) => setNewStatement(e.target.value)}
              placeholder="Write a clear rule or audience insight Zora should always follow..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-5 py-2 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-xs font-semibold cursor-pointer"
            >
              <span>Save Brand Fact</span>
            </button>
          </div>
        </form>
      )}

      {/* Highlighted Suggested Updates Banner Callout */}
      {pendingProposals.length > 0 && (
        <section className="rounded-3xl bg-[#FFFBF5] border border-[#E5CE9A] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-[#2C2621]">
              Suggested Updates ({pendingProposals.length})
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-[#F5E2B8] text-[#593E0A] text-[12px] font-medium">
              Needs your confirmation
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {pendingProposals.map((prop) => (
              <article
                key={prop.id}
                className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[12px] font-medium text-[#6B5F55]">
                    <span>{CATEGORY_LABELS[prop.category]}</span>
                    <span className="text-[#593E0A]">Suggested</span>
                  </div>
                  <h3 className="text-[16px] font-bold text-[#2C2621]">
                    {getHumanTitle(prop.fact_key)}
                  </h3>
                  <p className="text-[14px] text-[#2C2621] leading-relaxed">
                    {prop.proposed_statement}
                  </p>
                  <p className="text-[12px] text-[#6B5F55]">{prop.source_context}</p>
                </div>

                {dismissingId === prop.id ? (
                  <div className="space-y-2 pt-2 border-t border-[#E4D8C8]">
                    <input
                      type="text"
                      value={dismissNote}
                      onChange={(e) => setDismissNote(e.target.value)}
                      placeholder="Optional note for why this doesn't fit..."
                      className="w-full px-3 py-2 rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] text-xs"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onRejectProposal(
                            prop.id,
                            dismissNote.trim() || 'Dismissed during Brand Profile review'
                          );
                          setDismissingId(null);
                          setDismissNote('');
                        }}
                        className="px-3.5 py-1.5 rounded-full bg-[#8C2D19] text-white text-xs font-semibold cursor-pointer"
                      >
                        Confirm Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={() => setDismissingId(null)}
                        className="px-3 py-1.5 text-xs font-medium text-[#6B5F55] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={!writable}
                      onClick={() => onConfirmProposal(prop.id)}
                      className="px-4 py-1.5 rounded-full bg-[#A8442A] hover:opacity-90 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Confirm &amp; Save</span>
                    </button>
                    <button
                      type="button"
                      disabled={!writable}
                      onClick={() => setDismissingId(prop.id)}
                      className="px-4 py-1.5 rounded-full bg-[#FFFBF5] border border-[#E4D8C8] text-[12px] font-medium text-[#6B5F55] hover:text-[#2C2621] inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Dismiss</span>
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {/* 2-Column Bento Card Grid for Confirmed Brand Facts */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-bold text-[#2C2621]">
            Confirmed Brand Facts ({versionFacts.length})
          </h2>
          <span className="text-[12px] font-medium text-[#6B5F55]">
            Revision {activeVersion?.version_number ?? 1} · {versionFacts.length} verified facts
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {versionFacts.map((fact) => {
            const isEditing = editingFactId === fact.id;

            return (
              <article
                key={fact.id}
                className="rounded-2xl bg-[#FFFBF5] border border-[#E4D8C8] p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#F6EFE6] border border-[#E4D8C8] text-[12px] font-medium text-[#6B5F55]">
                      {CATEGORY_LABELS[fact.category]}
                    </span>
                    <span className="text-[12px] font-medium text-[#6B5F55]">
                      Saved {fact.created_at.slice(0, 10)}
                    </span>
                  </div>

                  <h3 className="text-[18px] font-bold text-[#2C2621]">
                    {getHumanTitle(fact.fact_key)}
                  </h3>

                  {isEditing ? (
                    <div className="space-y-2.5 pt-1">
                      <textarea
                        rows={3}
                        value={editingStatement}
                        onChange={(e) => setEditingStatement(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] text-[14px] text-[#2C2621] leading-relaxed"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(fact.id)}
                          className="px-4 py-1.5 rounded-full bg-[#A8442A] text-white text-xs font-semibold cursor-pointer"
                        >
                          Save Changes
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingFactId(null)}
                          className="px-3 py-1.5 text-xs font-medium text-[#6B5F55] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[14px] text-[#6B5F55] leading-relaxed">{fact.statement}</p>
                  )}
                </div>

                {/* Clean Bottom Bar */}
                <div className="pt-3.5 border-t border-[#E4D8C8] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                        fact.provenance === 'AI_PROPOSAL'
                          ? 'bg-[#E3EAD8] text-[#263B1E]'
                          : 'bg-[#F6EFE6] text-[#2C2621]'
                      }`}
                    >
                      {PROVENANCE_LABELS[fact.provenance]}
                    </span>
                    <span className="text-[12px] font-medium text-[#6B5F55]">
                      {fact.verification_status} · {fact.created_by.split(' ')[0]}
                    </span>
                  </div>

                  {!isEditing && (
                    <button
                      type="button"
                      disabled={!writable}
                      onClick={() => {
                        setEditingFactId(fact.id);
                        setEditingStatement(fact.statement);
                      }}
                      className="text-[12px] font-semibold text-[#A8442A] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Revision History Drawer */}
      {showAuditDrawer && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#2C2621]/30 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Brand Profile History"
        >
          <div className="w-full max-w-lg bg-[#FFFBF5] border-l border-[#E4D8C8] h-full overflow-y-auto p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-6">
              <div className="flex items-start justify-between gap-4 border-b border-[#E4D8C8] pb-4">
                <div>
                  <p className="text-[12px] font-medium text-[#A8442A]">Activity Record</p>
                  <h2 className="text-xl font-bold text-[#2C2621] mt-1">
                    Brand Profile Revision History
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAuditDrawer(false)}
                  aria-label="Close history drawer"
                  className="p-2 rounded-full border border-[#E4D8C8] bg-[#F6EFE6] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                {memoryVersions.map((ver) => (
                  <div
                    key={ver.id}
                    className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] p-4 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between font-semibold text-[#2C2621]">
                      <span>Revision {ver.version_number}</span>
                      <span>{ver.fact_count} facts</span>
                    </div>
                    <p className="text-[#6B5F55]">{ver.summary_note}</p>
                    <p className="font-mono text-[11px] text-[#6B5F55]">
                      Source: {ver.source} · {ver.snapshot_hash}
                    </p>
                    <p className="pt-2 border-t border-[#E4D8C8] text-[11px] text-[#6B5F55]">
                      Updated by {ver.created_by} · {ver.created_at.slice(0, 10)}
                    </p>
                  </div>
                ))}
              </div>

              {resolvedProposals.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#2C2621]">
                    Reviewed Suggestions
                  </p>
                  <div className="rounded-2xl bg-[#F6EFE6] border border-[#E4D8C8] divide-y divide-[#E4D8C8]">
                    {resolvedProposals.map((item) => (
                      <div key={item.id} className="p-3.5 text-xs space-y-1">
                        <div className="flex items-center justify-between font-medium">
                          <span className="text-[#2C2621]">{getHumanTitle(item.fact_key)}</span>
                          <span
                            className={
                              item.status === 'CONFIRMED'
                                ? 'text-[#263B1E]'
                                : 'text-[#8C2D19]'
                            }
                          >
                            {item.status === 'CONFIRMED' ? 'Confirmed' : 'Dismissed'}
                          </span>
                        </div>
                        {item.audit_note && (
                          <p className="text-[#6B5F55]">{item.audit_note}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowAuditDrawer(false)}
              className="w-full py-2.5 px-5 rounded-full bg-[#A8442A] text-white text-xs font-semibold cursor-pointer"
            >
              Close History
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
