import { CalendarDays, ChevronLeft, ChevronRight, SlidersHorizontal, SquareCheckBig, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { WorkspaceSearchInput } from '@/components/ui/workspace-search-input';
import type { Category } from '@/types/categories';
import type { TaskPriority, TaskStatus } from '@/types/tasks';
import { formatTaskDate, shiftTaskDate, UNCATEGORIZED_FILTER, type TaskDurationFilter, type TaskListRoute, type TaskRepeatFilter, type TaskScheduleFilter } from '@/utils/taskLists';
import { TaskDateOptions } from './TaskDateOptions';
import { useState, type RefObject } from 'react';
import { CssCollapse } from '@/components/ui/css-motion';

const views = [
  { id: 'all', title: 'All' },
  { id: 'today', title: 'Today' },
  { id: 'grid', title: 'Grid' },
  { id: 'upcoming', title: 'Upcoming' },
  { id: 'overdue', title: 'Overdue' },
  { id: 'recurring', title: 'Recurring' },
  { id: 'history', title: 'History' },
] as const;

const SCHEDULE_OPTIONS: readonly { value: TaskScheduleFilter; label: string }[] = [
  { value: 'unscheduled', label: 'Unscheduled' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'timed', label: 'With time' },
  { value: 'untimed', label: 'Date only' },
];

const REPEAT_OPTIONS: readonly { value: TaskRepeatFilter; label: string }[] = [
  { value: 'non_repeating', label: 'Non-repeating' },
  { value: 'repeating', label: 'Repeating' },
];

const PRIORITY_OPTIONS: readonly { value: TaskPriority; label: string; shortLabel: string }[] = [
  { value: 1, label: 'High priority', shortLabel: 'P1 High' },
  { value: 2, label: 'Medium priority', shortLabel: 'P2 Med' },
  { value: 3, label: 'Low priority', shortLabel: 'P3 Low' },
];

const DURATION_OPTIONS: readonly { value: TaskDurationFilter; label: string }[] = [
  { value: 'quick', label: '≤ 15m' },
  { value: 'medium', label: '15–45m' },
  { value: 'deep', label: '> 45m' },
  { value: 'unestimated', label: 'No estimate' },
];

const filterClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

interface TaskListToolbarProps {
  route: TaskListRoute;
  todayId: string;
  date: string;
  categories: Category[];
  goals: { id: string; title: string }[];
  overdueCount?: number;
  templateCount: number;
  canBulkEdit: boolean;
  bulkMode: boolean;
  bulkDisabled?: boolean;
  selectedCount: number;
  searchInputRef?: RefObject<HTMLInputElement>;
  filtersOpen?: boolean;
  onFiltersOpenChange?: (open: boolean) => void;
  searchShortcutHint?: string;
  filterShortcutHint?: string;
  onToggleBulkMode: () => void;
  onChange: (patch: Partial<TaskListRoute>, replace?: boolean) => void;
  onDate: (dateId: string) => void;
  onTemplates: (trigger: HTMLButtonElement) => void;
  onTrash?: () => void;
  trashOpen?: boolean;
}

export function TaskDateNavigation({ todayId, date, onDate }: { todayId: string; date: string; onDate: (dateId: string) => void }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const previous = shiftTaskDate(date, -1);
  const next = shiftTaskDate(date, 1);
  return <div className="flex items-center gap-1">
    {date && <Button variant="ghost" size="icon" aria-label="Previous day" disabled={!previous} onClick={() => onDate(previous)}><ChevronLeft aria-hidden="true" /></Button>}
    <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="tasks-date-label" aria-label={date ? `Choose date, currently ${formatTaskDate(date, true)}` : 'Choose a date'}><CalendarDays aria-hidden="true" /><span key={date || 'choose'} className="tasks-view-enter inline-block">{date ? formatTaskDate(date, true) : 'Choose date'}</span></Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Jump to date" className="w-[min(22rem,calc(100vw-2rem))] p-0" scrollClassName="p-4">
        {pickerOpen && <TaskDateOptions todayId={todayId} initialDateId={date || todayId} calendarOnly submitLabel="Open date"
          onSelect={(value) => { onDate(value); setPickerOpen(false); }} />}
      </PopoverContent>
    </Popover>
    {date && <Button variant="ghost" size="icon" aria-label="Next day" disabled={!next} onClick={() => onDate(next)}><ChevronRight aria-hidden="true" /></Button>}
  </div>;
}

export function TaskListToolbar({
  route, todayId, date, categories, goals, overdueCount, templateCount,
  canBulkEdit, bulkMode, bulkDisabled, selectedCount,
  searchInputRef, filtersOpen: controlledFiltersOpen, onFiltersOpenChange,
  searchShortcutHint = '/', filterShortcutHint = 'F',
  onToggleBulkMode,
  onChange, onDate, onTemplates,
  onTrash, trashOpen,
}: TaskListToolbarProps) {
  const [uncontrolledFiltersOpen, setUncontrolledFiltersOpen] = useState(false);
  const filtersOpen = controlledFiltersOpen ?? uncontrolledFiltersOpen;
  const setFiltersOpen = onFiltersOpenChange ?? setUncontrolledFiltersOpen;
  const tomorrow = shiftTaskDate(todayId, 1);
  const selectedCategoryIds = route.categoryIds.length ? route.categoryIds : route.categoryId ? [route.categoryId] : [];
  const selectedPriorities = route.priorities.length ? route.priorities : route.priority ? [route.priority] : [];
  const activeFilters = selectedCategoryIds.length + Number(Boolean(route.goalId)) + selectedPriorities.length
    + Number(Boolean(route.schedule)) + Number(Boolean(route.repeat)) + Number(Boolean(route.duration))
    + Number(Boolean(route.status && route.view !== 'history' && route.view !== 'recurring'))
    + Number(route.sort !== 'default' && route.view !== 'recurring');
  const isAllView = route.view === 'all';
  const isRecurring = route.view === 'recurring';
  const isGrid = route.view === 'grid';
  const hasScopeControl = !isAllView && (route.search.trim() || route.goalId || route.scope === 'all');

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
  const clearAllFilters = () =>
    onChange({ categoryId: '', categoryIds: [], goalId: '', priority: null, priorities: [], status: null, schedule: null, repeat: null, duration: null, sort: 'default' });
  const visibleCategories = categories.filter((category) => !category.archivedAt);
  const inlineCategories = visibleCategories.slice(0, 6);
  const scheduleLabel = (value: TaskScheduleFilter) => SCHEDULE_OPTIONS.find((item) => item.value === value)?.label ?? value;
  const repeatLabel = (value: TaskRepeatFilter) => REPEAT_OPTIONS.find((item) => item.value === value)?.label ?? value;
  const durationLabel = (value: TaskDurationFilter) => DURATION_OPTIONS.find((item) => item.value === value)?.label ?? value;
  const categoryLabel = (id: string) => id === UNCATEGORIZED_FILTER
    ? 'No category'
    : (categories.find((category) => category.id === id)?.name ?? 'Linked category');

  return (
    <div className="tasks-toolbar">
      <div className="tasks-toolbar-controls">
      <nav aria-label="Task lists" data-keyboard-tabs data-keyboard-tabs-primary className="tasks-view-tabs">
        {views.flatMap((view) => {
          const active = route.view === view.id;
          const tab = <Button key={view.id} size="sm" variant="ghost" className="tasks-view-tab" aria-current={active ? 'page' : undefined}
            onClick={() => onChange({ view: view.id, date: '', start: '', status: null, scope: 'view', taskId: '' })}>
            {active && <span aria-hidden="true" className="ui-enter-fade tasks-tab-indicator" />}
            <span className="relative">{view.title}</span>
          </Button>;
          return view.id === 'today' ? [tab, <Button key="tomorrow" variant="ghost" className="tasks-view-tab" size="sm"
            disabled={!tomorrow} aria-current={route.view === 'day' && date === tomorrow ? 'date' : undefined} onClick={() => onDate(tomorrow)}>
              {route.view === 'day' && date === tomorrow && <span aria-hidden="true" className="ui-enter-fade tasks-tab-indicator" />}
              <span className="relative">Tomorrow</span></Button>] : [tab];
        })}
        {onTrash && (
          <Button
            key="trash"
            size="sm"
            variant="ghost"
            className="tasks-view-tab"
            aria-current={trashOpen ? 'page' : undefined}
            onClick={onTrash}
          >
            {trashOpen && <span aria-hidden="true" className="ui-enter-fade tasks-tab-indicator" />}
            <span className="relative">Trash</span>
          </Button>
        )}
      </nav>
      <div className="tasks-toolbar-tools">
        <WorkspaceSearchInput
          ref={searchInputRef}
          aria-label={isRecurring ? 'Search recurring tasks' : isGrid ? 'Search weekly grid' : 'Search tasks'}
          placeholder={isRecurring ? 'Search recurring tasks' : isGrid ? 'Search grid tasks' : 'Search tasks'}
          value={route.search}
          variant="compact"
          containerClassName="tasks-search"
          onChange={(event) => onChange({ search: event.target.value }, true)}
          onClear={() => onChange({ search: '' }, true)}
        />
        {!isRecurring && !isGrid && hasScopeControl && <label className="shrink-0">
          <span className="sr-only">Search scope</span>
          <select className={filterClass} value={route.scope} onChange={(event) => onChange({ scope: event.target.value === 'all' ? 'all' : 'view' })}>
            <option value="view">This view</option><option value="all">All tasks</option>
          </select>
        </label>}
        <Popover open={filtersOpen} onOpenChange={setFiltersOpen}>
          <Tooltip delayDuration={250}>
            <TooltipTrigger asChild>
              <PopoverTrigger asChild>
                <Button variant={activeFilters ? 'secondary' : 'ghost'} size="sm" aria-expanded={filtersOpen}>
                  <SlidersHorizontal aria-hidden="true" className="size-4" />Filters{activeFilters > 0 && ` (${activeFilters})`}
                </Button>
              </PopoverTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="flex items-center gap-1.5 text-xs">
              <span>Filters</span>
            </TooltipContent>
          </Tooltip>
          <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] p-0" scrollClassName="space-y-3.5 p-4" aria-label="Task filters">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Schedule &amp; time</span>
                {route.schedule && (
                  <button type="button" className="text-[11px] font-medium text-primary hover:underline" onClick={() => onChange({ schedule: null })}>Any</button>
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
            </div>

            {!isRecurring && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">Repeat</span>
                  {route.repeat && (
                    <button type="button" className="text-[11px] font-medium text-primary hover:underline" onClick={() => onChange({ repeat: null })}>Any</button>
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

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Categories (multi-select)</span>
                {selectedCategoryIds.length > 0 && (
                  <button type="button" className="text-[11px] font-medium text-primary hover:underline" onClick={() => onChange({ categoryId: '', categoryIds: [] })}>Clear</button>
                )}
              </div>
              <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-0.5" role="group" aria-label="Category filters">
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
                      <span className="truncate max-w-[10rem]">{category.name}</span>
                    </button>
                  );
                })}
                {selectedCategoryIds.filter((id) => id !== UNCATEGORIZED_FILTER && !visibleCategories.some((cat) => cat.id === id)).map((id) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed
                    onClick={() => toggleCategory(id)}
                    className="tasks-filter-chip tasks-filter-chip-active"
                  >
                    Linked category
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={selectedCategoryIds.includes(UNCATEGORIZED_FILTER)}
                  onClick={() => toggleCategory(UNCATEGORIZED_FILTER)}
                  className={`tasks-filter-chip ${selectedCategoryIds.includes(UNCATEGORIZED_FILTER) ? 'tasks-filter-chip-active' : ''}`}
                >
                  No category
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-muted-foreground block">Priority</span>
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

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Estimate</span>
                {route.duration && (
                  <button type="button" className="text-[11px] font-medium text-primary hover:underline" onClick={() => onChange({ duration: null })}>Any</button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Estimate duration filters">
                {DURATION_OPTIONS.map((option) => {
                  const pressed = route.duration === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => onChange({ duration: pressed ? null : option.value })}
                      className={`tasks-filter-chip ${pressed ? 'tasks-filter-chip-active' : ''}`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block space-y-1 text-sm"><span>Goal</span>
              <select className={filterClass} value={route.goalId} onChange={(event) => onChange({ goalId: event.target.value })}>
                <option value="">All goals</option>
                {route.goalId && !goals.some((goal) => goal.id === route.goalId) && <option value={route.goalId}>Linked goal</option>}
                {goals.map((goal) => <option key={goal.id} value={goal.id}>{goal.title}</option>)}
              </select>
            </label>
            {!isRecurring && (isAllView || route.scope === 'all' || (route.view !== 'history' && route.view !== 'overdue')) &&
              <label className="block space-y-1 text-sm"><span>Status</span>
                <select className={filterClass} value={route.status ?? ''} onChange={(event) => onChange({ status: event.target.value as TaskStatus || null })}>
                  <option value="">Default for this list</option><option value="pending">Pending</option><option value="finished">Completed</option><option value="dropped">Dropped</option>
                </select>
              </label>}
            {!isRecurring && <label className="block space-y-1 text-sm"><span>Sort</span>
              <select className={filterClass} value={route.sort} onChange={(event) => onChange({ sort: event.target.value as TaskListRoute['sort'] })}>
                <option value="default">{route.view === 'today' && route.scope === 'view' ? 'Manual order' : 'Default order'}</option>
                <option value="date">Planned date</option><option value="priority">Priority</option><option value="title">Title</option>
              </select>
            </label>}
            {activeFilters > 0 && (
              <div className="flex justify-end border-t border-border/50 pt-2">
                <Button type="button" variant="ghost" size="sm" onClick={clearAllFilters}>Clear all filters</Button>
              </div>
            )}
          </PopoverContent>
        </Popover>
        {canBulkEdit && (
          <Button
            type="button"
            variant={bulkMode ? 'secondary' : 'outline'}
            size="sm"
            disabled={bulkDisabled && !bulkMode}
            aria-pressed={bulkMode}
            aria-label={bulkMode ? 'Exit bulk edit mode' : 'Bulk edit tasks'}
            title={bulkMode ? 'Exit bulk edit mode' : 'Select tasks for bulk editing'}
            onClick={onToggleBulkMode}
            className={`tasks-toolbar-bulk-btn h-8 shrink-0 whitespace-nowrap gap-1.5 px-2.5 text-xs font-medium ${
              bulkMode ? 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/15' : 'border-border/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            <SquareCheckBig aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{bulkMode ? (selectedCount > 0 ? `Done (${selectedCount})` : 'Done') : 'Bulk edit'}</span>
          </Button>
        )}
        {templateCount > 0 && <Button variant="ghost" size="sm" onClick={event => onTemplates(event.currentTarget)}>Templates</Button>}
      </div>
      </div>
      <CssCollapse open={isAllView}>
        {isAllView && (
          <div className="tasks-quick-filters" role="group" aria-label="Quick task filters">
            {SCHEDULE_OPTIONS.slice(0, 3).map((option) => {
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
            <span className="h-4 w-px bg-border/60" aria-hidden="true" />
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
            {inlineCategories.length > 0 && <span className="h-4 w-px bg-border/60" aria-hidden="true" />}
            {inlineCategories.map((category) => {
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
                  <span className="truncate max-w-[8.5rem]">{category.name}</span>
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={selectedCategoryIds.includes(UNCATEGORIZED_FILTER)}
              onClick={() => toggleCategory(UNCATEGORIZED_FILTER)}
              className={`tasks-filter-chip ${selectedCategoryIds.includes(UNCATEGORIZED_FILTER) ? 'tasks-filter-chip-active' : ''}`}
            >
              No category
            </button>
            <span className="h-4 w-px bg-border/60" aria-hidden="true" />
            {DURATION_OPTIONS.slice(0, 2).map((option) => {
              const pressed = route.duration === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => onChange({ duration: pressed ? null : option.value })}
                  className={`tasks-filter-chip ${pressed ? 'tasks-filter-chip-active' : ''}`}
                >
                  {option.label}
                </button>
              );
            })}
            {visibleCategories.length > inlineCategories.length && (
              <button type="button" onClick={() => setFiltersOpen(true)} className="tasks-filter-chip">
                +{visibleCategories.length - inlineCategories.length} categories
              </button>
            )}
          </div>
        )}
      </CssCollapse>
      <CssCollapse open={activeFilters > 0}>
        {activeFilters > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Applied task filters">
            {route.schedule && (
              <Button variant="secondary" size="sm" onClick={() => onChange({ schedule: null })} aria-label="Remove schedule filter">
                {scheduleLabel(route.schedule)}<X aria-hidden="true" />
              </Button>
            )}
            {route.repeat && (
              <Button variant="secondary" size="sm" onClick={() => onChange({ repeat: null })} aria-label="Remove repeat filter">
                {repeatLabel(route.repeat)}<X aria-hidden="true" />
              </Button>
            )}
            {route.duration && (
              <Button variant="secondary" size="sm" onClick={() => onChange({ duration: null })} aria-label="Remove duration filter">
                {durationLabel(route.duration)}<X aria-hidden="true" />
              </Button>
            )}
            {selectedCategoryIds.map((id) => (
              <Button key={id} variant="secondary" size="sm" onClick={() => toggleCategory(id)} aria-label={`Remove category filter ${categoryLabel(id)}`}>
                {categoryLabel(id)}<X aria-hidden="true" />
              </Button>
            ))}
            {route.goalId && <Button variant="secondary" size="sm" onClick={() => onChange({ goalId: '' })} aria-label="Remove goal filter">
              {goals.find((goal) => goal.id === route.goalId)?.title ?? 'Linked goal'}<X aria-hidden="true" />
            </Button>}
            {selectedPriorities.map((priority) => (
              <Button key={priority} variant="secondary" size="sm" onClick={() => togglePriority(priority)} aria-label={`Remove ${['High', 'Medium', 'Low'][priority - 1]} priority filter`}>
                {['High', 'Medium', 'Low'][priority - 1]} priority<X aria-hidden="true" />
              </Button>
            ))}
            {route.status && route.view !== 'history' && route.view !== 'recurring' &&
              <Button variant="secondary" size="sm" onClick={() => onChange({ status: null })} aria-label="Remove status filter">
                {route.status === 'finished' ? 'Completed' : route.status === 'dropped' ? 'Dropped' : 'Pending'}<X aria-hidden="true" />
              </Button>}
            {route.sort !== 'default' && route.view !== 'recurring' && (
              <Button variant="secondary" size="sm" onClick={() => onChange({ sort: 'default' })} aria-label="Reset sort order">
                Sort: {route.sort}<X aria-hidden="true" />
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={clearAllFilters}>Clear filters</Button>
          </div>
        )}
      </CssCollapse>
      {date && <span className="sr-only" aria-live="polite">{formatTaskDate(date, true)}</span>}
    </div>
  );
}
