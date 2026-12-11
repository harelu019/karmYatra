import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Hash,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { Category } from '@/types/categories';
import type { TaskPriority, TaskStatus } from '@/types/tasks';
import {
  UNCATEGORIZED_FILTER,
  type TaskDueFilter,
  type TaskDurationFilter,
  type TaskListRoute,
  type TaskRepeatFilter,
  type TaskScheduleFilter,
  type TaskSortMode,
} from '@/utils/taskLists';

export const SCHEDULE_OPTIONS: readonly { value: TaskScheduleFilter; label: string }[] = [
  { value: 'unscheduled', label: 'Unscheduled' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'timed', label: 'With time' },
  { value: 'untimed', label: 'Date only' },
];

export const REPEAT_OPTIONS: readonly { value: TaskRepeatFilter; label: string }[] = [
  { value: 'non_repeating', label: 'Non-repeating' },
  { value: 'repeating', label: 'Repeating' },
];

export const DUE_OPTIONS: readonly { value: TaskDueFilter; label: string }[] = [
  { value: 'has_due', label: 'Has due date' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'due_today', label: 'Due today' },
  { value: 'due_upcoming', label: 'Upcoming due' },
  { value: 'no_due', label: 'No due date' },
];

export const PRIORITY_OPTIONS: readonly { value: TaskPriority; label: string; shortLabel: string }[] = [
  { value: 1, label: 'High priority', shortLabel: 'P1 High' },
  { value: 2, label: 'Medium priority', shortLabel: 'P2 Med' },
  { value: 3, label: 'Low priority', shortLabel: 'P3 Low' },
];

export const DURATION_OPTIONS: readonly { value: TaskDurationFilter; label: string }[] = [
  { value: 'quick', label: '≤ 15m' },
  { value: 'medium', label: '15–45m' },
  { value: 'deep', label: '> 45m' },
  { value: 'unestimated', label: 'No estimate' },
];

export const SORT_OPTIONS: readonly {
  value: TaskSortMode;
  label: string;
  ascHint: string;
  descHint: string;
}[] = [
  { value: 'default', label: 'Planned / manual', ascHint: 'Forward', descHint: 'Reversed' },
  { value: 'date', label: 'Planned date', ascHint: 'Earliest first', descHint: 'Latest first' },
  { value: 'priority', label: 'Priority', ascHint: 'P1 → P3', descHint: 'P3 → P1' },
  { value: 'estimate', label: 'Estimate', ascHint: 'Shortest first', descHint: 'Longest first' },
  { value: 'dueDate', label: 'Due date', ascHint: 'Soonest first', descHint: 'Latest first' },
  { value: 'createdAt', label: 'Created date', ascHint: 'Oldest first', descHint: 'Newest first' },
  { value: 'title', label: 'Title', ascHint: 'A → Z', descHint: 'Z → A' },
];

const selectClass =
  'h-9 w-full rounded-xl border border-border/80 bg-background px-2.5 text-xs text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function isInputLike(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function getFocusableControls(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => el.offsetParent !== null);
}

interface TaskFilterModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  route: TaskListRoute;
  categories: Category[];
  goals: { id: string; title: string }[];
  availableTags: readonly string[];
  matchCount?: number;
  activeFiltersCount: number;
  returnFocusTo?: HTMLElement | null;
  onChange: (patch: Partial<TaskListRoute>, replace?: boolean) => void;
  onClearAll: () => void;
}

