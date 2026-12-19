import { useMemo, useState, type DragEvent, type FormEvent } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Copy,
  Filter,
  GripVertical,
  Lightbulb,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Brand,
  CalendarContentStatus,
  CalendarEntry,
  CalendarFormat,
  CalendarPlatform,
  MemberRole,
  StrategyVersion,
} from '../../types/zora';
import { canPerformWrite } from '../../lib/api-client';

type CalendarView = 'month' | 'week' | 'day';
type EntryInput = Omit<CalendarEntry, 'id' | 'created_at' | 'updated_at'>;

interface ContentCalendarScreenProps {
  brand: Brand;
  brands: Brand[];
  role: MemberRole;
  entries: CalendarEntry[];
  strategies: StrategyVersion[];
  onCreate: (entry: EntryInput) => void;
  onUpdate: (id: string, patch: Partial<EntryInput>) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
}

const PLATFORMS: CalendarPlatform[] = ['Instagram', 'LinkedIn', 'Facebook', 'TikTok'];
const FORMATS: CalendarFormat[] = ['Reel', 'Carousel', 'Static Post', 'Story', 'Founder Text'];
const STATUSES: CalendarContentStatus[] = ['DRAFT', 'PLANNED', 'PUBLISHED'];

const statusLabels: Record<CalendarContentStatus, string> = {
  DRAFT: 'Draft',
  PLANNED: 'Planned',
  PUBLISHED: 'Published',
};

const statusClasses: Record<CalendarContentStatus, string> = {
  DRAFT: 'bg-[#F6EFE6] text-[#6B5F55] border-[#E4D8C8]',
  PLANNED: 'bg-[#F5E2B8] text-[#593E0A] border-[#E5CE9A]',
  PUBLISHED: 'bg-[#E3EAD8] text-[#263B1E] border-[#C6D4B4]',
};

