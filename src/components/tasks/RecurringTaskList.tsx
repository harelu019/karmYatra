import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { useCategories } from '@/hooks/useCategories';
import type { Category } from '@/types/categories';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DateField } from '@/components/ui/date-field';
import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { format } from 'date-fns';
import { ChevronDown, Repeat } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useTasks } from '@/hooks/useTasks';
import type { SegmentTask, TaskRecurrence } from '@/types/tasks';
import { parseLocalDateId, toLocalDateId } from '@/utils/localDate';
import {
  getEffectiveTaskRecurrence, getOccurrenceDate, getRecurrenceLabel, getRecurringSeriesHistory, getRecurringSeriesPreview,
  getRecurringSeriesSummaries, getSeriesTemplateSubtasks, getUnscheduledRepeatingTasks, previewRecurringSeriesChange,
  type RecurringSeriesHistoryItem, type RecurringSeriesOccurrence, type RecurringSeriesSummary,
} from '@/utils/taskRecurrence';
import { computeEffectiveEstimateMinutes } from '@/utils/taskHierarchy';
import { addDays } from 'date-fns';
import { toast } from '@/lib/toast';

interface RecurringTaskListProps {
  storedTasks: SegmentTask[];
  todayId: string;
  filter?: (root: SegmentTask) => boolean;
  onOpenTask: (taskId: string, dateId?: string) => void;
  onOpenDate: (dateId: string) => void;
}

type SeriesAction = {
  series: RecurringSeriesSummary;
  trigger: HTMLButtonElement;
} & (
  { kind: 'skip'; occurrence: RecurringSeriesOccurrence }
  | { kind: 'edit'; occurrence?: RecurringSeriesOccurrence }
  | { kind: 'end' }
);

type OpenAction = (action: SeriesAction) => void;
type HistoryState = RecurringSeriesHistoryItem['state'];

const seriesPageSize = 30;
const historyPageSize = 15;
const inputClass = 'min-h-9 rounded-xl border border-input bg-background/60 px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';
const historyLabels: Record<HistoryState, string> = {
  pending: 'Planned', completed: 'Completed', dropped: 'Dropped or skipped', trashed: 'In Trash',
  canceled: 'Canceled by a rule change', overlapping: 'Shares a day with another occurrence',
};
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function displayDate(dateId: string, todayId?: string): string {
  if (dateId === todayId) return 'Today';
  const date = parseLocalDateId(dateId);
  return date ? format(date, 'EEE, d MMM yyyy') : dateId;
}

function endLabel(rule: TaskRecurrence): string {
  const conditions = [
    rule.endsOnDate ? `Ends ${displayDate(rule.endsOnDate)}` : '',
    rule.endsAfterOccurrences ? `Ends after ${rule.endsAfterOccurrences} ${rule.endsAfterOccurrences === 1 ? 'occurrence' : 'occurrences'}` : '',
  ].filter(Boolean);
  return conditions.join(' · ') || 'No end limit';
}

