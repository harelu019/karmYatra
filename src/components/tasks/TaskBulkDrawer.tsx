import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Check, ChevronDown, ListChecks, MoreHorizontal, Redo2, Repeat, SlidersHorizontal, Undo2, X } from 'lucide-react';
import { RecurrencePickerModal } from '@/components/modals/RecurrencePickerModal';
import { Button } from '@/components/ui/button';
import { DateField } from '@/components/ui/date-field';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { CssCollapse } from '@/components/ui/css-motion';
import { useSettings } from '@/context/SettingsContext';
import { shortcutBinding } from '@/hooks/useKeyboardShortcuts';
import type { Category } from '@/types/categories';
import type { Goal } from '@/types/goals';
import type { RecurrenceEditScope, SegmentTask } from '@/types/tasks';
import { parseLocalDateId } from '@/utils/localDate';
import type { BulkTaskEdits } from '@/utils/taskCommandRules';
import { formatTaskDate, formatTaskTime } from '@/utils/taskLists';
import { getEffectiveTaskRecurrence, getRecurrenceLabel, isActivelyRepeatingTask } from '@/utils/taskRecurrence';
import { taskValuesEqual } from '@/utils/taskRecovery';
import { taskReminderEnabled } from '@/utils/taskReminders';
import './task-lists.css';

const fields = {
  categoryId: 'Category',
  priority: 'Priority',
  goalId: 'Supporting goal',
  dateId: 'Planned day',
  scheduledTime: 'Start time',
  estimatedMinutes: 'Estimate',
  dueDate: 'Deadline',
  reminderEnabled: 'Reminder',
  reminderMinutesBefore: 'Reminder lead time',
  recurrence: 'Repeat schedule',
} satisfies Record<keyof BulkTaskEdits, string>;

type Field = keyof BulkTaskEdits;
type QuickAction = 'move' | 'complete' | 'reopen' | 'drop' | 'trash';
const fieldKeys = Object.keys(fields) as Field[];
const controlClass = 'h-9 w-full min-w-0 rounded-xl border border-input bg-background px-2.5 text-sm focus-visible:outline-ring disabled:opacity-50';
const priorities = { 1: 'High', 2: 'Medium', 3: 'Low' } as const;
const mixed = Symbol('mixed');

interface HistoryProps {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  disabled?: boolean;
}

export function TaskHistoryButtons({ canUndo, canRedo, onUndo, onRedo, disabled }: HistoryProps) {
  const { settings } = useSettings();
  const mac = /Mac|iP(hone|ad|od)/i.test(navigator.platform);
  return <div className="flex shrink-0 items-center gap-0.5" aria-label="Task edit history">
    {([
      { name: 'Undo', icon: Undo2, binding: 'task:undo', available: canUndo, activate: onUndo },
      { name: 'Redo', icon: Redo2, binding: 'task:redo', available: canRedo, activate: onRedo },
    ] as const).map(({ name, icon: Icon, binding, available, activate }) => {
      const shortcut = settings.enableShortcuts ? shortcutBinding(settings.keyboardBindings, binding) : '';
      const keys = shortcut.replace(/\bMod\b/i, mac ? 'Command' : 'Ctrl');
      const ariaKeys = shortcut.replace(/\bMod\b/i, mac ? 'Meta' : 'Control').replace(/\bCtrl\b/i, 'Control');
      return <Tooltip key={name}>
        <TooltipTrigger asChild>
          <Button type="button" variant="ghost" className="tasks-dock-icon" aria-label={name + ' task action'}
            aria-disabled={disabled || !available} aria-keyshortcuts={ariaKeys || undefined}
            onClick={() => { if (!disabled && available) activate(); }}>
            <Icon aria-hidden="true" className="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent className="z-[160]">{name} task action{keys ? ` · ${keys}` : ''}</TooltipContent>
      </Tooltip>;
    })}
  </div>;
}

