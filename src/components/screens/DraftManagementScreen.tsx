import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CalendarPlus,
  Copy,
  Edit3,
  FilePlus2,
  Filter,
  Grid2X2,
  Heart,
  Lightbulb,
  List,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Brand,
  CalendarFormat,
  CalendarPlatform,
  Draft,
  DraftStatus,
  MemberRole,
  StrategyVersion,
} from '../../types/zora';
import { canPerformWrite } from '../../lib/api-client';

type DraftInput = Omit<Draft, 'id' | 'created_at' | 'updated_at'>;
type DraftView = 'grid' | 'list';
type SortKey = 'updated' | 'title' | 'status';

interface DraftManagementScreenProps {
  brand: Brand;
  brands: Brand[];
  role: MemberRole;
  drafts: Draft[];
  strategies: StrategyVersion[];
  onCreate: (draft: DraftInput) => string | void;
  onUpdate: (id: string, patch: Partial<DraftInput>) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onAddToCalendar: (id: string, scheduledAt: string) => void;
}

const PLATFORMS: CalendarPlatform[] = ['Instagram', 'LinkedIn', 'Facebook', 'TikTok'];
const FORMATS: CalendarFormat[] = ['Reel', 'Carousel', 'Static Post', 'Story', 'Founder Text'];
const STATUSES: DraftStatus[] = ['DRAFT', 'READY', 'PLANNED', 'PUBLISHED', 'ARCHIVED'];
const STATUS_LABELS: Record<DraftStatus, string> = {
  DRAFT: 'Draft',
  READY: 'Ready',
  PLANNED: 'Planned',
  PUBLISHED: 'Published',
  ARCHIVED: 'Archived',
};
const STATUS_CLASSES: Record<DraftStatus, string> = {
  DRAFT: 'bg-[#F6EFE6] text-[#6B5F55] border-[#E4D8C8]',
  READY: 'bg-[#E3EAD8] text-[#263B1E] border-[#C6D4B4]',
  PLANNED: 'bg-[#F5E2B8] text-[#593E0A] border-[#E5CE9A]',
  PUBLISHED: 'bg-[#DCEFF0] text-[#245B60] border-[#B8D9DA]',
  ARCHIVED: 'bg-[#EEE9E3] text-[#8A7B6D] border-[#D6C9BA]',
};
const PLATFORM_CLASSES: Record<CalendarPlatform, string> = {
  Instagram: 'bg-[#F8E4E1] text-[#8C2D19]',
  LinkedIn: 'bg-[#E4EFF5] text-[#235B7C]',
  Facebook: 'bg-[#E7E8F7] text-[#414B8B]',
  TikTok: 'bg-[#EAE6EF] text-[#574A69]',
};

function blankDraft(brand: Brand): DraftInput {
  return {
    workspace_id: brand.workspace_id,
    brand_id: brand.id,
    title: '',
    hook: '',
    caption: '',
    cta: '',
    hashtags: '',
    platform: brand.primary_channels[0] as CalendarPlatform ?? 'Instagram',
    format: 'Carousel',
    pillar: 'General Content',
    internal_notes: '',
    status: 'DRAFT',
    is_favorite: false,
    folder: 'Inbox',
    tags: [],
    campaign: '',
    source_strategy_id: null,
    calendar_entry_id: null,
  };
}