export function TaskFilterModal({
  open,
  onOpenChange,
  route,
  categories,
  goals,
  availableTags,
  matchCount,
  activeFiltersCount,
  returnFocusTo,
  onChange,
  onClearAll,
}: TaskFilterModalProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const tagSearchRef = useRef<HTMLInputElement>(null);
  const minEstRef = useRef<HTMLInputElement>(null);

  const [tagQuery, setTagQuery] = useState('');
  const [minDraft, setMinDraft] = useState(() => (route.estimateMin !== null ? String(route.estimateMin) : ''));
  const [maxDraft, setMaxDraft] = useState(() => (route.estimateMax !== null ? String(route.estimateMax) : ''));

  useEffect(() => {
    setMinDraft(route.estimateMin !== null ? String(route.estimateMin) : '');
  }, [route.estimateMin]);

  useEffect(() => {
    setMaxDraft(route.estimateMax !== null ? String(route.estimateMax) : '');
  }, [route.estimateMax]);

  useEffect(() => {
    if (!open) {
      setTagQuery('');
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      const firstGroup = bodyRef.current?.querySelector<HTMLElement>('[data-filter-group]');
      const firstControl = firstGroup ? getFocusableControls(firstGroup)[0] : null;
      firstControl?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  const isAllView = route.view === 'all';
  const isRecurring = route.view === 'recurring';
  const selectedCategoryIds = route.categoryIds.length ? route.categoryIds : route.categoryId ? [route.categoryId] : [];
  const selectedPriorities = route.priorities.length ? route.priorities : route.priority ? [route.priority] : [];
  const visibleCategories = useMemo(() => categories.filter((c) => !c.archivedAt), [categories]);

  const mergedTags = useMemo(() => {
    const map = new Map<string, string>();
    for (const tag of availableTags) {
      const trimmed = tag.trim();
      if (trimmed) map.set(trimmed.toLocaleLowerCase(), trimmed);
    }
    for (const selectedTag of route.tags) {
      const trimmed = selectedTag.trim();
      if (trimmed && !map.has(trimmed.toLocaleLowerCase())) {
        map.set(trimmed.toLocaleLowerCase(), trimmed);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [availableTags, route.tags]);

  const filteredTags = useMemo(() => {
    const q = tagQuery.trim().toLocaleLowerCase();
    if (!q) return mergedTags;
    return mergedTags.filter((tag) => tag.toLocaleLowerCase().includes(q));
  }, [mergedTags, tagQuery]);

  const activeSortMeta = SORT_OPTIONS.find((item) => item.value === route.sort) ?? SORT_OPTIONS[0];

  const toggleCategory = (id: string) => {
    const next = selectedCategoryIds.includes(id)
      ? selectedCategoryIds.filter((item) => item !== id)
      : [...selectedCategoryIds, id];
    onChange({ categoryIds: next, categoryId: next.length === 1 ? next[0] : '' });
  };

  const togglePriority = (priority: TaskPriority) => {
    const next = selectedPriorities.includes(priority)
      ? selectedPriorities.filter((item) => item !== priority)
      : [...selectedPriorities, priority].sort((a, b) => a - b);
    onChange({ priorities: next, priority: next.length === 1 ? next[0] : null });
  };

  const toggleTag = (tag: string) => {
    const key = tag.toLocaleLowerCase();
    const exists = route.tags.some((item) => item.toLocaleLowerCase() === key);
    const next = exists
      ? route.tags.filter((item) => item.toLocaleLowerCase() !== key)
      : [...route.tags, tag];
    onChange({ tags: next });
  };

  const applyEstimateBound = (bound: 'min' | 'max', raw: string) => {
    const trimmed = raw.trim();
    const parsed = trimmed === '' ? null : Math.max(0, Math.floor(Number(trimmed)));
    const nextValue = parsed !== null && Number.isFinite(parsed) ? parsed : null;
    if (bound === 'min') {
      setMinDraft(raw);
      onChange({
        estimateMin: nextValue,
        duration: nextValue !== null || route.estimateMax !== null ? null : route.duration,
      });
    } else {
      setMaxDraft(raw);
      onChange({
        estimateMax: nextValue,
        duration: nextValue !== null || route.estimateMin !== null ? null : route.duration,
      });
    }
  };

  const invertedEstimateRange =
    route.estimateMin !== null &&
    route.estimateMax !== null &&
    route.estimateMin > route.estimateMax;

  const handleModalKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }

    const typing = isInputLike(event.target);
    if (event.key === '/' && !typing) {
      event.preventDefault();
      if (tagSearchRef.current) {
        tagSearchRef.current.focus();
        tagSearchRef.current.select();
      } else {
        minEstRef.current?.focus();
        minEstRef.current?.select();
      }
      return;
    }

    if ((event.key === 'r' || event.key === 'R') && !typing) {
      if (activeFiltersCount > 0) {
        event.preventDefault();
        onClearAll();
      }
      return;
    }

    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!activeEl || !bodyRef.current?.contains(activeEl)) return;

    const currentGroup = activeEl.closest<HTMLElement>('[data-filter-group]');
    if (!currentGroup) return;

    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      if (typing && activeEl.tagName !== 'BUTTON') return;
      const rowGroup = activeEl.closest<HTMLElement>('[role="group"]') ?? currentGroup;
      const controls = getFocusableControls(rowGroup);
      const idx = controls.indexOf(activeEl);
      if (idx === -1 || controls.length <= 1) return;
      event.preventDefault();
      const nextIdx = event.key === 'ArrowRight'
        ? (idx + 1) % controls.length
        : (idx - 1 + controls.length) % controls.length;
      controls[nextIdx]?.focus({ preventScroll: false });
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (activeEl.tagName === 'INPUT' || activeEl.tagName === 'SELECT' || activeEl.tagName === 'TEXTAREA') {
        return;
      }
      const groups = Array.from(bodyRef.current.querySelectorAll<HTMLElement>('[data-filter-group]'));
      const groupIdx = groups.indexOf(currentGroup);
      if (groupIdx === -1) return;
      const targetGroup = groups[groupIdx + (event.key === 'ArrowDown' ? 1 : -1)];
      if (!targetGroup) return;
      const targetControls = getFocusableControls(targetGroup);
      if (!targetControls.length) return;
      event.preventDefault();
      targetControls[0].focus({ preventScroll: false });
      targetControls[0].scrollIntoView({ block: 'nearest' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        onKeyDown={handleModalKeyDown}
        onCloseAutoFocus={(event) => {
          if (returnFocusTo && returnFocusTo.isConnected) {
            event.preventDefault();
            returnFocusTo.focus({ preventScroll: true });
          }
        }}
        className="flex max-h-[min(88dvh,46rem)] w-[min(95vw,44rem)] max-w-2xl flex-col overflow-hidden rounded-2xl border border-border/80 p-0 shadow-2xl"
      >
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-muted/20 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle className="text-sm font-semibold text-foreground">
                  Filter &amp; Sort Tasks
                </DialogTitle>
                {typeof matchCount === 'number' && (
                  <span className="rounded-md border border-border/60 bg-background/70 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-muted-foreground">
                    {matchCount} {matchCount === 1 ? 'task' : 'tasks'}
                  </span>
                )}
              </div>
              <DialogDescription className="text-[11px] text-muted-foreground">
                {activeFiltersCount > 0
                  ? `${activeFiltersCount} active ${activeFiltersCount === 1 ? 'filter' : 'filters'}`
                  : 'All controls support arrow-key navigation'}
              </DialogDescription>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeFiltersCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClearAll}
                className="h-8 gap-1 px-2.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </Button>
            )}
            <DialogClose
              aria-label="Close task filters"
              className="flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-4 w-4" />
            </DialogClose>
          </div>
        </header>

        {/* Body */}
        <div
          ref={bodyRef}
          className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto px-5 py-4 md:grid-cols-2"
        >
          {/* Sort & Direction */}
          {!isRecurring && (
            <section
              data-filter-group="sort"
              className="space-y-2 rounded-xl border border-border/55 bg-muted/15 p-3.5 md:col-span-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <ArrowUpDown className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>Sort order</span>
                </span>
                <div className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-background/70 p-0.5" role="group" aria-label="Sort direction">
                  <button
                    type="button"
                    aria-pressed={route.sortDir === 'asc'}
                    onClick={() => onChange({ sortDir: 'asc' })}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      route.sortDir === 'asc'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <ArrowUp className="h-3 w-3" aria-hidden="true" />
                    <span>Asc</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={route.sortDir === 'desc'}
                    onClick={() => onChange({ sortDir: 'desc' })}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      route.sortDir === 'desc'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <ArrowDown className="h-3 w-3" aria-hidden="true" />
                    <span>Desc</span>
                  </button>
                  <span className="hidden sm:inline px-1.5 text-[10px] text-muted-foreground">
                    {route.sortDir === 'desc' ? activeSortMeta.descHint : activeSortMeta.ascHint}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sort field">
                {SORT_OPTIONS.map((option) => {
                  const pressed = route.sort === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => onChange({ sort: option.value })}
                      className={`tasks-filter-chip ${pressed ? 'tasks-filter-chip-active' : ''}`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Schedule & Time */}
          <section data-filter-group="schedule" className="space-y-2 rounded-xl border border-border/55 bg-muted/10 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Schedule &amp; time</span>
              {route.schedule && (
                <button type="button" className="text-[11px] font-medium text-primary hover:underline" onClick={() => onChange({ schedule: null })}>
                  Clear
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Schedule filters">
              {SCHEDULE_OPTIONS.map((option) => {
                const pressed = route.schedule === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => onChange({ schedule: pressed ? null : option.value })}
                    className={`tasks-filter-chip ${pressed ? 'tasks-filter-chip-active' : ''}`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Due Date Status */}
          <section data-filter-group="due" className="space-y-2 rounded-xl border border-border/55 bg-muted/10 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Due date status</span>
              {route.due && (
                <button type="button" className="text-[11px] font-medium text-primary hover:underline" onClick={() => onChange({ due: null })}>
                  Clear
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Due date filters">
              {DUE_OPTIONS.map((option) => {
                const pressed = route.due === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => onChange({ due: pressed ? null : option.value })}
                    className={`tasks-filter-chip ${pressed ? 'tasks-filter-chip-active' : ''}`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Estimate Duration + Custom Min/Max Range */}
          <section data-filter-group="estimate" className="space-y-2.5 rounded-xl border border-border/55 bg-muted/10 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Estimate duration</span>
              {(route.duration || route.estimateMin !== null || route.estimateMax !== null) && (
                <button
                  type="button"
                  className="text-[11px] font-medium text-primary hover:underline"
                  onClick={() => onChange({ duration: null, estimateMin: null, estimateMax: null })}
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Estimate duration presets">
              {DURATION_OPTIONS.map((option) => {
                const pressed = route.duration === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() =>
                      onChange({
                        duration: pressed ? null : option.value,
                        estimateMin: null,
                        estimateMax: null,
                      })
                    }
                    className={`tasks-filter-chip ${pressed ? 'tasks-filter-chip-active' : ''}`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 border-t border-border/40 pt-2">
              <label className="flex flex-1 items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="shrink-0">Min</span>
                <Input
                  ref={minEstRef}
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label="Minimum estimate minutes"
                  placeholder="0m"
                  value={minDraft}
                  onChange={(e) => applyEstimateBound('min', e.target.value)}
                  className="h-8 text-xs font-mono tabular-nums"
                />
              </label>
              <span className="text-xs text-muted-foreground">–</span>
              <label className="flex flex-1 items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="shrink-0">Max</span>
                <Input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label="Maximum estimate minutes"
                  placeholder="Any"
                  value={maxDraft}
                  onChange={(e) => applyEstimateBound('max', e.target.value)}
                  className="h-8 text-xs font-mono tabular-nums"
                />
              </label>
            </div>
            {invertedEstimateRange && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                Min is greater than Max — 0 tasks can match this range.
              </p>
            )}
          </section>

          {/* Priority + Repeat */}
          <section data-filter-group="priority" className="space-y-3 rounded-xl border border-border/55 bg-muted/10 p-3.5">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">Priority (multi-select)</span>
                {selectedPriorities.length > 0 && (
                  <button type="button" className="text-[11px] font-medium text-primary hover:underline" onClick={() => onChange({ priority: null, priorities: [] })}>
                    Clear
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Priority filters">
                {PRIORITY_OPTIONS.map((option) => {
                  const pressed = selectedPriorities.includes(option.value);
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => togglePriority(option.value)}
                      className={`tasks-filter-chip ${pressed ? 'tasks-filter-chip-active' : ''}`}
                    >
                      {option.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {!isRecurring && (
              <div className="space-y-2 border-t border-border/40 pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">Repeat</span>
                  {route.repeat && (
                    <button type="button" className="text-[11px] font-medium text-primary hover:underline" onClick={() => onChange({ repeat: null })}>
                      Clear
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Repeat filters">
                  {REPEAT_OPTIONS.map((option) => {
                    const pressed = route.repeat === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={pressed}
                        onClick={() => onChange({ repeat: pressed ? null : option.value })}
                        className={`tasks-filter-chip ${pressed ? 'tasks-filter-chip-active' : ''}`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Categories */}
          <section data-filter-group="categories" className="space-y-2 rounded-xl border border-border/55 bg-muted/10 p-3.5 md:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Categories (multi-select)</span>
              {selectedCategoryIds.length > 0 && (
                <button type="button" className="text-[11px] font-medium text-primary hover:underline" onClick={() => onChange({ categoryId: '', categoryIds: [] })}>
                  Clear
                </button>
              )}
            </div>
            <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto pr-0.5" role="group" aria-label="Category filters">
              {visibleCategories.map((category) => {
                const pressed = selectedCategoryIds.includes(category.id);
                return (
                  <button
                    key={category.id}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => toggleCategory(category.id)}
                    className={`tasks-filter-chip ${pressed ? 'tasks-filter-chip-active' : ''}`}
                  >
                    <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: category.color || '#6366f1' }} aria-hidden="true" />
                    <span className="truncate max-w-[11rem]">{category.name}</span>
                  </button>
                );
              })}
              {selectedCategoryIds
                .filter((id) => id !== UNCATEGORIZED_FILTER && !visibleCategories.some((cat) => cat.id === id))
                .map((id) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed
                    onClick={() => toggleCategory(id)}
                    className="tasks-filter-chip tasks-filter-chip-active"
                  >
                    Archived category
                  </button>
                ))}
              <button
                type="button"
                aria-pressed={selectedCategoryIds.includes(UNCATEGORIZED_FILTER)}
                onClick={() => toggleCategory(UNCATEGORIZED_FILTER)}
                className={`tasks-filter-chip ${selectedCategoryIds.includes(UNCATEGORIZED_FILTER) ? 'tasks-filter-chip-active' : ''}`}
              >
                Uncategorized
              </button>
            </div>
          </section>

          {/* Tags */}
          <section data-filter-group="tags" className="space-y-2 rounded-xl border border-border/55 bg-muted/10 p-3.5 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-foreground">
                <Hash className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>Tags (multi-select)</span>
              </span>
              <div className="flex items-center gap-2">
                {mergedTags.length > 6 && (
                  <Input
                    ref={tagSearchRef}
                    type="text"
                    value={tagQuery}
                    onChange={(e) => setTagQuery(e.target.value)}
                    placeholder="Filter tags… (/)"
                    aria-label="Filter available tags"
                    className="h-7 w-36 text-xs"
                  />
                )}
                {route.tags.length > 0 && (
                  <button type="button" className="text-[11px] font-medium text-primary hover:underline" onClick={() => onChange({ tags: [] })}>
                    Clear
                  </button>
                )}
              </div>
            </div>
            {filteredTags.length > 0 ? (
              <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto pr-0.5" role="group" aria-label="Tag filters">
                {filteredTags.map((tag) => {
                  const pressed = route.tags.some((item) => item.toLocaleLowerCase() === tag.toLocaleLowerCase());
                  return (
                    <button
                      key={tag}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => toggleTag(tag)}
                      className={`tasks-filter-chip ${pressed ? 'tasks-filter-chip-active' : ''}`}
                    >
                      <span>#{tag}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                {mergedTags.length === 0 ? 'No tags added to your tasks yet.' : 'No tags match that filter.'}
              </p>
            )}
          </section>

          {/* Goal & Status */}
          <section data-filter-group="goal-status" className="grid grid-cols-1 gap-3 rounded-xl border border-border/55 bg-muted/10 p-3.5 sm:grid-cols-2 md:col-span-2">
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-foreground">Goal</span>
              <select className={selectClass} value={route.goalId} onChange={(event) => onChange({ goalId: event.target.value })}>
                <option value="">All goals</option>
                {route.goalId && !goals.some((goal) => goal.id === route.goalId) && <option value={route.goalId}>Linked goal</option>}
                {goals.map((goal) => <option key={goal.id} value={goal.id}>{goal.title}</option>)}
              </select>
            </label>

            {!isRecurring && (isAllView || route.scope === 'all' || (route.view !== 'history' && route.view !== 'overdue')) && (
              <label className="block space-y-1.5">
                <span className="block text-xs font-semibold text-foreground">Status</span>
                <select className={selectClass} value={route.status ?? ''} onChange={(event) => onChange({ status: event.target.value as TaskStatus || null })}>
                  <option value="">Default for this list</option>
                  <option value="pending">Pending</option>
                  <option value="finished">Completed</option>
                  <option value="dropped">Dropped</option>
                </select>
              </label>
            )}
          </section>
        </div>

        {/* Keyboard Legend & Done Footer */}
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-muted/20 px-5 py-3">
          <p className="text-[11px] text-muted-foreground">
            <span className="font-mono text-foreground">↑↓</span> Section ·{' '}
            <span className="font-mono text-foreground">←→</span> Option ·{' '}
            <span className="font-mono text-foreground">Space</span> Toggle ·{' '}
            <span className="font-mono text-foreground">R</span> Reset ·{' '}
            <span className="font-mono text-foreground">Esc</span> Close
          </p>
          <Button type="button" size="sm" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