interface Props {
  tasks: SegmentTask[];
  allTasks?: SegmentTask[];
  categories: Category[];
  goals: Goal[];
  ready: boolean;
  slow: boolean;
  history: HistoryProps;
  onClose: () => void;
  onQuickAction: (action: QuickAction, trigger?: HTMLButtonElement | null) => void;
  onApply: (edits: BulkTaskEdits, scope?: RecurrenceEditScope) => Promise<number>;
  moveReplacesOccurrence: (dateId: string) => boolean;
  onExpandedChange?: (expanded: boolean) => void;
  presenceState?: 'open' | 'closed';
}

export function TaskBulkDrawer({ tasks, allTasks, categories, goals, ready, slow, history, onClose, onQuickAction, onApply, moveReplacesOccurrence, onExpandedChange, presenceState = 'open' }: Props) {
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const openingDialog = useRef(false);
  const { settings } = useSettings();
  const present = presenceState !== 'closed';
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    onExpandedChange?.(expanded);
    return () => onExpandedChange?.(false);
  }, [expanded, onExpandedChange]);
  const subtaskCount = tasks.filter((task) => Boolean(task.parentTaskId)).length;
  const allSubtasksSelected = tasks.length > 0 && subtaskCount === tasks.length;
  const [field, setField] = useState<Field>(() => (allSubtasksSelected ? 'estimatedMinutes' : 'categoryId'));
  const [draft, setDraft] = useState<BulkTaskEdits>({});
  const [scope, setScope] = useState<RecurrenceEditScope>();
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const lookupSource = allTasks ?? tasks;
  const lookupById = new Map(lookupSource.map((item) => [item.id, item]));
  const staged = fieldKeys.filter((key) => key in draft);
  const repeatSelection = tasks.some((task) => isActivelyRepeatingTask(task, lookupById));
  const isInheritedField = field === 'categoryId' || field === 'priority' || field === 'recurrence';
  const sumWithSubtasksCount = tasks.filter((task) => !task.parentTaskId && task.estimateMode === 'sum_with_subtasks').length;
  const needsScope = repeatSelection && staged.some((key) => key !== 'dateId');
  const busy = saving || !ready;
  const hasMoveOverlap = draft.dateId && draft.dateId !== 'inbox' ? moveReplacesOccurrence(draft.dateId) : false;
  const hasMatchingStarts = Boolean(draft.scheduledTime && new Set(tasks.map((task) => draft.dateId || task.dateId)).size < tasks.length);

  useEffect(() => {
    if (allSubtasksSelected && (field === 'categoryId' || field === 'priority' || field === 'recurrence')) {
      setField('estimatedMinutes');
    }
  }, [allSubtasksSelected, field]);

  function existing(key: Field, task: SegmentTask): BulkTaskEdits[Field] {
    if (key === 'reminderEnabled') return taskReminderEnabled(task);
    if (key === 'reminderMinutesBefore') return task.reminderMinutesBefore ?? settings.taskReminderMinutesBefore;
    if (key === 'recurrence') {
      const effective = getEffectiveTaskRecurrence(task, lookupById);
      if (!effective) return undefined;
      const { parentSeriesId: _parentSeriesId, occurrenceCount: _occurrenceCount, ...rule } = effective;
      return rule;
    }
    if ((key === 'categoryId' || key === 'priority') && task.parentTaskId) {
      const parent = lookupById.get(task.parentTaskId);
      if (parent) return parent[key] || undefined;
    }
    return task[key] || undefined;
  }

  function common(key: Field) {
    if (!tasks.length) return undefined;
    const value = existing(key, tasks[0]);
    return tasks.every((task) => taskValuesEqual(existing(key, task), value)) ? value : mixed;
  }

  function summarize(key: Field, value: BulkTaskEdits[Field] | typeof mixed) {
    if (value === mixed) return 'Mixed values';
    if (value == null || value === '') return key === 'recurrence' ? 'Does not repeat' : 'None';
    if (key === 'categoryId') return categories.find(({ id }) => id === value)?.name ?? 'Unavailable category';
    if (key === 'goalId') return goals.find(({ id }) => id === value)?.title ?? 'Unavailable goal';
    if (key === 'priority') return priorities[value as keyof typeof priorities];
    if (key === 'dateId' || key === 'dueDate') return value === 'inbox' ? 'Plan later (Unscheduled)' : parseLocalDateId(String(value)) ? formatTaskDate(String(value)) : String(value);
    if (key === 'scheduledTime') return formatTaskTime(String(value));
    if (key === 'reminderEnabled') return value ? 'On' : 'Off';
    if (key === 'recurrence') return getRecurrenceLabel(value as SegmentTask['recurrence']);
    return `${value} min`;
  }

  function stage<K extends Field>(key: K, value: BulkTaskEdits[K]) {
    setError('');
    setMessage('');
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  function reset(key: Field) {
    setError('');
    setDraft((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }

  async function handleApply(event: FormEvent) {
    event.preventDefault();
    if (busy || !staged.length || needsScope && !scope) return;
    if ((draft.dateId !== undefined && draft.dateId !== 'inbox' && !parseLocalDateId(draft.dateId)) || (draft.dueDate && !parseLocalDateId(draft.dueDate))) {
      setError('Enter a valid date in YYYY-MM-DD format.');
      return;
    }
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const changed = await onApply(draft, needsScope ? scope : undefined);
      setDraft({});
      setScope(undefined);
      setMessage(changed ? `Updated ${changed} ${changed === 1 ? 'task record' : 'task records'}.` : 'All selected values are already up to date.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The changes could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  }

  const original = common(field);
  const value = field in draft ? draft[field] : original;
  const inputId = id + '-value';
  const selectValue = value === mixed || value === undefined ? '' : value === null ? 'clear' : String(value);

  function editor() {
    switch (field) {
      case 'categoryId':
      case 'goalId': {
        const lockedByInheritance = field === 'categoryId' && allSubtasksSelected;
        const options = field === 'categoryId' ? categories.map((item) => [item.id, item.name]) : goals.map((item) => [item.id, item.title]);
        return <select id={inputId} disabled={lockedByInheritance} className={controlClass} value={selectValue} onChange={(event) => stage(field, event.target.value === 'clear' ? null : event.target.value)}>
          <option value="" disabled>{lockedByInheritance ? 'Inherited from parent' : value === mixed ? 'Mixed values' : 'Choose ' + fields[field].toLowerCase()}</option>
          <option value="clear">Clear {fields[field].toLowerCase()}</option>
          {options.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select>;
      }
      case 'priority':
        return <select id={inputId} disabled={allSubtasksSelected} className={controlClass} value={selectValue} onChange={(event) => stage(field, event.target.value === 'clear' ? null : Number(event.target.value) as SegmentTask['priority'])}>
          <option value="" disabled>{allSubtasksSelected ? 'Inherited from parent' : value === mixed ? 'Mixed values' : 'Choose a priority'}</option>
          <option value="clear">Clear priority</option>
          {Object.entries(priorities).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>;
      case 'reminderEnabled':
        return <select id={inputId} className={controlClass} value={selectValue} onChange={(event) => stage(field, event.target.value === 'true')}>
          <option value="" disabled>Mixed values</option><option value="true">On</option><option value="false">Off</option>
        </select>;
      case 'reminderMinutesBefore':
        return <select id={inputId} className={controlClass} value={selectValue} onChange={(event) => stage(field, Number(event.target.value) as SegmentTask['reminderMinutesBefore'])}>
          <option value="" disabled>Mixed values</option>{[5, 15, 30].map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes before</option>)}
        </select>;
      case 'dateId':
        return <div className="flex items-center gap-1.5">
          <DateField key={field} id={inputId} className="h-9 flex-1" value={typeof value === 'string' && value !== 'inbox' ? value : ''}
            onDraftChange={(date) => stage(field, date)} />
          <Button
            type="button"
            variant={value === 'inbox' ? 'secondary' : 'outline'}
            size="sm"
            disabled={repeatSelection}
            title={repeatSelection ? 'Repeating tasks stay on scheduled days' : 'Remove planned date and move to Unscheduled backlog'}
            onClick={() => stage('dateId', 'inbox')}
            className="shrink-0"
          >
            Plan later
          </Button>
        </div>;
      case 'dueDate':
        return <DateField key={field} id={inputId} className="h-9 w-full" value={typeof value === 'string' ? value : ''}
          onDraftChange={(date) => stage(field, date || null)} />;
      case 'scheduledTime':
        return <Input id={inputId} type="time" value={typeof value === 'string' ? value : ''} onChange={(event) => stage(field, event.target.value || null)} />;
      case 'estimatedMinutes':
        return <Input id={inputId} type="number" min={sumWithSubtasksCount > 0 ? 0 : 1} step={1} placeholder={value === mixed ? 'Mixed values' : 'Minutes'}
          value={typeof value === 'number' ? value : ''} onChange={(event) => stage(field, event.target.value ? Number(event.target.value) : null)} />;
      case 'recurrence':
        return <Button id={inputId} type="button" variant="outline" disabled={allSubtasksSelected} onClick={() => setRepeatOpen(true)}><Repeat aria-hidden="true" />{allSubtasksSelected ? 'Mirrors parent repeat' : 'Configure repeats'}</Button>;
    }
  }

  const portalTarget = typeof document !== 'undefined'
    ? (document.querySelector('.lumina-app-frame') ?? document.body)
    : null;

  const drawer = <section aria-labelledby={id + '-title'} data-state={presenceState} ref={(node) => { if (node) node.inert = !present; }} className="ui-presence-drawer-bottom tasks-bulk-drawer">
    <div className="tasks-bulk-inner">
      <div className="tasks-bulk-header">
        <div className="tasks-bulk-heading">
          <span className="tasks-bulk-icon" aria-hidden="true"><ListChecks className="size-4" /></span>
          <h2 title="Shift-click another task to select the range" id={id + '-title'} className="whitespace-nowrap text-sm font-semibold tabular-nums" aria-live="polite">{tasks.length} selected</h2>
          <button
            type="button"
            onClick={onClose}
            className="ml-1 rounded px-1.5 py-0.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            title="Deselect all (Esc)"
          >
            Deselect all
          </button>
        </div>
        <div className="tasks-bulk-tools">
          <Button type="button" variant={expanded ? 'secondary' : 'outline'} size="sm" aria-expanded={expanded} aria-controls={expanded ? id + '-editor' : undefined}
            disabled={saving} onClick={() => setExpanded(!expanded)}>
            <SlidersHorizontal aria-hidden="true" className="tasks-bulk-edit-icon" /> <span>Edit fields{staged.length ? ` (${staged.length})` : ''}</span>
            <ChevronDown aria-hidden="true" className="tasks-bulk-chevron" />
          </Button>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button ref={menuTrigger} type="button" variant="ghost" className="tasks-dock-icon" disabled={busy} aria-label="More bulk actions" title="More bulk actions"><MoreHorizontal aria-hidden="true" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="top" className="z-[160]" onCloseAutoFocus={event => {
              if (openingDialog.current) event.preventDefault();
              openingDialog.current = false;
            }}>
              <DropdownMenuItem onSelect={() => { openingDialog.current = true; onQuickAction('move', menuTrigger.current); }}><CalendarDays aria-hidden="true" />Reschedule</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onQuickAction('complete')}>Complete</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onQuickAction('reopen')}>Reopen</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onQuickAction('drop')}>Mark dropped</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive" onSelect={() => { openingDialog.current = true; onQuickAction('trash', menuTrigger.current); }}>Move to Trash</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <TaskHistoryButtons {...history} disabled={busy} />
          <Button type="button" variant="ghost" className="tasks-dock-icon" disabled={saving} aria-label="Close bulk editing" title="Close bulk editing · Esc" onClick={onClose}><X aria-hidden="true" /></Button>
        </div>
      </div>
      <CssCollapse open={expanded}>
        <div id={id + '-editor'}>
        <form className="tasks-bulk-editor" onSubmit={handleApply}>
          <fieldset disabled={busy} className="tasks-bulk-fields">
            <label className="tasks-bulk-field">
              <span>Field to edit</span>
              <select className={controlClass} value={field} onChange={(event) => setField(event.target.value as Field)}>
                {fieldKeys.map((key) => <option key={key} value={key}>{fields[key]}{key in draft ? ' · edited' : ''}</option>)}
              </select>
            </label>
            <div className="tasks-bulk-field">
              <label htmlFor={inputId}>{fields[field]}</label>
              {editor()}
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span className="min-w-0 truncate">Current value · {summarize(field, original)}</span>
                {(['scheduledTime', 'estimatedMinutes', 'dueDate'] as Field[]).includes(field) && <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={() => stage(field, null)}>Clear value</button>}
              </div>
              {isInheritedField && subtaskCount > 0 && (
                <p className="text-xs text-muted-foreground">
                  {allSubtasksSelected
                    ? 'Subtasks inherit priority, category, and repeat schedule from their parent task.'
                    : `${subtaskCount} selected ${subtaskCount === 1 ? 'subtask inherits' : 'subtasks inherit'} this from its parent and will be skipped.`}
                </p>
              )}
              {field === 'estimatedMinutes' && sumWithSubtasksCount > 0 && (
                <p className="text-xs text-muted-foreground">
                  {`${sumWithSubtasksCount} selected ${sumWithSubtasksCount === 1 ? 'task uses' : 'tasks use'} “Own + subtasks” mode — this edits only the own/buffer minutes.`}
                </p>
              )}
            </div>
            {repeatSelection && <label className="tasks-bulk-field">
              <span>Apply to repeating tasks</span>
              <select className={controlClass} value={scope ?? ''} onChange={(event) => setScope(event.target.value as RecurrenceEditScope)} required={needsScope}>
                <option value="" disabled>Choose repeat scope</option>
                <option value="occurrence">Selected occurrences</option>
                <option value="future">Selected and future occurrences</option>
                <option value="series">Entire series</option>
              </select>
            </label>}
          </fieldset>
          {staged.length > 0 && <ul className="tasks-bulk-changes" aria-label="Pending changes">
            {staged.map((key) => <li key={key}>
              <button type="button" className="min-w-0 truncate text-left" onClick={() => setField(key)}>{fields[key]} · {summarize(key, draft[key])}</button>
              <button type="button" disabled={busy} aria-label={`Keep existing ${fields[key].toLowerCase()}`} onClick={() => reset(key)}><X aria-hidden="true" className="size-3.5" /></button>
            </li>)}
          </ul>}
          {hasMoveOverlap && <p className="text-xs text-amber-800 dark:text-amber-300">Moving these tasks will replace regular occurrences on the destination day.</p>}
          {hasMatchingStarts && <p className="text-xs text-muted-foreground">Selected tasks on the same day will share this start time.</p>}
          {draft.dateId && needsScope && <p className="text-xs text-muted-foreground">The planned day applies to selected tasks. The repeat scope applies to the other changes.</p>}
          {draft.recurrence && scope === 'occurrence' && repeatSelection && <p className="text-xs text-muted-foreground">Existing series keep their rhythm outside the selected occurrences.</p>}
          {'recurrence' in draft && needsScope && scope === 'series' && <p className="text-xs text-muted-foreground">Repeat schedule changes preserve past occurrences.</p>}
          {(draft.reminderEnabled === true || draft.reminderMinutesBefore !== undefined) && <p className="text-xs text-muted-foreground">Reminders use each task’s start time and your alert settings.</p>}
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <div className="tasks-bulk-footer">
            <p role="status" className="text-xs text-muted-foreground">{saving && slow ? 'Waiting for storage to confirm…' : message || 'Changes replace existing values for the chosen tasks.'}</p>
            <Button type="submit" size="sm" disabled={busy || !staged.length || needsScope && !scope}><Check aria-hidden="true" />{saving ? 'Applying…' : 'Apply changes'}</Button>
          </div>
        </form>
        </div>
      </CssCollapse>
      {present && repeatOpen && <RecurrencePickerModal isOpen
        initialRecurrence={typeof value === 'object' ? value as SegmentTask['recurrence'] : null}
        onSave={(rule) => {
          stage('recurrence', rule ?? null);
          if (!rule && repeatSelection && !scope) setScope('series');
        }} onClose={() => setRepeatOpen(false)} />}
    </div>
  </section>;

  return portalTarget ? createPortal(drawer, portalTarget) : drawer;
}