function wordCount(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

function aiRewrite(form: DraftInput, action: string): DraftInput {
  const next = { ...form };
  if (action === 'Shorten') next.caption = form.caption.split(/\s+/).slice(0, 38).join(' ') + (form.caption.split(/\s+/).length > 38 ? '…' : '');
  if (action === 'Improve hook') next.hook = `${form.hook || form.title}: the detail most people miss`;
  if (action === 'Adjust tone') next.caption = form.caption.replace(/must/gi, 'can').replace(/never/gi, 'try not to');
  if (action === 'Suggest CTA') next.cta = 'Save this guide and share it with someone building a more thoughtful routine.';
  if (action === 'Suggest hashtags') next.hashtags = `${form.hashtags} #contentstrategy #socialmediaideas`.trim();
  if (action === 'Improve grammar') next.caption = form.caption.replace(/\s+/g, ' ').trim();
  if (action === 'Adapt for platform') next.caption = `${form.caption}\n\nA practical note for the ${form.platform} audience: keep the first line clear and useful.`.trim();
  return next;
}

export function DraftManagementScreen({
  brand,
  brands,
  role,
  drafts,
  strategies,
  onCreate,
  onUpdate,
  onDelete,
  onDuplicate,
  onToggleFavorite,
  onAddToCalendar,
}: DraftManagementScreenProps) {
  const writable = canPerformWrite(role);
  const [view, setView] = useState<DraftView>('grid');
  const [query, setQuery] = useState('');
  const [platform, setPlatform] = useState('ALL');
  const [pillar, setPillar] = useState('ALL');
  const [format, setFormat] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [folder, setFolder] = useState('ALL');
  const [sort, setSort] = useState<SortKey>('updated');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<DraftInput>(() => blankDraft(brand));
  const [past, setPast] = useState<DraftInput[]>([]);
  const [future, setFuture] = useState<DraftInput[]>([]);
  const [saveState, setSaveState] = useState('Saved');
  const [aiAction, setAiAction] = useState<string | null>(null);
  const [aiProposal, setAiProposal] = useState<DraftInput | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const [calendarDate, setCalendarDate] = useState(new Date().toISOString().slice(0, 16));
  const [showPreview, setShowPreview] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const brandDrafts = useMemo(() => drafts.filter((draft) => draft.brand_id === brand.id), [brand.id, drafts]);
  const pillars = useMemo(() => Array.from(new Set(brandDrafts.map((draft) => draft.pillar))).sort(), [brandDrafts]);
  const folders = useMemo(() => Array.from(new Set(brandDrafts.map((draft) => draft.folder))).sort(), [brandDrafts]);
  const filtered = useMemo(() => {
    const needle = query.toLowerCase().trim();
    return brandDrafts.filter((draft) => {
      const haystack = `${draft.title} ${draft.hook} ${draft.caption} ${draft.hashtags} ${draft.tags.join(' ')}`.toLowerCase();
      return (!needle || haystack.includes(needle)) &&
        (platform === 'ALL' || draft.platform === platform) &&
        (pillar === 'ALL' || draft.pillar === pillar) &&
        (format === 'ALL' || draft.format === format) &&
        (status === 'ALL' || draft.status === status) &&
        (folder === 'ALL' || draft.folder === folder);
    }).sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title) : sort === 'status' ? a.status.localeCompare(b.status) : b.updated_at.localeCompare(a.updated_at));
  }, [brandDrafts, folder, format, pillar, platform, query, sort, status]);

  const counts = {
    total: brandDrafts.filter((draft) => draft.status !== 'ARCHIVED').length,
    ready: brandDrafts.filter((draft) => draft.status === 'READY').length,
    progress: brandDrafts.filter((draft) => draft.status === 'DRAFT').length,
    planned: brandDrafts.filter((draft) => draft.status === 'PLANNED').length,
  };
  const selectedDraft = editingId ? brandDrafts.find((draft) => draft.id === editingId) : null;

  useEffect(() => {
    if (!editingId || !writable) return;
    setSaveState('Saving…');
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      onUpdate(editingId, form);
      setSaveState('Autosaved');
    }, 700);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [editingId, form, writable]);

  const openEditor = (draft: Draft) => {
    setEditingId(draft.id);
    setForm({ ...draft, tags: [...draft.tags] });
    setPast([]);
    setFuture([]);
    setAiProposal(null);
    setSaveState('Saved');
  };

  const updateField = <K extends keyof DraftInput>(key: K, value: DraftInput[K]) => {
    setPast((items) => [...items.slice(-19), form]);
    setFuture([]);
    setForm((current) => ({ ...current, [key]: value }));
  };

  const undo = () => {
    const previous = past[past.length - 1];
    if (!previous) return;
    setFuture((items) => [form, ...items]);
    setPast((items) => items.slice(0, -1));
    setForm(previous);
  };
  const redo = () => {
    const next = future[0];
    if (!next) return;
    setPast((items) => [...items, form]);
    setFuture((items) => items.slice(1));
    setForm(next);
  };

  const createNew = () => {
    const next = blankDraft(brand);
    const newId = onCreate(next);
    if (newId) {
      setEditingId(newId);
      setForm(next);
      setPast([]);
      setFuture([]);
    }
    setSaveState('Saved');
  };

  const saveManual = (event?: FormEvent) => {
    event?.preventDefault();
    if (!editingId || !form.title.trim() || !writable) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    onUpdate(editingId, { ...form, title: form.title.trim() });
    setSaveState('Saved');
  };

  const importStrategy = (strategy: StrategyVersion) => {
    const pillar = strategy.pillars[0];
    onCreate({
      ...blankDraft(brand),
      title: strategy.version_label,
      hook: strategy.objective,
      caption: `${strategy.objective}\n\n${strategy.positioning_note}`,
      cta: 'Save this plan and turn one idea into a post.',
      platform: pillar?.channel_mix.includes('LinkedIn') ? 'LinkedIn' : 'Instagram',
      format: pillar?.channel_mix.includes('Reel') ? 'Reel' : pillar?.channel_mix.includes('Text') ? 'Founder Text' : 'Carousel',
      pillar: pillar?.title ?? 'General Content',
      status: 'DRAFT',
      source_strategy_id: strategy.id,
      tags: ['ai-generated', 'needs-edit'],
      campaign: strategy.version_label,
    });
    setShowImport(false);
  };

  const openCalendar = () => setShowCalendar(true);
  const commitCalendar = () => {
    if (editingId) onAddToCalendar(editingId, `${calendarDate}:00+05:30`);
    setShowCalendar(false);
  };

  const bulkStatus = (nextStatus: DraftStatus) => {
    selectedIds.forEach((id) => onUpdate(id, { status: nextStatus }));
    setSelectedIds([]);
  };

  const handleAi = (action: string) => {
    setAiAction(action);
    setAiProposal(aiRewrite(form, action));
  };

  const formatDate = (value: string) => new Date(value).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4D8C8] pb-5">
        <div><div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A8442A]"><FilePlus2 className="h-3.5 w-3.5" /> Central content library</div><h1 className="text-2xl font-bold tracking-tight text-[#2C2621] sm:text-[30px]">Draft Management</h1><p className="mt-1 text-sm text-[#6B5F55]">One organized home for ideas, AI drafts, calendar-ready content, and published work.</p></div>
        <div className="flex flex-wrap gap-2"><button type="button" disabled={!writable} onClick={() => setShowImport(true)} className="inline-flex items-center gap-1.5 rounded-full border border-[#E4D8C8] bg-[#FFFBF5] px-3.5 py-2 text-xs font-semibold text-[#6B5F55] cursor-pointer disabled:opacity-45"><Sparkles className="h-3.5 w-3.5 text-[#A8442A]" /> Import AI draft</button><button type="button" disabled={!writable} onClick={createNew} className="inline-flex items-center gap-1.5 rounded-full bg-[#A8442A] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-45"><Plus className="h-3.5 w-3.5" /> New draft</button></div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><div className="rounded-2xl border border-[#E4D8C8] bg-[#FFFBF5] p-4"><p className="text-[11px] uppercase tracking-wide text-[#6B5F55]">Total drafts</p><p className="mt-1 text-2xl font-bold text-[#2C2621]">{counts.total}</p></div><div className="rounded-2xl border border-[#C6D4B4] bg-[#E3EAD8]/55 p-4"><p className="text-[11px] uppercase tracking-wide text-[#263B1E]">Ready</p><p className="mt-1 text-2xl font-bold text-[#263B1E]">{counts.ready}</p></div><div className="rounded-2xl border border-[#E4D8C8] bg-[#FFFBF5] p-4"><p className="text-[11px] uppercase tracking-wide text-[#6B5F55]">In progress</p><p className="mt-1 text-2xl font-bold text-[#2C2621]">{counts.progress}</p></div><div className="rounded-2xl border border-[#E5CE9A] bg-[#F5E2B8]/55 p-4"><p className="text-[11px] uppercase tracking-wide text-[#593E0A]">Planned</p><p className="mt-1 text-2xl font-bold text-[#593E0A]">{counts.planned}</p></div></div>

      <section className="rounded-3xl border border-[#E4D8C8] bg-[#FFFBF5] p-3 sm:p-4"><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1.4fr)_repeat(5,minmax(0,1fr))_auto]"><label className="relative"><Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8A7B6D]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search drafts, captions, tags..." className="w-full rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] py-2 pl-9 pr-3 text-xs outline-none focus:border-[#A8442A]" /></label><select aria-label="Platform filter" value={platform} onChange={(event) => setPlatform(event.target.value)} className="rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-2.5 py-2 text-xs"><option value="ALL">All platforms</option>{PLATFORMS.map((item) => <option key={item}>{item}</option>)}</select><select aria-label="Pillar filter" value={pillar} onChange={(event) => setPillar(event.target.value)} className="rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-2.5 py-2 text-xs"><option value="ALL">All pillars</option>{pillars.map((item) => <option key={item}>{item}</option>)}</select><select aria-label="Format filter" value={format} onChange={(event) => setFormat(event.target.value)} className="rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-2.5 py-2 text-xs"><option value="ALL">All formats</option>{FORMATS.map((item) => <option key={item}>{item}</option>)}</select><select aria-label="Status filter" value={status} onChange={(event) => setStatus(event.target.value)} className="rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-2.5 py-2 text-xs"><option value="ALL">All statuses</option>{STATUSES.map((item) => <option key={item} value={item}>{STATUS_LABELS[item]}</option>)}</select><select aria-label="Folder filter" value={folder} onChange={(event) => setFolder(event.target.value)} className="rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-2.5 py-2 text-xs"><option value="ALL">All folders</option>{folders.map((item) => <option key={item}>{item}</option>)}</select><div className="flex items-center justify-end gap-1 rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] p-1"><button type="button" aria-label="Grid view" onClick={() => setView('grid')} className={`rounded-lg p-1.5 cursor-pointer ${view === 'grid' ? 'bg-[#FFFBF5] text-[#A8442A]' : 'text-[#8A7B6D]'}`}><Grid2X2 className="h-3.5 w-3.5" /></button><button type="button" aria-label="List view" onClick={() => setView('list')} className={`rounded-lg p-1.5 cursor-pointer ${view === 'list' ? 'bg-[#FFFBF5] text-[#A8442A]' : 'text-[#8A7B6D]'}`}><List className="h-3.5 w-3.5" /></button></div></div><div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E4D8C8] pt-3"><div className="flex items-center gap-2 text-[11px] text-[#6B5F55]"><Filter className="h-3.5 w-3.5" /> {filtered.length} drafts shown <span>·</span><select aria-label="Sort drafts" value={sort} onChange={(event) => setSort(event.target.value as SortKey)} className="bg-transparent font-semibold outline-none"><option value="updated">Recently updated</option><option value="title">Title A–Z</option><option value="status">Status</option></select></div>{selectedIds.length > 0 && <div className="flex flex-wrap items-center gap-1.5"><span className="text-[11px] font-semibold text-[#2C2621]">{selectedIds.length} selected</span><button type="button" onClick={() => bulkStatus('READY')} className="rounded-full border border-[#C6D4B4] px-2.5 py-1 text-[10px] font-semibold text-[#263B1E] cursor-pointer">Mark ready</button><button type="button" onClick={() => bulkStatus('ARCHIVED')} className="rounded-full border border-[#E4D8C8] px-2.5 py-1 text-[10px] font-semibold text-[#6B5F55] cursor-pointer">Archive</button><button type="button" onClick={() => selectedIds.forEach((id) => onToggleFavorite(id))} className="rounded-full border border-[#E5CE9A] px-2.5 py-1 text-[10px] font-semibold text-[#593E0A] cursor-pointer">Favorite</button></div>}</div></section>

      {filtered.length === 0 ? <div className="rounded-3xl border border-dashed border-[#E4D8C8] bg-[#FFFBF5] p-14 text-center"><Lightbulb className="mx-auto h-8 w-8 text-[#B9AA9A]" /><p className="mt-3 text-sm font-semibold text-[#2C2621]">No drafts match these filters</p><p className="mt-1 text-xs text-[#6B5F55]">Try a different search or create a new draft.</p></div> : <div className={view === 'grid' ? 'grid gap-4 md:grid-cols-2 xl:grid-cols-3' : 'space-y-2'}>{filtered.map((draft) => <article key={draft.id} className={`group rounded-2xl border border-[#E4D8C8] bg-[#FFFBF5] transition-shadow hover:shadow-[0_5px_20px_rgba(44,38,33,0.08)] ${view === 'list' ? 'flex items-center gap-4 p-3' : 'p-4'}`}><div className="flex items-start gap-3"><input type="checkbox" aria-label={`Select ${draft.title}`} checked={selectedIds.includes(draft.id)} onChange={(event) => setSelectedIds((items) => event.target.checked ? [...items, draft.id] : items.filter((id) => id !== draft.id))} className="mt-1 accent-[#A8442A]" /><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><div className="flex flex-wrap items-center gap-1.5"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${PLATFORM_CLASSES[draft.platform]}`}>{draft.platform}</span><span className="text-[10px] text-[#8A7B6D]">{draft.format}</span></div><button type="button" aria-label={`Favorite ${draft.title}`} onClick={() => onToggleFavorite(draft.id)} className="cursor-pointer text-[#B9AA9A] hover:text-[#A8442A]">{draft.is_favorite ? <Heart className="h-4 w-4 fill-[#A8442A] text-[#A8442A]" /> : <Heart className="h-4 w-4" />}</button></div><button type="button" onClick={() => openEditor(draft)} className="mt-2 block text-left cursor-pointer"><h2 className="truncate text-sm font-bold text-[#2C2621]">{draft.title || 'Untitled draft'}</h2><p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#6B5F55]">{draft.caption || draft.hook || 'No caption yet.'}</p></button><div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10px] text-[#8A7B6D]"><span className={`rounded-full border px-2 py-0.5 font-semibold ${STATUS_CLASSES[draft.status]}`}>{STATUS_LABELS[draft.status]}</span><span className="truncate">{draft.pillar}</span><span>·</span><span>{formatDate(draft.updated_at)}</span></div><div className="mt-3 flex flex-wrap gap-1.5 opacity-80 group-hover:opacity-100"><button type="button" onClick={() => openEditor(draft)} className="inline-flex items-center gap-1 rounded-full border border-[#E4D8C8] px-2.5 py-1 text-[10px] font-semibold text-[#6B5F55] cursor-pointer"><Edit3 className="h-3 w-3" /> Edit</button><button type="button" disabled={!writable} onClick={() => onDuplicate(draft.id)} className="inline-flex items-center gap-1 rounded-full border border-[#E4D8C8] px-2.5 py-1 text-[10px] font-semibold text-[#6B5F55] cursor-pointer disabled:opacity-40"><Copy className="h-3 w-3" /> Duplicate</button>{draft.status !== 'PLANNED' && draft.status !== 'PUBLISHED' && <button type="button" disabled={!writable} onClick={() => { setEditingId(draft.id); setForm({ ...draft }); openCalendar(); }} className="inline-flex items-center gap-1 rounded-full border border-[#E5CE9A] px-2.5 py-1 text-[10px] font-semibold text-[#593E0A] cursor-pointer disabled:opacity-40"><CalendarPlus className="h-3 w-3" /> Calendar</button>}</div></div></div></article>)}</div>}

      {editingId && <div className="fixed inset-0 z-50 flex justify-end bg-[#2C2621]/35" role="dialog" aria-modal="true" aria-label="Draft editor"><div className="h-full w-full max-w-2xl overflow-y-auto border-l border-[#E4D8C8] bg-[#FFFBF5] p-5 shadow-2xl sm:p-7"><div className="flex items-start justify-between gap-3 border-b border-[#E4D8C8] pb-4"><div><p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A8442A]">Draft editor</p><h2 className="mt-1 text-xl font-bold text-[#2C2621]">{form.title || 'Untitled draft'}</h2><p className="mt-1 text-[11px] text-[#6B5F55]">{saveState} · {wordCount(`${form.hook} ${form.caption} ${form.cta}`)} words</p></div><button type="button" aria-label="Close editor" onClick={() => setEditingId(null)} className="rounded-full p-2 text-[#6B5F55] hover:bg-[#F6EFE6] cursor-pointer"><X className="h-4 w-4" /></button></div><form onSubmit={saveManual} className="mt-5 space-y-4"><div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#F6EFE6] p-2"><div className="flex gap-1"><button type="button" aria-label="Undo" onClick={undo} disabled={!past.length} className="rounded-lg p-2 text-[#6B5F55] hover:bg-[#FFFBF5] disabled:opacity-30 cursor-pointer"><RotateCcw className="h-4 w-4" /></button><button type="button" aria-label="Redo" onClick={redo} disabled={!future.length} className="rounded-lg p-2 text-[#6B5F55] hover:bg-[#FFFBF5] disabled:opacity-30 cursor-pointer"><RotateCw className="h-4 w-4" /></button></div><div className="flex gap-1.5"><button type="button" onClick={() => setShowPreview(true)} className="rounded-full border border-[#E4D8C8] px-3 py-1.5 text-[11px] font-semibold text-[#6B5F55] cursor-pointer">Preview</button><button type="button" disabled={!writable} onClick={openCalendar} className="inline-flex items-center gap-1 rounded-full border border-[#E5CE9A] px-3 py-1.5 text-[11px] font-semibold text-[#593E0A] cursor-pointer disabled:opacity-45"><CalendarPlus className="h-3 w-3" /> Add to calendar</button><button type="submit" disabled={!writable} className="rounded-full bg-[#A8442A] px-3.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-45">Save</button></div></div><div className="grid gap-4 sm:grid-cols-2"><label className="sm:col-span-2"><span className="label">Title</span><input required value={form.title} onChange={(event) => updateField('title', event.target.value)} className="field" /></label><label><span className="label">Platform</span><select value={form.platform} onChange={(event) => updateField('platform', event.target.value as CalendarPlatform)} className="field">{PLATFORMS.map((item) => <option key={item}>{item}</option>)}</select></label><label><span className="label">Format</span><select value={form.format} onChange={(event) => updateField('format', event.target.value as CalendarFormat)} className="field">{FORMATS.map((item) => <option key={item}>{item}</option>)}</select></label><label><span className="label">Content pillar</span><input value={form.pillar} onChange={(event) => updateField('pillar', event.target.value)} className="field" /></label><label><span className="label">Status</span><select value={form.status} onChange={(event) => updateField('status', event.target.value as DraftStatus)} className="field">{STATUSES.map((item) => <option key={item} value={item}>{STATUS_LABELS[item]}</option>)}</select></label><label><span className="label">Folder</span><input value={form.folder} onChange={(event) => updateField('folder', event.target.value)} className="field" /></label><label><span className="label">Campaign</span><input value={form.campaign} onChange={(event) => updateField('campaign', event.target.value)} className="field" /></label><label className="sm:col-span-2"><span className="label">Tags (comma separated)</span><input value={form.tags.join(', ')} onChange={(event) => updateField('tags', event.target.value.split(',').map((tag) => tag.trim()).filter(Boolean))} className="field" /></label><label className="sm:col-span-2"><span className="label">Hook</span><textarea rows={2} value={form.hook} onChange={(event) => updateField('hook', event.target.value)} className="field resize-y" /></label><label className="sm:col-span-2"><span className="label">Caption</span><textarea rows={7} value={form.caption} onChange={(event) => updateField('caption', event.target.value)} className="field resize-y" /></label><label><span className="label">CTA</span><input value={form.cta} onChange={(event) => updateField('cta', event.target.value)} className="field" /></label><label><span className="label">Hashtags</span><input value={form.hashtags} onChange={(event) => updateField('hashtags', event.target.value)} className="field" /></label><label className="sm:col-span-2"><span className="label">Internal notes</span><textarea rows={3} value={form.internal_notes} onChange={(event) => updateField('internal_notes', event.target.value)} className="field resize-y" /></label></div></form><section className="mt-6 rounded-2xl border border-[#E5CE9A] bg-[#F5E2B8]/35 p-4"><div className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-[#A8442A]" /><h3 className="text-sm font-bold text-[#2C2621]">AI Editing Assistant</h3><span className="rounded-full bg-[#FFFBF5] px-2 py-0.5 text-[9px] font-semibold text-[#A8442A]">MOCK OUTPUT</span></div><p className="mt-1 text-[11px] text-[#6B5F55]">Suggestions are staged separately. Your original draft is unchanged until you accept.</p><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{['Improve hook', 'Shorten', 'Adjust tone', 'Suggest CTA', 'Suggest hashtags', 'Improve grammar', 'Adapt for platform'].map((action) => <button key={action} type="button" disabled={!writable} onClick={() => handleAi(action)} className="rounded-xl border border-[#E5CE9A] bg-[#FFFBF5] px-2 py-2 text-[10px] font-semibold text-[#593E0A] hover:bg-[#F5E2B8] cursor-pointer disabled:opacity-45">{action}</button>)}</div>{aiProposal && <div className="mt-3 rounded-xl border border-[#C6D4B4] bg-[#E3EAD8]/65 p-3"><p className="text-[11px] font-semibold text-[#263B1E]">Suggested: {aiAction}</p><p className="mt-1 line-clamp-4 text-xs text-[#2C2621]">{aiProposal.caption || aiProposal.hook || aiProposal.cta}</p><div className="mt-2 flex gap-2"><button type="button" onClick={() => { setForm(aiProposal); setAiProposal(null); }} className="rounded-full bg-[#263B1E] px-3 py-1.5 text-[10px] font-semibold text-white cursor-pointer">Accept suggestion</button><button type="button" onClick={() => setAiProposal(null)} className="rounded-full border border-[#C6D4B4] px-3 py-1.5 text-[10px] font-semibold text-[#263B1E] cursor-pointer">Keep original</button></div></div>}</section><div className="mt-6 flex flex-wrap justify-between gap-2 border-t border-[#E4D8C8] pt-4"><button type="button" disabled={!writable} onClick={() => { if (editingId) onDelete(editingId); setEditingId(null); }} className="inline-flex items-center gap-1.5 rounded-full border border-[#E4D8C8] px-3 py-2 text-xs font-semibold text-[#8C2D19] cursor-pointer disabled:opacity-45"><Trash2 className="h-3.5 w-3.5" /> Delete draft</button><button type="button" disabled={!writable} onClick={() => { if (editingId) onDuplicate(editingId); }} className="inline-flex items-center gap-1.5 rounded-full border border-[#E4D8C8] px-3 py-2 text-xs font-semibold text-[#6B5F55] cursor-pointer disabled:opacity-45"><Copy className="h-3.5 w-3.5" /> Duplicate</button></div></div></div>}

      {showImport && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#2C2621]/35 p-4"><div className="w-full max-w-xl rounded-3xl border border-[#E4D8C8] bg-[#FFFBF5] p-5 shadow-2xl sm:p-7"><div className="flex items-start justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A8442A]">AI Studio connection</p><h2 className="mt-1 text-xl font-bold text-[#2C2621]">Save an AI draft to your library</h2><p className="mt-1 text-xs text-[#6B5F55]">Choose a saved strategy output to turn into an editable content draft.</p></div><button type="button" onClick={() => setShowImport(false)} className="cursor-pointer rounded-full p-2 text-[#6B5F55]"><X className="h-4 w-4" /></button></div><div className="mt-5 space-y-2">{strategies.filter((item) => item.brand_id === brand.id).map((strategy) => <button key={strategy.id} type="button" onClick={() => importStrategy(strategy)} className="w-full rounded-2xl border border-[#E4D8C8] p-3 text-left hover:bg-[#F6EFE6] cursor-pointer"><div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold text-[#2C2621]">{strategy.version_label}</span><span className="rounded-full bg-[#F5E2B8] px-2 py-0.5 text-[10px] font-semibold text-[#593E0A]">{strategy.status}</span></div><p className="mt-1 line-clamp-2 text-xs text-[#6B5F55]">{strategy.objective}</p></button>)}</div></div></div>}
      {showCalendar && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#2C2621]/35 p-4"><div className="w-full max-w-md rounded-3xl border border-[#E4D8C8] bg-[#FFFBF5] p-5 shadow-2xl"><h2 className="text-lg font-bold text-[#2C2621]">Add draft to Content Calendar</h2><p className="mt-1 text-xs text-[#6B5F55]">The draft remains the source record and will become Planned.</p><label className="mt-5 block"><span className="label">Publishing date and time</span><input type="datetime-local" value={calendarDate} onChange={(event) => setCalendarDate(event.target.value)} className="field" /></label><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setShowCalendar(false)} className="rounded-full border border-[#E4D8C8] px-4 py-2 text-xs font-semibold text-[#6B5F55] cursor-pointer">Cancel</button><button type="button" onClick={commitCalendar} className="rounded-full bg-[#A8442A] px-4 py-2 text-xs font-semibold text-white cursor-pointer">Add to calendar</button></div></div></div>}
      {showPreview && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#2C2621]/35 p-4"><div className="w-full max-w-md rounded-3xl border border-[#E4D8C8] bg-[#FFFBF5] p-5 shadow-2xl"><div className="flex items-center justify-between"><h2 className="text-lg font-bold text-[#2C2621]">{form.platform} preview</h2><button type="button" onClick={() => setShowPreview(false)} className="cursor-pointer rounded-full p-2 text-[#6B5F55]"><X className="h-4 w-4" /></button></div><div className="mt-4 overflow-hidden rounded-2xl border border-[#E4D8C8] bg-white"><div className="flex items-center gap-2 border-b border-[#E4D8C8] p-3"><div className="h-7 w-7 rounded-full bg-[#A8442A]" /><div><p className="text-xs font-semibold text-[#2C2621]">{brand.name}</p><p className="text-[10px] text-[#8A7B6D]">{form.format}</p></div></div><div className="flex aspect-square items-center justify-center bg-[#F6EFE6] px-8 text-center text-sm font-semibold text-[#6B5F55]">{form.title || 'Your content preview'}</div><div className="p-3"><p className="text-xs font-semibold text-[#2C2621]">{form.hook}</p><p className="mt-1 whitespace-pre-wrap text-xs text-[#6B5F55]">{form.caption}</p><p className="mt-2 text-xs text-[#A8442A]">{form.hashtags}</p></div></div></div></div>}
      <style>{`.label{display:block;margin-bottom:.375rem;font-size:.75rem;font-weight:600;color:#2C2621}.field{width:100%;border:1px solid #E4D8C8;border-radius:.75rem;background:#F6EFE6;padding:.625rem .875rem;font-size:.875rem;color:#2C2621;outline:none}.field:focus{border-color:#A8442A}`}</style>
    </div>
  );
}