function SeriesDetails({ series, storedTasks, todayId, onOpenTask, onOpenDate, openAction }: Omit<RecurringTaskListProps, 'filter'> & {
  series: RecurringSeriesSummary;
  openAction: OpenAction;
}) {
  const [historyVisible, setHistoryVisible] = useState(false);
  const [historyLimit, setHistoryLimit] = useState(historyPageSize);
  const historyId = useId();
  const upcoming = useMemo(() => getRecurringSeriesPreview(storedTasks, series.id, todayId), [storedTasks, series.id, todayId]);
  const templateSubtasks = useMemo(
    () => getSeriesTemplateSubtasks(storedTasks, series.id),
    [storedTasks, series.id]
  );
  const lastHistory = useRef<RecurringSeriesHistoryItem[]>([]);
  const currentHistory = useMemo(() => historyVisible ? getRecurringSeriesHistory(storedTasks, series.id, todayId) : null, [historyVisible, storedTasks, series.id, todayId]);
  if (currentHistory) lastHistory.current = currentHistory;
  const history = currentHistory ?? lastHistory.current;

  return (
    <div className="tasks-series-details space-y-4 border-t border-border/60">
      <div className="flex flex-wrap gap-2">
        {series.canEdit && <Button type="button" size="sm" variant="outline" onClick={(event) => openAction({ kind: 'edit', series, trigger: event.currentTarget })}>Edit repeats</Button>}
        {series.canEdit && !series.ended && <Button type="button" size="sm" variant="outline" onClick={(event) => openAction({ kind: 'end', series, trigger: event.currentTarget })}>End repeats</Button>}
        {!series.canEdit && <p className="text-xs text-muted-foreground">Series-wide changes require the original task record.</p>}
      </div>
      {templateSubtasks.length > 0 && <div>
        <h4 className="text-xs font-semibold">Repeating subtasks ({templateSubtasks.length})</h4>
        <ul className="mt-1 divide-y divide-border/50">
          {templateSubtasks.map((subtask) => {
            const startsFuture = Boolean(subtask.effectiveFromDate && subtask.effectiveFromDate > todayId);
            const endsSoon = Boolean(subtask.endedFromDate);
            return <li key={subtask.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5 text-xs">
              <div className="min-w-0 flex-1">
                <span className="font-medium break-words">{subtask.title}</span>
                <span className="ml-2 text-muted-foreground">
                  {subtask.estimatedMinutes ? `${subtask.estimatedMinutes}m` : ''}
                  {startsFuture ? `${subtask.estimatedMinutes ? ' · ' : ''}Starts ${displayDate(subtask.effectiveFromDate!, todayId)}` : ''}
                  {endsSoon ? ` · Ends before ${displayDate(subtask.endedFromDate!, todayId)}` : ''}
                </span>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => onOpenTask(subtask.id, subtask.dateId)}>Open</Button>
            </li>;
          })}
        </ul>
      </div>}
      {upcoming.length > 0 && <div>
        <h4 className="text-xs font-semibold">Upcoming occurrences</h4>
        <ul className="mt-1 divide-y divide-border/50">
          {upcoming.map((occurrence) => {
            const { task, projected } = occurrence;
            const original = getOccurrenceDate(task);
            return <li key={task.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
              <div className="min-w-0">
                <div className="text-xs font-medium"><time dateTime={task.dateId}>{displayDate(task.dateId, todayId)}</time>{task.scheduledTime && ` · ${task.scheduledTime}`}</div>
                {projected && <p className="text-xs text-muted-foreground">Preview · saved when changed</p>}
                {original !== task.dateId && <p className="text-xs text-muted-foreground">Moved from {displayDate(original)}</p>}
              </div>
              <div className="flex flex-wrap gap-0.5">
                <Button type="button" variant="ghost" size="sm" onClick={() => onOpenDate(task.dateId)} aria-label={`Open day ${displayDate(task.dateId)}`}>Open day</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => onOpenTask(task.id, task.dateId)} aria-label={`Open ${series.root.title} on ${displayDate(task.dateId)}`}>Open task</Button>
                {series.canEdit && <Button type="button" variant="ghost" size="sm" onClick={(event) => openAction({ kind: 'edit', series, occurrence, trigger: event.currentTarget })} aria-label={`Edit repeats from ${displayDate(original)}`}>Edit from here</Button>}
                {(!projected || series.canEdit) && <Button type="button" variant="ghost" size="sm" onClick={(event) => openAction({ kind: 'skip', series, occurrence, trigger: event.currentTarget })} aria-label={`Skip ${series.root.title} on ${displayDate(task.dateId)}`}>Skip</Button>}
              </div>
            </li>;
          })}
        </ul>
      </div>}
      <Collapsible open={historyVisible} onOpenChange={setHistoryVisible}>
      <CollapsibleTrigger asChild><Button type="button" variant="ghost" size="sm" aria-expanded={historyVisible} aria-controls={historyVisible ? historyId : undefined}>
        <ChevronDown className={`tasks-series-chevron size-3.5 ${historyVisible ? '' : '-rotate-90'}`} aria-hidden="true" />Occurrence history
      </Button></CollapsibleTrigger>
      <CollapsibleContent id={historyId} className="ui-collapse tasks-section-content">
        {history.length > 0 ? <ul className="divide-y divide-border/50">
          {history.slice(0, historyLimit).map(({ task, state, moved }) => <li key={task.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-xs">
            <div className="min-w-0">
              <div className="font-medium"><time dateTime={task.dateId}>{displayDate(task.dateId, todayId)}</time> · {historyLabels[state]}</div>
              {moved && <p className="text-muted-foreground">Moved from {displayDate(getOccurrenceDate(task))}</p>}
            </div>
            {state !== 'trashed' && <Button type="button" variant="ghost" size="sm" onClick={() => onOpenTask(task.id, task.dateId)} aria-label={`Open ${task.title} on ${displayDate(task.dateId)}`}>Open task</Button>}
          </li>)}
        </ul> : <p className="text-xs text-muted-foreground">No saved occurrences.</p>}
        {historyLimit < history.length && <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setHistoryLimit((count) => count + historyPageSize)}>Load more history</Button>}
      </CollapsibleContent></Collapsible>
    </div>
  );
}

