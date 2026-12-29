import { DateField } from '@/components/ui/date-field';
import { WorkspaceSearchInput } from '@/components/ui/workspace-search-input';
import * as React from 'react';
import type { FocusSession } from '@/types/focus';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { useCategories } from '@/hooks/useCategories';
import { shiftTaskDate } from '@/utils/taskLists';
import { useTasks } from '@/hooks/useTasks';
import { getSessionFocusDayId } from '@/utils/focusTime';
import {
  buildCategoryLookupIndex,
  buildSessionCategoryFilterOptions,
  resolveCategoryReference,
} from '@/utils/categoryResolution';
import { useSettings } from '@/context/SettingsContext';
import { toast } from '@/lib/toast';

export function FocusNotesHistory({ sessions, editSession }: {
  sessions: FocusSession[];
  editSession: (id: string, edits: Partial<FocusSession>) => Promise<void>;
}) {
  const { addTask } = useTasks();
  const { allCategories } = useCategories();
  const { settings } = useSettings();
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;
  const earliest = shiftTaskDate(todayId, -2);
  const [showAll, setShowAll] = React.useState(false);
  const [date, setDate] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [subject, setSubject] = React.useState('all');
  const [limit, setLimit] = React.useState(30);
  const [busy, setBusy] = React.useState<Record<string, string>>({});
  const [added, setAdded] = React.useState<Set<string>>(() => new Set());
  // A synchronous guard prevents a double click before React renders the disabled state.
  const busySessions = React.useRef(new Set<string>());
  const run = async (sessionId: string, row: string, action: () => Promise<void>) => {
    if (busySessions.current.has(sessionId)) return;
    busySessions.current.add(sessionId);
    setBusy(current => ({ ...current, [sessionId]: row }));
    try { await action(); }
    catch { toast.error('Could not complete that action. Please try again.'); }
    finally {
      busySessions.current.delete(sessionId);
      setBusy(current => { const next = { ...current }; delete next[sessionId]; return next; });
    }
  };
  const categoryIndex = React.useMemo(() => buildCategoryLookupIndex(allCategories), [allCategories]);
  const visible = React.useMemo(() => {
    const query = search.trim().toLowerCase();
    return sessions.filter(item => {
      if (!(item.notes?.trim() || item.ratingNote?.trim() || item.distractions?.length)) return false;
      const day = getSessionFocusDayId(item, settings.dayBoundaryHour);
      if (!(date ? day === date : showAll || Boolean(day && day >= earliest && day <= todayId))) return false;
      const resolved = resolveCategoryReference(item, categoryIndex);
      if (subject !== 'all' && resolved.key !== subject) return false;
      if (query && ![item.notes, item.ratingNote, item.taskTitle, resolved.displayLabel, ...(item.distractions || [])].some(value => value?.toLowerCase().includes(query))) return false;
      return true;
    }).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  }, [sessions, date, subject, search, settings.dayBoundaryHour, showAll, earliest, todayId, categoryIndex]);
  const categoryOptions = React.useMemo(() => buildSessionCategoryFilterOptions(sessions, allCategories), [sessions, allCategories]);
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3"><h2 className="font-serif text-lg sm:text-2xl font-semibold">Notes & reflections</h2><button type="button" aria-pressed={showAll} onClick={() => { setShowAll(!showAll); setDate(''); setLimit(30); }} className="rounded-lg border border-border px-2.5 py-1 sm:py-1.5 text-xs">{showAll ? 'Show last 3 days' : 'Show all days'}</button><div className="flex w-full sm:w-auto flex-wrap items-center gap-1.5 sm:gap-2"><label className="flex items-center gap-1.5 text-xs text-muted-foreground">Date <DateField value={date} onChange={event => { setDate(event.target.value); setLimit(30); }} className="rounded-lg border border-border bg-card px-2 py-1 sm:py-1.5" /></label><WorkspaceSearchInput value={search} onValueChange={val => { setSearch(val); setLimit(30); }} placeholder="Search notes…" aria-label="Search notes" variant="compact" containerClassName="w-full sm:w-56" /><label className="sr-only" htmlFor="focus-notes-subject">Filter notes by category</label><select id="focus-notes-subject" value={subject} onChange={event => { setSubject(event.target.value); setLimit(30); }} className="rounded-lg border border-border bg-card px-2 py-1 sm:py-1.5 text-xs"><option value="all">All categories</option>{categoryOptions.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}</select></div></div>
    {visible.slice(0, limit).map(item => {
      const row = (text: string, key: string, remove: () => Promise<void>, label: string) => {
        const rowId = `${item.id}:${key}`;
        const isBusy = Boolean(busy[item.id]);
        return <div key={rowId} className="flex flex-wrap sm:flex-nowrap items-start gap-2 sm:gap-3 border-t border-border/50 py-1.5 sm:py-2 text-xs sm:text-sm">
          <div className="min-w-0 flex-1 basis-full sm:basis-auto"><p className="mb-0.5 sm:mb-1 text-[10px] font-bold uppercase tracking-wider text-primary">{label}</p><p className="whitespace-pre-wrap break-words">{text}</p></div>
          <button type="button" disabled={isBusy || added.has(rowId)} onClick={() => void run(item.id, rowId, async () => {
            const created = await addTask({ title: text.trim(), dateId: 'inbox', segmentId: '', segmentName: '', isInbox: true });
            if (!created) throw new Error('Task was not created');
            setAdded(current => new Set(current).add(rowId));
          })} className="shrink-0 text-xs text-primary disabled:opacity-50">{busy[item.id] === rowId ? 'Saving…' : added.has(rowId) ? 'Added' : 'Add as task'}</button>
          <button type="button" disabled={isBusy} onClick={() => void run(item.id, `${rowId}:delete`, remove)} className="shrink-0 text-xs text-muted-foreground hover:text-destructive disabled:opacity-50">{busy[item.id] === `${rowId}:delete` ? 'Deleting…' : 'Delete'}</button>
        </div>;
      };
      return <article key={item.id} className="shrink-0 rounded-xl sm:rounded-2xl border border-border app-panel-fill p-3 sm:p-4">
        <p className="mb-2 sm:mb-3 text-[11px] sm:text-xs text-muted-foreground">{new Date(item.startedAt).toLocaleString()} {item.taskTitle ? `· ${item.taskTitle}` : ''}</p>
        {item.notes?.trim() && row(item.notes, 'note', () => editSession(item.id, { notes: '' }), 'Session notes')}
        {item.ratingNote?.trim() && row(item.ratingNote, 'reflection', () => editSession(item.id, { ratingNote: '' }), 'End-of-session reflection')}
        {item.distractions?.map((thought, index) => row(thought, `distraction:${index}:${thought}`, () => editSession(item.id, { distractions: item.distractions?.filter((_, i) => i !== index) }), 'Distraction'))}
      </article>;
    })}
    {!visible.length && <p className="text-sm text-muted-foreground">No saved notes, reflections or distractions match these filters.</p>}
    {visible.length > 0 && <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground"><span role="status" aria-live="polite">Showing {Math.min(limit, visible.length)} of {visible.length}</span>{limit < visible.length && <button type="button" onClick={() => setLimit(current => current + 30)} className="rounded-xl border border-border px-3 py-2 font-semibold text-foreground hover:bg-muted">Load more notes</button>}</div>}
  </>;
}