const platformClasses: Record<CalendarPlatform, string> = {
  Instagram: 'bg-[#F8E4E1] text-[#8C2D19]',
  LinkedIn: 'bg-[#E4EFF5] text-[#235B7C]',
  Facebook: 'bg-[#E7E8F7] text-[#414B8B]',
  TikTok: 'bg-[#EAE6EF] text-[#574A69]',
};

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDate(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

function formatLongDate(key: string): string {
  return parseDate(key).toLocaleDateString('en-IN', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function monthLabel(date: Date): string {
  return date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function monthStartKey(date: Date): string {
  return dateKey(new Date(date.getFullYear(), date.getMonth(), 1, 12));
}

function combineDateTime(day: string, time: string): string {
  return `${day}T${time || '09:00'}:00+05:30`;
}

function entryDate(entry: CalendarEntry): string {
  return entry.scheduled_at.slice(0, 10);
}

function entryTime(entry: CalendarEntry): string {
  return entry.scheduled_at.slice(11, 16) || '09:00';
}

function startOfWeek(date: Date): Date {
  const result = new Date(date);
  result.setDate(result.getDate() - result.getDay());
  return result;
}

function getMonthDays(date: Date): Date[] {
  const first = new Date(date.getFullYear(), date.getMonth(), 1, 12);
  const start = startOfWeek(first);
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}

function getWeekDays(date: Date): Date[] {
  const start = startOfWeek(date);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}

function emptyForm(brand: Brand, day: string): EntryInput {
  return {
    workspace_id: brand.workspace_id,
    brand_id: brand.id,
    title: '',
    platform: brand.primary_channels[0] as CalendarPlatform ?? 'Instagram',
    format: 'Carousel',
    pillar: 'General Content',
    caption: '',
    hashtags: '',
    scheduled_at: combineDateTime(day, '09:00'),
    internal_notes: '',
    status: 'DRAFT',
    draft_id: null,
    source_strategy_id: null,
  };
}

function ContentCard({
  entry,
  compact = false,
  onOpen,
  onDragStart,
}: {
  entry: CalendarEntry;
  compact?: boolean;
  onOpen: () => void;
  onDragStart: (event: DragEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      draggable
      onDragStart={onDragStart}
      onClick={onOpen}
      className={`group w-full text-left rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] p-2.5 shadow-[0_2px_10px_rgba(44,38,33,0.04)] hover:border-[#A8442A]/50 hover:shadow-[0_5px_18px_rgba(44,38,33,0.08)] transition-all cursor-grab active:cursor-grabbing ${compact ? '' : 'p-3'}`}
    >
      <div className="flex items-start gap-2">
        <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B9AA9A] opacity-0 group-hover:opacity-100" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="truncate text-[12px] font-semibold text-[#2C2621]">{entry.title}</p>
            <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${statusClasses[entry.status]}`}>
              {statusLabels[entry.status]}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#6B5F55]">
            <span className={`rounded-full px-1.5 py-0.5 font-medium ${platformClasses[entry.platform]}`}>
              {entry.platform}
            </span>
            <span>{entry.format}</span>
            <span>·</span>
            <span>{entryTime(entry)}</span>
          </div>
          {!compact && <p className="mt-1.5 truncate text-[10px] text-[#8A7B6D]">{entry.pillar}</p>}
        </div>
      </div>
    </button>
  );
}

export function ContentCalendarScreen({
  brand,
  brands,
  role,
  entries,
  strategies,
  onCreate,
  onUpdate,
  onDelete,
  onDuplicate,
}: ContentCalendarScreenProps) {
  const writable = canPerformWrite(role);
  const today = dateKey(new Date());
  const [view, setView] = useState<CalendarView>('month');
  const [cursor, setCursor] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState(today);
  const [platformFilter, setPlatformFilter] = useState('ALL');
  const [pillarFilter, setPillarFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<EntryInput>(() => emptyForm(brand, today));
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestionMessage, setSuggestionMessage] = useState<string | null>(null);

  const brandEntries = useMemo(
    () => entries.filter((entry) => entry.brand_id === brand.id),
    [entries, brand.id]
  );
  const pillars = useMemo(
    () => Array.from(new Set(brandEntries.map((entry) => entry.pillar).filter(Boolean))).sort(),
    [brandEntries]
  );
  const formBrand = brands.find((item) => item.id === form.brand_id) ?? brand;
  const formStrategies = strategies.filter(
    (item) => item.brand_id === formBrand.id && item.status !== 'SUPERSEDED'
  );
  const filteredEntries = useMemo(() => {
    const query = search.trim().toLowerCase();
    return brandEntries.filter((entry) => {
      const haystack = `${entry.title} ${entry.caption} ${entry.hashtags} ${entry.pillar}`.toLowerCase();
      return (
        (platformFilter === 'ALL' || entry.platform === platformFilter) &&
        (pillarFilter === 'ALL' || entry.pillar === pillarFilter) &&
        (statusFilter === 'ALL' || entry.status === statusFilter) &&
        (!query || haystack.includes(query))
      );
    });
  }, [brandEntries, platformFilter, pillarFilter, search, statusFilter]);

  const monthDays = useMemo(() => getMonthDays(cursor), [cursor]);
  const weekDays = useMemo(() => getWeekDays(cursor), [cursor]);
  const entriesByDay = useMemo(() => {
    const map = new Map<string, CalendarEntry[]>();
    filteredEntries.forEach((entry) => {
      const day = entryDate(entry);
      map.set(day, [...(map.get(day) ?? []), entry].sort((a, b) => entryTime(a).localeCompare(entryTime(b))));
    });
    return map;
  }, [filteredEntries]);

  const monthEntries = brandEntries.filter((entry) => {
    const day = parseDate(entryDate(entry));
    return day.getMonth() === cursor.getMonth() && day.getFullYear() === cursor.getFullYear();
  });
  const plannedThisMonth = monthEntries.filter((entry) => entry.status === 'PLANNED').length;
  const publishedThisMonth = monthEntries.filter((entry) => entry.status === 'PUBLISHED').length;
  const draftsAwaiting = brandEntries.filter((entry) => entry.status === 'DRAFT').length;
  const platformTotals = PLATFORMS.map((platform) => ({ platform, count: monthEntries.filter((entry) => entry.platform === platform).length }))
    .filter((item) => item.count > 0);
  const pillarTotals = Array.from(new Set(monthEntries.map((entry) => entry.pillar))).map((pillar) => ({
    pillar,
    count: monthEntries.filter((entry) => entry.pillar === pillar).length,
  })).sort((a, b) => b.count - a.count);

  const upcoming = useMemo(() => {
    const start = parseDate(today);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    return brandEntries
      .filter((entry) => {
        const day = parseDate(entryDate(entry));
        return day >= start && day <= end && entry.status !== 'PUBLISHED';
      })
      .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  }, [brandEntries, today]);

  const openCreate = (day = selectedDay, source?: StrategyVersion) => {
    const next = emptyForm(brand, day);
    if (source) {
      const pillar = source.pillars[0];
      next.title = source.version_label;
      next.caption = `${source.objective}\n\n${source.positioning_note}`;
      next.pillar = pillar?.title ?? 'General Content';
      next.platform = pillar?.channel_mix.includes('LinkedIn') ? 'LinkedIn' : 'Instagram';
      next.format = pillar?.channel_mix.includes('Reel') ? 'Reel' : pillar?.channel_mix.includes('Text') ? 'Founder Text' : 'Carousel';
      next.source_strategy_id = source.id;
    }
    setEditingId(null);
    setForm(next);
    setShowForm(true);
  };

  const openEdit = (entry: CalendarEntry) => {
    setEditingId(entry.id);
    setForm({
      workspace_id: entry.workspace_id,
      brand_id: entry.brand_id,
      title: entry.title,
      platform: entry.platform,
      format: entry.format,
      pillar: entry.pillar,
      caption: entry.caption,
      hashtags: entry.hashtags,
      scheduled_at: entry.scheduled_at,
      internal_notes: entry.internal_notes,
      status: entry.status,
      source_strategy_id: entry.source_strategy_id,
      draft_id: entry.draft_id,
    });
    setShowForm(true);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!writable || !form.title.trim()) return;
    const normalized: EntryInput = {
      ...form,
      title: form.title.trim(),
      pillar: form.pillar.trim() || 'General Content',
      hashtags: form.hashtags.trim(),
      caption: form.caption.trim(),
      internal_notes: form.internal_notes.trim(),
      scheduled_at: form.scheduled_at.length === 16 ? `${form.scheduled_at}:00+05:30` : form.scheduled_at,
    };
    if (editingId) onUpdate(editingId, normalized);
    else onCreate(normalized);
    setShowForm(false);
  };

  const moveCursor = (amount: number) => {
    const next = new Date(cursor);
    if (view === 'month') next.setMonth(next.getMonth() + amount);
    else next.setDate(next.getDate() + amount * (view === 'week' ? 7 : 1));
    setCursor(next);
  };

  const goToday = () => {
    const next = new Date();
    setCursor(next);
    setSelectedDay(dateKey(next));
  };

  const handleDrop = (event: DragEvent<HTMLElement>, day: string) => {
    event.preventDefault();
    if (!writable || !draggedId) return;
    const entry = brandEntries.find((item) => item.id === draggedId);
    if (entry && entryDate(entry) !== day) {
      onUpdate(entry.id, { scheduled_at: combineDateTime(day, entryTime(entry)) });
    }
    setDraggedId(null);
  };

  const suggestForSelectedDate = () => {
    const source = strategies.find((strategy) => strategy.brand_id === brand.id && strategy.pillars.length > 0);
    if (source) openCreate(selectedDay, source);
    setShowSuggestions(false);
    setSuggestionMessage('Draft suggestion added to the editor. Review it before saving.');
  };

  const renderDayCell = (day: Date, compact = false) => {
    const key = dateKey(day);
    const dayEntries = entriesByDay.get(key) ?? [];
    const isCurrentMonth = day.getMonth() === cursor.getMonth();
    const isSelected = key === selectedDay;
    return (
      <div
        key={key}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => handleDrop(event, key)}
        onClick={() => setSelectedDay(key)}
        className={`min-h-[132px] border-r border-b border-[#E4D8C8] p-2 transition-colors ${
          isSelected ? 'bg-[#F5E2B8]/25' : 'bg-[#FFFBF5] hover:bg-[#F6EFE6]/60'
        } ${!isCurrentMonth ? 'opacity-45' : ''}`}
      >
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold ${
            key === today ? 'bg-[#A8442A] text-white' : isSelected ? 'bg-[#F5E2B8] text-[#593E0A]' : 'text-[#6B5F55]'
          }`}>{day.getDate()}</span>
          {dayEntries.length > 0 && <span className="text-[10px] font-medium text-[#8A7B6D]">{dayEntries.length}</span>}
        </div>
        <div className="space-y-1.5">
          {dayEntries.slice(0, compact ? 3 : 4).map((entry) => (
            <ContentCard
              key={entry.id}
              entry={entry}
              compact
              onOpen={() => openEdit(entry)}
              onDragStart={(event) => {
                event.stopPropagation();
                setDraggedId(entry.id);
              }}
            />
          ))}
          {dayEntries.length > (compact ? 3 : 4) && (
            <button type="button" onClick={() => { setSelectedDay(key); setView('day'); }} className="text-[10px] font-semibold text-[#A8442A] cursor-pointer">
              +{dayEntries.length - (compact ? 3 : 4)} more
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4D8C8] pb-5">
        <div>
          <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A8442A]">
            <CalendarDays className="h-3.5 w-3.5" /> Content planning workspace
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#2C2621] sm:text-[30px]">Content Calendar</h1>
          <p className="mt-1 max-w-2xl text-sm text-[#6B5F55]">Plan every post from your verified Brand Profile through manual publishing and performance review.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setShowSuggestions((value) => !value)} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#E4D8C8] bg-[#FFFBF5] px-3.5 py-2 text-xs font-semibold text-[#6B5F55] hover:bg-[#F5E2B8]/40">
            <Sparkles className="h-3.5 w-3.5 text-[#A8442A]" /> Suggest ideas
          </button>
          <button type="button" disabled={!writable} onClick={() => openCreate()} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#A8442A] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45">
            <Plus className="h-3.5 w-3.5" /> Add Content
          </button>
        </div>
      </div>

      {showSuggestions && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E5CE9A] bg-[#F5E2B8]/45 p-4">
          <div className="flex items-start gap-3"><Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-[#A8442A]" /><div><p className="text-sm font-semibold text-[#2C2621]">AI content suggestions</p><p className="mt-0.5 text-xs text-[#6B5F55]">Uses {brand.name}’s saved strategy pillars and tone. Nothing is scheduled without your review.</p></div></div>
          <button type="button" disabled={!writable} onClick={suggestForSelectedDate} className="rounded-full bg-[#2C2621] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-45">Suggest for {formatLongDate(selectedDay)}</button>
        </section>
      )}
      {suggestionMessage && <div className="rounded-xl border border-[#C6D4B4] bg-[#E3EAD8] px-3 py-2 text-xs font-medium text-[#263B1E]">{suggestionMessage}</div>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <section className="min-w-0 overflow-hidden rounded-3xl border border-[#E4D8C8] bg-[#FFFBF5]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4D8C8] p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Previous period" onClick={() => moveCursor(-1)} className="rounded-full p-2 text-[#6B5F55] hover:bg-[#F6EFE6] cursor-pointer"><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" onClick={goToday} className="rounded-full border border-[#E4D8C8] px-3 py-1.5 text-xs font-semibold text-[#6B5F55] hover:bg-[#F6EFE6] cursor-pointer">Today</button>
              <button type="button" aria-label="Next period" onClick={() => moveCursor(1)} className="rounded-full p-2 text-[#6B5F55] hover:bg-[#F6EFE6] cursor-pointer"><ChevronRight className="h-4 w-4" /></button>
              <h2 className="ml-1 text-base font-bold text-[#2C2621]">{view === 'month' ? monthLabel(cursor) : formatLongDate(view === 'day' ? selectedDay : dateKey(startOfWeek(cursor)))}</h2>
            </div>
            <div className="flex rounded-full border border-[#E4D8C8] bg-[#F6EFE6] p-0.5">
              {(['month', 'week', 'day'] as CalendarView[]).map((option) => <button key={option} type="button" onClick={() => setView(option)} className={`rounded-full px-3 py-1.5 text-[11px] font-semibold capitalize cursor-pointer ${view === option ? 'bg-[#FFFBF5] text-[#2C2621] shadow-sm' : 'text-[#6B5F55]'}`}>{option}</button>)}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 border-b border-[#E4D8C8] bg-[#F6EFE6]/60 p-3 sm:grid-cols-4 xl:grid-cols-5">
            <label className="relative sm:col-span-2 xl:col-span-2"><Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8A7B6D]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search title, caption or keyword" className="w-full rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] py-2 pl-9 pr-3 text-xs outline-none focus:border-[#A8442A]" /></label>
            <select aria-label="Filter by platform" value={platformFilter} onChange={(event) => setPlatformFilter(event.target.value)} className="rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] px-3 py-2 text-xs text-[#6B5F55] outline-none"><option value="ALL">All platforms</option>{PLATFORMS.map((platform) => <option key={platform}>{platform}</option>)}</select>
            <select aria-label="Filter by pillar" value={pillarFilter} onChange={(event) => setPillarFilter(event.target.value)} className="rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] px-3 py-2 text-xs text-[#6B5F55] outline-none"><option value="ALL">All pillars</option>{pillars.map((pillar) => <option key={pillar}>{pillar}</option>)}</select>
            <select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="rounded-xl border border-[#E4D8C8] bg-[#FFFBF5] px-3 py-2 text-xs text-[#6B5F55] outline-none"><option value="ALL">All statuses</option>{STATUSES.map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}</select>
          </div>

          {view === 'month' && <div className="grid grid-cols-7 border-l border-[#E4D8C8] text-[10px] font-semibold uppercase tracking-wide text-[#8A7B6D]">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <div key={day} className="border-b border-r border-[#E4D8C8] bg-[#F6EFE6]/60 px-2 py-2">{day}</div>)}{monthDays.map((day) => renderDayCell(day))}</div>}
          {view === 'week' && <div className="grid grid-cols-7 border-l border-[#E4D8C8]">{weekDays.map((day) => <div key={dateKey(day)} className="min-w-0"><div className="border-b border-r border-[#E4D8C8] bg-[#F6EFE6]/60 px-2 py-2 text-center text-[10px] font-semibold uppercase text-[#8A7B6D]">{day.toLocaleDateString('en-IN', { weekday: 'short' })}<span className={`ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full ${dateKey(day) === today ? 'bg-[#A8442A] text-white' : 'text-[#2C2621]'}`}>{day.getDate()}</span></div>{renderDayCell(day, true)}</div>)}</div>}
          {view === 'day' && <div className="min-h-[460px] p-4 sm:p-6" onDragOver={(event) => event.preventDefault()} onDrop={(event) => handleDrop(event, selectedDay)}><div className="mb-4 flex items-center justify-between"><div><p className="text-lg font-bold text-[#2C2621]">{formatLongDate(selectedDay)}</p><p className="text-xs text-[#6B5F55]">{(entriesByDay.get(selectedDay) ?? []).length} planned items</p></div><button type="button" disabled={!writable} onClick={() => openCreate(selectedDay)} className="inline-flex items-center gap-1 rounded-full border border-[#E4D8C8] px-3 py-1.5 text-xs font-semibold text-[#A8442A] cursor-pointer disabled:opacity-45"><Plus className="h-3.5 w-3.5" /> Add to day</button></div>{(entriesByDay.get(selectedDay) ?? []).length > 0 ? <div className="grid gap-2 sm:grid-cols-2">{(entriesByDay.get(selectedDay) ?? []).map((entry) => <ContentCard key={entry.id} entry={entry} onOpen={() => openEdit(entry)} onDragStart={() => setDraggedId(entry.id)} />)}</div> : <div className="rounded-2xl border border-dashed border-[#E4D8C8] bg-[#F6EFE6]/50 p-12 text-center"><CalendarDays className="mx-auto h-8 w-8 text-[#B9AA9A]" /><p className="mt-2 text-sm font-semibold text-[#2C2621]">Nothing planned for this day</p><button type="button" disabled={!writable} onClick={() => openCreate(selectedDay)} className="mt-3 rounded-full bg-[#A8442A] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-45">Add content</button></div>}</div>}
        </section>

        <aside className="space-y-4">
          <section className="rounded-3xl border border-[#E4D8C8] bg-[#FFFBF5] p-4">
            <div className="mb-3 flex items-center justify-between"><div><h3 className="text-sm font-bold text-[#2C2621]">Upcoming content</h3><p className="text-[11px] text-[#6B5F55]">Next seven days</p></div><Filter className="h-4 w-4 text-[#A8442A]" /></div>
            <div className="mb-3 grid grid-cols-2 gap-2"><div className="rounded-xl bg-[#F5E2B8]/60 p-2"><p className="text-[10px] text-[#6B5F55]">Planned</p><p className="text-xl font-bold text-[#2C2621]">{plannedThisMonth}</p></div><div className="rounded-xl bg-[#F6EFE6] p-2"><p className="text-[10px] text-[#6B5F55]">Drafts</p><p className="text-xl font-bold text-[#2C2621]">{draftsAwaiting}</p></div></div>
            <div className="space-y-2">{upcoming.length > 0 ? upcoming.slice(0, 6).map((entry) => <button key={entry.id} type="button" onClick={() => openEdit(entry)} className="w-full rounded-xl border border-[#E4D8C8] p-2.5 text-left hover:bg-[#F6EFE6] cursor-pointer"><div className="flex items-center justify-between gap-2"><span className="text-[10px] font-semibold text-[#A8442A]">{parseDate(entryDate(entry)).toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric' })}</span><span className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${statusClasses[entry.status]}`}>{statusLabels[entry.status]}</span></div><p className="mt-1 truncate text-xs font-semibold text-[#2C2621]">{entry.title}</p><p className="mt-0.5 text-[10px] text-[#6B5F55]">{entry.platform} · {entryTime(entry)}</p></button>) : <p className="rounded-xl bg-[#F6EFE6] p-3 text-xs text-[#6B5F55]">No upcoming posts. Add a draft to get started.</p>}</div>
          </section>

          <section className="rounded-3xl border border-[#E4D8C8] bg-[#FFFBF5] p-4"><h3 className="text-sm font-bold text-[#2C2621]">This month</h3><div className="mt-3 space-y-2"><div className="flex items-center justify-between text-xs"><span className="text-[#6B5F55]">Planned posts</span><strong>{plannedThisMonth}</strong></div><div className="flex items-center justify-between text-xs"><span className="text-[#6B5F55]">Published</span><strong>{publishedThisMonth}</strong></div><div className="flex items-center justify-between text-xs"><span className="text-[#6B5F55]">Drafts awaiting scheduling</span><strong>{draftsAwaiting}</strong></div></div><div className="mt-4 border-t border-[#E4D8C8] pt-3"><p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#8A7B6D]">Platform distribution</p>{platformTotals.length ? platformTotals.map(({ platform, count }) => <div key={platform} className="mb-2 flex items-center gap-2 text-[11px]"><span className={`h-2 w-2 rounded-full ${platformClasses[platform].split(' ')[0]}`} /><span className="flex-1 text-[#6B5F55]">{platform}</span><strong>{count}</strong></div>) : <p className="text-xs text-[#8A7B6D]">No posts this month.</p>}</div><div className="mt-3 border-t border-[#E4D8C8] pt-3"><p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#8A7B6D]">Pillar distribution</p>{pillarTotals.slice(0, 4).map(({ pillar, count }) => <div key={pillar} className="mb-2"><div className="mb-1 flex justify-between gap-2 text-[10px]"><span className="truncate text-[#6B5F55]">{pillar}</span><strong>{count}</strong></div><div className="h-1.5 overflow-hidden rounded-full bg-[#F6EFE6]"><div className="h-full rounded-full bg-[#A8442A]" style={{ width: `${Math.max(12, (count / Math.max(1, monthEntries.length)) * 100)}%` }} /></div></div>)}</div></section>
        </aside>
      </div>

      {showForm && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C2621]/35 p-4" role="dialog" aria-modal="true" aria-label={editingId ? 'Edit calendar content' : 'Add calendar content'}><form onSubmit={handleSubmit} className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-[#E4D8C8] bg-[#FFFBF5] p-5 shadow-2xl sm:p-7"><div className="mb-5 flex items-start justify-between gap-3"><div><p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A8442A]">{editingId ? 'Edit calendar entry' : 'New calendar entry'}</p><h2 className="mt-1 text-xl font-bold text-[#2C2621]">{editingId ? 'Refine this content' : 'Add content to your plan'}</h2><p className="mt-1 text-xs text-[#6B5F55]">Connect each post to a brand, pillar, and publishing decision.</p></div><button type="button" aria-label="Close" onClick={() => setShowForm(false)} className="rounded-full p-2 text-[#6B5F55] hover:bg-[#F6EFE6] cursor-pointer"><X className="h-4 w-4" /></button></div>
          <div className="grid gap-4 sm:grid-cols-2"><label className="sm:col-span-2"><span className="mb-1.5 block text-xs font-semibold text-[#2C2621]">Content title *</span><input required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="e.g. Three ways to read an INCI list" className="w-full rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-3.5 py-2.5 text-sm outline-none focus:border-[#A8442A]" /></label><label><span className="mb-1.5 block text-xs font-semibold text-[#2C2621]">Brand profile</span><select value={form.brand_id} onChange={(event) => { const nextBrand = brands.find((item) => item.id === event.target.value) ?? brand; setForm({ ...form, brand_id: nextBrand.id, workspace_id: nextBrand.workspace_id, source_strategy_id: null }); }} className="w-full rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-3.5 py-2.5 text-sm">{brands.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label><span className="mb-1.5 block text-xs font-semibold text-[#2C2621]">Saved AI draft</span><select value={form.source_strategy_id ?? ''} onChange={(event) => { const source = formStrategies.find((item) => item.id === event.target.value); if (source) { const pillar = source.pillars[0]; setForm({ ...form, source_strategy_id: source.id, title: source.version_label, caption: `${source.objective}\n\n${source.positioning_note}`, pillar: pillar?.title ?? form.pillar, platform: pillar?.channel_mix.includes('LinkedIn') ? 'LinkedIn' : 'Instagram', format: pillar?.channel_mix.includes('Reel') ? 'Reel' : pillar?.channel_mix.includes('Text') ? 'Founder Text' : 'Carousel' }); } else setForm({ ...form, source_strategy_id: null }); }} className="w-full rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-3.5 py-2.5 text-sm"><option value="">Start from scratch</option>{formStrategies.map((item) => <option key={item.id} value={item.id}>{item.version_label} · {item.status}</option>)}</select></label><label><span className="mb-1.5 block text-xs font-semibold text-[#2C2621]">Platform</span><select value={form.platform} onChange={(event) => setForm({ ...form, platform: event.target.value as CalendarPlatform })} className="w-full rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-3.5 py-2.5 text-sm">{PLATFORMS.map((item) => <option key={item}>{item}</option>)}</select></label><label><span className="mb-1.5 block text-xs font-semibold text-[#2C2621]">Format</span><select value={form.format} onChange={(event) => setForm({ ...form, format: event.target.value as CalendarFormat })} className="w-full rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-3.5 py-2.5 text-sm">{FORMATS.map((item) => <option key={item}>{item}</option>)}</select></label><label><span className="mb-1.5 block text-xs font-semibold text-[#2C2621]">Content pillar</span><input list="calendar-pillars" value={form.pillar} onChange={(event) => setForm({ ...form, pillar: event.target.value })} className="w-full rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-3.5 py-2.5 text-sm" /><datalist id="calendar-pillars">{pillars.map((pillar) => <option key={pillar} value={pillar} />)}</datalist></label><label><span className="mb-1.5 block text-xs font-semibold text-[#2C2621]">Scheduled date &amp; time</span><input type="datetime-local" value={form.scheduled_at.slice(0, 16)} onChange={(event) => setForm({ ...form, scheduled_at: event.target.value })} className="w-full rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-3.5 py-2.5 text-sm" /></label><label><span className="mb-1.5 block text-xs font-semibold text-[#2C2621]">Publishing status</span><select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as CalendarContentStatus })} className="w-full rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-3.5 py-2.5 text-sm">{STATUSES.map((item) => <option key={item} value={item}>{statusLabels[item]}</option>)}</select></label><label className="sm:col-span-2"><span className="mb-1.5 block text-xs font-semibold text-[#2C2621]">Caption</span><textarea rows={4} value={form.caption} onChange={(event) => setForm({ ...form, caption: event.target.value })} placeholder="Write or refine the caption..." className="w-full resize-y rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-3.5 py-2.5 text-sm outline-none focus:border-[#A8442A]" /></label><label><span className="mb-1.5 block text-xs font-semibold text-[#2C2621]">Hashtags</span><input value={form.hashtags} onChange={(event) => setForm({ ...form, hashtags: event.target.value })} placeholder="#brand #topic" className="w-full rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-3.5 py-2.5 text-sm" /></label><label><span className="mb-1.5 block text-xs font-semibold text-[#2C2621]">Internal notes</span><input value={form.internal_notes} onChange={(event) => setForm({ ...form, internal_notes: event.target.value })} placeholder="Notes for your team" className="w-full rounded-xl border border-[#E4D8C8] bg-[#F6EFE6] px-3.5 py-2.5 text-sm" /></label></div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[#E4D8C8] pt-4"><div>{editingId && <><button type="button" disabled={!writable} onClick={() => { if (editingId) onDuplicate(editingId); setShowForm(false); }} className="mr-2 inline-flex items-center gap-1.5 rounded-full border border-[#E4D8C8] px-3.5 py-2 text-xs font-semibold text-[#6B5F55] cursor-pointer disabled:opacity-45"><Copy className="h-3.5 w-3.5" /> Duplicate</button><button type="button" disabled={!writable} onClick={() => { if (editingId) onDelete(editingId); setShowForm(false); }} className="inline-flex items-center gap-1.5 rounded-full border border-[#E4D8C8] px-3.5 py-2 text-xs font-semibold text-[#8C2D19] cursor-pointer disabled:opacity-45"><Trash2 className="h-3.5 w-3.5" /> Delete</button></>}</div><div className="flex gap-2"><button type="button" onClick={() => setShowForm(false)} className="rounded-full border border-[#E4D8C8] px-4 py-2 text-xs font-semibold text-[#6B5F55] cursor-pointer">Cancel</button><button type="submit" disabled={!writable} className="rounded-full bg-[#A8442A] px-5 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-45">{editingId ? 'Save changes' : 'Save content'}</button></div></div>
        </form></div>}
    </div>
  );
}