function SeriesRow({ series, expanded, onToggle, category, ...details }: Omit<RecurringTaskListProps, 'filter'> & {
  series: RecurringSeriesSummary;
  expanded: boolean;
  onToggle: () => void;
  openAction: OpenAction;
  category?: Category;
}) {
  const detailsId = useId();
  const { root, rule, next } = series;
  const cadence = rule && getRecurrenceLabel({ ...rule, endsOnDate: null, endsAfterOccurrences: null });
  const templateSubtasks = useMemo(
    () => getSeriesTemplateSubtasks(details.storedTasks, series.id),
    [details.storedTasks, series.id]
  );
  const effectiveEstimate = useMemo(
    () => computeEffectiveEstimateMinutes(root, templateSubtasks).effectiveEstimatedMinutes,
    [root, templateSubtasks]
  );
  return <Collapsible asChild open={expanded} onOpenChange={onToggle}>
    <li className="tasks-series" data-ended={series.ended || undefined}>
      <div className="tasks-row app-row group">
        <CollapsibleTrigger asChild>
          <button type="button" aria-controls={detailsId} className="tasks-series-trigger flex min-w-0 flex-1 items-center gap-3 text-left">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Repeat className="h-3.5 w-3.5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="tasks-row-title task-title block">{root.title}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground">
                {category && <span className="inline-flex items-center gap-1 font-semibold"><span className="size-1.5 rounded-full" style={{ backgroundColor: category.color }} />{category.name}</span>}
                {root.priority === 1 && <span className="rounded border border-rose-500/20 bg-rose-500/10 px-1.5 font-bold text-rose-500">!1 High</span>}
                {root.priority === 2 && <span className="rounded border border-amber-500/20 bg-amber-500/10 px-1.5 font-bold text-amber-500">!2 Med</span>}
                {cadence && <span>{cadence}</span>}
                {templateSubtasks.length > 0 && <span>{templateSubtasks.length} {templateSubtasks.length === 1 ? 'subtask' : 'subtasks'}</span>}
                {effectiveEstimate > 0 ? <span>{effectiveEstimate}m estimate</span> : null}
                {series.endedOn ? <span>Stopped {displayDate(series.endedOn)}</span> : rule && (rule.endsOnDate || rule.endsAfterOccurrences) ? <span>{endLabel(rule)}</span> : null}
              </span>
              <span className="mt-1 block text-[10px] text-muted-foreground">
                {next ? <>Next <time dateTime={next.task.dateId}>{displayDate(next.task.dateId, details.todayId)}</time>{next.task.scheduledTime && ` · ${next.task.scheduledTime}`}</> : 'No upcoming occurrences'}
              </span>
            </span>
            <ChevronDown className="tasks-series-chevron h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>
        </CollapsibleTrigger>
        {next && <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => details.onOpenTask(next.task.id, next.task.dateId)} aria-label={`Open next task for ${root.title}, ${displayDate(next.task.dateId)}`}>Open task</Button>}
      </div>
      <CollapsibleContent id={detailsId} className="ui-collapse tasks-section-content"><SeriesDetails series={series} {...details} /></CollapsibleContent>
    </li>
  </Collapsible>;
}

function initialEffectiveDate(action: SeriesAction, todayId: string): string {
  const occurrence = action.kind === 'edit' ? action.occurrence ?? action.series.next : undefined;
  return occurrence ? getOccurrenceDate(occurrence.task) : todayId < action.series.anchor ? action.series.anchor : todayId;
}

function SeriesActionDialog({ action, open, storedTasks, todayId, onClose, fallbackFocus }: {
  action: SeriesAction;
  open: boolean;
  storedTasks: SegmentTask[];
  todayId: string;
  onClose: () => void;
  fallbackFocus: () => void;
}) {
  const { editRecurringSeries, skipRecurrenceOccurrence } = useTasks();
  const { series, kind } = action;
  const initialRule = action.kind === 'edit' ? action.occurrence?.task.recurrence ?? series.rule : series.rule;
  const [scope, setScope] = useState<'future' | 'series'>('future');
  const [date, setDate] = useState(() => initialEffectiveDate(action, todayId));
  const [type, setType] = useState<TaskRecurrence['type'] | ''>(initialRule?.type ?? '');
  const [days, setDays] = useState<number[]>(initialRule?.daysOfWeek ?? [parseLocalDateId(date)?.getDay() ?? 1]);
  const [interval, setInterval] = useState(initialRule?.intervalDays?.toString() ?? '2');
  const [end, setEnd] = useState<'never' | 'date' | 'count'>(initialRule?.endsOnDate ? 'date' : initialRule?.endsAfterOccurrences ? 'count' : 'never');
  const [endDate, setEndDate] = useState(initialRule?.endsOnDate ?? '');
  const [endCount, setEndCount] = useState(initialRule?.endsAfterOccurrences?.toString() ?? '10');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const effectiveDate = kind === 'edit' && scope === 'series' ? series.anchor : date;
  const effective = kind === 'edit' && scope === 'series' ? 'series' : effectiveDate;
  const valid = Boolean(parseLocalDateId(effectiveDate)) && effectiveDate >= series.anchor && (kind !== 'edit' || (
    type !== ''
    && (type !== 'specific_days' || days.length > 0)
    && (type !== 'interval' || (Number.isInteger(Number(interval)) && Number(interval) >= 1 && Number(interval) <= 365))
    && (end !== 'date' || (Boolean(parseLocalDateId(endDate)) && endDate >= effectiveDate))
    && (end !== 'count' || (Number.isInteger(Number(endCount)) && Number(endCount) >= 1 && Number(endCount) <= 1000))
  ));
  const rule = useMemo((): TaskRecurrence | null => kind === 'edit' && type !== '' ? {
    type,
    ...(type === 'interval' ? { intervalDays: Number(interval) } : {}),
    ...(type === 'specific_days' ? { daysOfWeek: days } : {}),
    endsOnDate: end === 'date' ? endDate : null,
    endsAfterOccurrences: end === 'count' ? Number(endCount) : null,
  } : null, [kind, type, interval, days, end, endDate, endCount]);
  const impact = useMemo(() => kind !== 'skip' && valid ? previewRecurringSeriesChange(storedTasks, series.id, rule, effective, todayId) : undefined,
    [kind, valid, storedTasks, series.id, rule, effective, todayId]);
  const title = kind === 'skip' ? 'Skip this occurrence' : kind === 'end' ? 'End repeats' : 'Edit repeats';

  function toggleDay(day: number) {
    setDays((previous) => previous.includes(day) ? previous.filter((value) => value !== day) : [...previous, day].sort());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (kind !== 'skip' && !valid) {
      setError('Check the effective date and repeat limits before saving. Select at least one weekday for a selected-days schedule.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (action.kind === 'skip') await skipRecurrenceOccurrence(action.occurrence.task.id);
      else await editRecurringSeries(series.id, rule, effective);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update repeats. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return <Dialog open={open} onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
    <DialogContent anchorElement={action.trigger} className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl p-5 sm:p-6" onCloseAutoFocus={(event) => {
      event.preventDefault();
      if (action.trigger.isConnected) action.trigger.focus();
      else fallbackFocus();
    }}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="break-words">{series.root.title}</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        {action.kind === 'skip' && <p className="text-sm text-muted-foreground">
          Skip the task on <time dateTime={action.occurrence.task.dateId}>{displayDate(action.occurrence.task.dateId, todayId)}</time>. It will appear in dropped history, and the repeat schedule will continue.
          {getOccurrenceDate(action.occurrence.task) !== action.occurrence.task.dateId && ' This moved task still occupies that day in the series.'}
        </p>}
        {kind === 'end' && <p className="text-sm text-muted-foreground">New repeats stop on {displayDate(effectiveDate)}. A saved task in that slot, recorded history, and tasks moved or edited individually are kept.</p>}
        {kind === 'edit' && <fieldset disabled={saving} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1.5 text-xs font-medium">
              Apply to
              <select className={inputClass} value={scope} onChange={(event) => setScope(event.target.value === 'series' ? 'series' : 'future')}>
                <option value="future">This and future</option>
                <option value="series">Entire series</option>
              </select>
            </label>
            {scope === 'future' && <label className="grid min-w-0 gap-1.5 text-xs font-medium">
              Effective date
              <DateField className={inputClass} required min={series.anchor} value={date} onChange={(event) => setDate(event.target.value)} />
            </label>}
          </div>
          <p className="text-xs text-muted-foreground">
            {scope === 'series' ? `The cadence and end limit count from the first series slot on ${displayDate(series.anchor)}.` : 'The cadence and end limit count from the selected date.'}
            {' '}{`The rule applies from ${displayDate(effectiveDate < todayId ? todayId : effectiveDate, todayId)} and replaces later rule changes.`}
            {' '}Past tasks and tasks moved or edited individually are kept. If a moved task already occupies a day, that day shows one pending occurrence.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1.5 text-xs font-medium">
              Repeat
              <select className={inputClass} required value={type} onChange={(event) => setType(event.target.value as TaskRecurrence['type'] | '')}>
                {!type && <option value="" disabled>Select frequency…</option>}
                <option value="daily">Daily</option>
                <option value="weekdays">Weekdays</option>
                <option value="specific_days">Selected days</option>
                <option value="interval">Every few days</option>
              </select>
            </label>
            {type === 'interval' && <label className="grid min-w-0 gap-1.5 text-xs font-medium">
              Days between occurrences
              <input className={inputClass} type="number" required min={1} max={365} value={interval} onChange={(event) => setInterval(event.target.value)} />
            </label>}
          </div>
          {type === 'specific_days' && <fieldset className="flex flex-wrap gap-3 rounded-xl border border-border/60 px-3 pb-3 pt-1.5 text-xs">
            <legend className="px-1 font-medium">Repeat on</legend>
            {weekdays.map((day, index) => <label className="flex items-center gap-1.5" key={day}>
              <input type="checkbox" checked={days.includes(index)} onChange={() => toggleDay(index)} />{day}
            </label>)}
          </fieldset>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1.5 text-xs font-medium">
              End condition
              <select className={inputClass} value={end} onChange={(event) => setEnd(event.target.value as typeof end)}>
                <option value="never">No end limit</option>
                <option value="date">On a date</option>
                <option value="count">After a number of occurrences</option>
              </select>
            </label>
            {end === 'date' && <label className="grid min-w-0 gap-1.5 text-xs font-medium">
              Last possible date
              <DateField className={inputClass} required min={effectiveDate} value={endDate} onChange={(event) => setEndDate(event.target.value)} />
            </label>}
            {end === 'count' && <label className="grid min-w-0 gap-1.5 text-xs font-medium">
              {scope === 'series' ? 'Occurrences from the first series slot' : 'Occurrences from the selected date'}
              <input className={inputClass} type="number" required min={1} max={1000} value={endCount} onChange={(event) => setEndCount(event.target.value)} />
            </label>}
          </div>
        </fieldset>}
        {impact && <div className="space-y-1.5 rounded-xl border border-border/60 bg-muted/25 p-3 text-xs">
          <p className="font-semibold">After this change</p>
          <p className="text-muted-foreground">{impact.upcoming.length ? `Next dates · ${impact.upcoming.map(({ task }) => displayDate(task.dateId)).join(' · ')}` : 'No upcoming occurrences'}</p>
          {impact.hidden > 0 && <p className="text-muted-foreground">{impact.hidden} planned {impact.hidden === 1 ? 'occurrence will' : 'occurrences will'} leave the schedule.</p>}
          {impact.restored > 0 && <p className="text-muted-foreground">{impact.restored} saved {impact.restored === 1 ? 'occurrence will' : 'occurrences will'} return to the schedule.</p>}
        </div>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : kind === 'edit' ? 'Save repeat rule' : title}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

export function RecurringTaskList({ storedTasks, todayId, filter, onOpenTask, onOpenDate }: RecurringTaskListProps) {
  const { categories } = useCategories();
  const { moveTaskDate } = useTasks();
  const categoryById = useMemo(() => new Map(categories.map(category => [category.id, category])), [categories]);
  const [expanded, setExpanded] = useState<string>();
  const [activeLimit, setActiveLimit] = useState(seriesPageSize);
  const [endedLimit, setEndedLimit] = useState(seriesPageSize);
  const [endedVisible, setEndedVisible] = useState(false);
  const [promotingId, setPromotingId] = useState<string>();
  const [action, setAction] = useState<SeriesAction>();
  const renderedAction = useExitRetainedValue(action);
  const heading = useRef<HTMLHeadingElement>(null);
  const endedHeading = useId();
  const summaries = useMemo(() => getRecurringSeriesSummaries(storedTasks, todayId), [storedTasks, todayId]);
  const waitingItems = useMemo(() => {
    const items = getUnscheduledRepeatingTasks(storedTasks);
    return filter ? items.filter(filter) : items;
  }, [storedTasks, filter]);
  const tomorrowId = useMemo(() => {
    const parsed = parseLocalDateId(todayId);
    return parsed ? toLocalDateId(addDays(parsed, 1)) : todayId;
  }, [todayId]);
  const active: RecurringSeriesSummary[] = [];
  const ended: RecurringSeriesSummary[] = [];
  for (const series of summaries) {
    if (filter && !filter(series.root)) continue;
    if (series.ended) ended.push(series);
    else active.push(series);
  }

  async function startOnDate(task: SegmentTask, dateId: string) {
    if (promotingId) return;
    setPromotingId(task.id);
    try {
      await moveTaskDate(task.id, dateId);
      toast.success(`Scheduled “${task.title}” starting ${displayDate(dateId, todayId)}.`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Could not schedule this repeating task.');
    } finally {
      setPromotingId(undefined);
    }
  }

  const renderRows = (rows: RecurringSeriesSummary[], limit: number) => <ul className="tasks-rows">
    {rows.slice(0, limit).map((series) => <SeriesRow key={series.id} series={series} category={categoryById.get(series.root.categoryId ?? '')} storedTasks={storedTasks} todayId={todayId}
      expanded={series.id === expanded} onToggle={() => setExpanded((current) => current === series.id ? undefined : series.id)}
      onOpenTask={onOpenTask} onOpenDate={onOpenDate} openAction={setAction} />)}
  </ul>;

  return <div className="space-y-4">
    <section className="tasks-section">
      <h2 ref={heading} tabIndex={-1} className="tasks-section-heading">Active series <span className="tasks-section-count">{active.length}</span></h2>
      {active.length > 0 ? renderRows(active, activeLimit) : <p className="rounded-2xl border border-dashed border-border/60 px-4 py-6 text-sm text-muted-foreground">No active repeat series{filter ? ' match your filters' : ''}.</p>}
      {activeLimit < active.length && <Button type="button" variant="outline" size="sm" onClick={() => setActiveLimit((count) => count + seriesPageSize)}>Load more active series</Button>}
    </section>
    {waitingItems.length > 0 && <section className="tasks-section" aria-label="Unscheduled repeating tasks">
      <h2 className="tasks-section-heading">Waiting for start date <span className="tasks-section-count">{waitingItems.length}</span></h2>
      <ul className="tasks-rows">
        {waitingItems.map((task) => {
          const rule = getEffectiveTaskRecurrence(task);
          const category = categoryById.get(task.categoryId ?? '');
          const isDone = task.status === 'finished';
          const targetDateId = isDone ? tomorrowId : todayId;
          const childSubtasks = storedTasks.filter(
            (item) => item.parentTaskId === task.id && !item.deletedAt && !item.purged && item.status !== 'dropped'
          );
          const effectiveEstimate = computeEffectiveEstimateMinutes(task, childSubtasks).effectiveEstimatedMinutes;
          return <li key={task.id} className="tasks-series">
            <div className="tasks-row app-row flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Repeat className="h-3.5 w-3.5" aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <button type="button" onClick={() => onOpenTask(task.id, 'inbox')} className={`tasks-row-title task-title block max-w-full truncate text-left hover:text-primary ${isDone ? 'text-muted-foreground line-through' : ''}`}>{task.title}</button>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
                    {category && <span className="inline-flex items-center gap-1 font-semibold"><span className="size-1.5 rounded-full" style={{ backgroundColor: category.color }} />{category.name}</span>}
                    {rule && <span>{getRecurrenceLabel(rule)}</span>}
                    {childSubtasks.length > 0 && <span>{childSubtasks.length} {childSubtasks.length === 1 ? 'subtask' : 'subtasks'}</span>}
                    {effectiveEstimate > 0 && <span>{effectiveEstimate}m estimate</span>}
                    <span>No start date{isDone ? ' · Checked off' : ''}</span>
                  </p>
                  {childSubtasks.length > 0 && (
                    <p className="mt-1 truncate text-[10px] text-muted-foreground/85">
                      Will repeat: {childSubtasks.map((sub) => sub.title).join(' · ')}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button type="button" variant="outline" size="sm" disabled={promotingId === task.id} onClick={() => void startOnDate(task, targetDateId)}>
                  {promotingId === task.id ? 'Scheduling…' : isDone ? 'Start tomorrow' : 'Start today'}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => onOpenTask(task.id, 'inbox')}>Open</Button>
              </div>
            </div>
          </li>;
        })}
      </ul>
    </section>}
    {ended.length > 0 && <Collapsible asChild open={endedVisible} onOpenChange={setEndedVisible}><section className="tasks-section">
      <CollapsibleTrigger asChild><Button type="button" className="tasks-section-heading tasks-section-trigger" variant="ghost" size="sm" aria-expanded={endedVisible} aria-controls={endedVisible ? endedHeading : undefined}>
        <ChevronDown aria-hidden="true" className={`tasks-series-chevron size-4 ${endedVisible ? '' : '-rotate-90'}`} />Ended series <span className="tasks-section-count">{ended.length}</span>
      </Button></CollapsibleTrigger>
      <CollapsibleContent id={endedHeading} className="ui-collapse tasks-section-content space-y-2">
        {renderRows(ended, endedLimit)}
        {endedLimit < ended.length && <Button type="button" variant="outline" size="sm" onClick={() => setEndedLimit((count) => count + seriesPageSize)}>Load more ended series</Button>}
      </CollapsibleContent>
    </section></Collapsible>}
    {renderedAction && <SeriesActionDialog action={renderedAction} open={Boolean(action)} storedTasks={storedTasks} todayId={todayId} onClose={() => setAction(undefined)} fallbackFocus={() => heading.current?.focus()} />}
  </div>;
}

export default RecurringTaskList;
