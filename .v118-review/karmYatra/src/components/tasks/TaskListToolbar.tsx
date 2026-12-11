import { CalendarDays, Check, ChevronLeft, ChevronRight, MoreVertical, SlidersHorizontal, SquareCheckBig, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { FloatingSyntaxGuide } from '@/components/ui/FloatingSyntaxGuide';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { WorkspaceSearchInput, insertTextIntoInput } from '@/components/ui/workspace-search-input';
import { TASK_SEARCH_SYNTAX_GROUPS } from '@/utils/taskSearchQuery';
import type { Category } from '@/types/categories';
import type { TaskPriority } from '@/types/tasks';
import {
  formatTaskDate,
  shiftTaskDate,
  UNCATEGORIZED_FILTER,
  type TaskDueFilter,
  type TaskDurationFilter,
  type TaskListRoute,
  type TaskRepeatFilter,
  type TaskScheduleFilter,
  type TaskSortMode,
} from '@/utils/taskLists';
import { TaskDateOptions } from './TaskDateOptions';
import {
  DUE_OPTIONS,
  DURATION_OPTIONS,
  REPEAT_OPTIONS,
  SCHEDULE_OPTIONS,
  SORT_OPTIONS,
  TaskFilterModal,
} from './TaskFilterModal';
import { useRef, useState, type RefObject } from 'react';
import { CssCollapse } from '@/components/ui/css-motion';

const views = [
  { id: 'all', title: 'All' },
  { id: 'today', title: 'Today' },
  { id: 'grid', title: 'Grid' },
] as const;

const overflowViews = [
  { id: 'upcoming', title: 'Upcoming' },
  { id: 'overdue', title: 'Overdue' },
  { id: 'recurring', title: 'Recurring' },
  { id: 'history', title: 'History' },
] as const;

const filterClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function formatEstimateRangeLabel(min: number | null, max: number | null): string {
  if (min !== null && max !== null) return `Est: ${min}–${max}m`;
  if (min !== null) return `Est: ≥ ${min}m`;
  if (max !== null) return `Est: ≤ ${max}m`;
  return 'Estimate';
}

interface TaskListToolbarProps {
  route: TaskListRoute;
  todayId: string;
  date: string;
  categories: Category[];
  goals: { id: string; title: string }[];
  availableTags?: readonly string[];
  matchCount?: number;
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
  bulkShortcutHint?: string;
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
  route, todayId, date, categories, goals, availableTags = [], matchCount, overdueCount: _overdueCount, templateCount,
  canBulkEdit, bulkMode, bulkDisabled, selectedCount,
  searchInputRef, filtersOpen: controlledFiltersOpen, onFiltersOpenChange,
  searchShortcutHint: _searchShortcutHint = '/', filterShortcutHint = 'F', bulkShortcutHint = 'B',
  onToggleBulkMode,
  onChange, onDate, onTemplates,
  onTrash, trashOpen,
}: TaskListToolbarProps) {
  const [uncontrolledFiltersOpen, setUncontrolledFiltersOpen] = useState(false);
  const [searchHovered, setSearchHovered] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const localSearchRef = useRef<HTMLInputElement | null>(null);
  const filtersOpen = controlledFiltersOpen ?? uncontrolledFiltersOpen;
  const setFiltersOpen = onFiltersOpenChange ?? setUncontrolledFiltersOpen;
  const filtersTriggerRef = useRef<HTMLButtonElement>(null);
  const tomorrow = shiftTaskDate(todayId, 1);
  const isAllView = route.view === 'all';
  const isRecurring = route.view === 'recurring';
  const isGrid = route.view === 'grid';
  const searchPlaceholder = isRecurring
    ? 'Search recurring tasks…'
    : isGrid
      ? 'Search weekly grid…'
      : route.view === 'all' || route.scope === 'all'
        ? 'Search all tasks…'
        : route.view === 'today'
          ? 'Search today…'
          : route.view === 'day' && date === tomorrow
            ? 'Search tomorrow…'
            : route.view === 'day' && date
              ? `Search ${formatTaskDate(date)}…`
              : `Search ${route.view}…`;
  const selectedCategoryIds = route.categoryIds.length ? route.categoryIds : route.categoryId ? [route.categoryId] : [];
  const selectedPriorities = route.priorities.length ? route.priorities : route.priority ? [route.priority] : [];
  const allPrioritiesSelected = selectedPriorities.length === 3;
  const hasCustomEstimate = route.estimateMin !== null || route.estimateMax !== null;
  const hasNonDefaultSort = (route.sort !== 'default' || route.sortDir !== 'asc') && route.view !== 'recurring';
  const activeFilters =
    selectedCategoryIds.length
    + Number(Boolean(route.goalId))
    + selectedPriorities.length
    + route.tags.length
    + Number(Boolean(route.schedule))
    + Number(Boolean(route.repeat))
    + Number(Boolean(route.due))
    + Number(Boolean(route.duration) || hasCustomEstimate)
    + Number(Boolean(route.status && route.view !== 'history' && route.view !== 'recurring'))
    + Number(hasNonDefaultSort);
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
  const toggleTag = (tag: string) => {
    const key = tag.toLocaleLowerCase();
    const next = route.tags.filter((item) => item.toLocaleLowerCase() !== key);
    onChange({ tags: next.length === route.tags.length ? [...route.tags, tag] : next });
  };
  const clearAllFilters = () =>
    onChange({
      categoryId: '',
      categoryIds: [],
      goalId: '',
      priority: null,
      priorities: [],
      tags: [],
      status: null,
      schedule: null,
      repeat: null,
      due: null,
      duration: null,
      estimateMin: null,
      estimateMax: null,
      sort: 'default',
      sortDir: 'asc',
    });
  const visibleCategories = categories.filter((category) => !category.archivedAt);
  const inlineCategories = visibleCategories.slice(0, 6);
  const scheduleLabel = (value: TaskScheduleFilter) => SCHEDULE_OPTIONS.find((item) => item.value === value)?.label ?? value;
  const repeatLabel = (value: TaskRepeatFilter) => REPEAT_OPTIONS.find((item) => item.value === value)?.label ?? value;
  const dueLabel = (value: TaskDueFilter) => DUE_OPTIONS.find((item) => item.value === value)?.label ?? value;
  const durationLabel = (value: TaskDurationFilter) => DURATION_OPTIONS.find((item) => item.value === value)?.label ?? value;
  const sortLabel = (value: TaskSortMode) => SORT_OPTIONS.find((item) => item.value === value)?.label ?? value;
  const categoryLabel = (id: string) => id === UNCATEGORIZED_FILTER
    ? 'Uncategorized'
    : (categories.find((category) => category.id === id)?.name ?? 'Linked category');

  const activeOverflowTitle = trashOpen
    ? 'Trash'
    : route.view === 'day' && date === tomorrow
      ? 'Tomorrow'
      : overflowViews.find((view) => view.id === route.view)?.title ?? '';

  return (
    <div className="tasks-toolbar">
      <div className="tasks-toolbar-controls">
      <nav aria-label="Task lists" data-keyboard-tabs data-keyboard-tabs-primary className="tasks-view-tabs">
        {views.map((view) => {
          const active = !trashOpen && route.view === view.id;
          return (
            <Button key={view.id} size="sm" variant="ghost" className="tasks-view-tab" aria-current={active ? 'page' : undefined}
              onClick={() => onChange({ view: view.id, date: '', start: '', status: null, scope: 'view', taskId: '' })}>
              {active && <span aria-hidden="true" className="ui-enter-fade tasks-tab-indicator" />}
              <span className="relative">{view.title}</span>
            </Button>
          );
        })}
        <DropdownMenu>
          <Tooltip delayDuration={250}>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  data-keyboard-tab-skip
                  className="tasks-view-tab gap-1"
                  aria-current={activeOverflowTitle ? 'page' : undefined}
                  aria-label={activeOverflowTitle ? `More task views, active: ${activeOverflowTitle}` : 'More task views'}
                >
                  {activeOverflowTitle && <span aria-hidden="true" className="ui-enter-fade tasks-tab-indicator" />}
                  <MoreVertical aria-hidden="true" className="relative size-4 shrink-0" />
                  {activeOverflowTitle && <span className="relative">{activeOverflowTitle}</span>}
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              More views (Tomorrow, Upcoming, Overdue, Recurring, History, Trash)
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="start" className="min-w-[10.5rem]">
            <DropdownMenuItem
              disabled={!tomorrow}
              onSelect={() => onDate(tomorrow)}
              className="flex items-center justify-between gap-2"
            >
              <span>Tomorrow</span>
              {!trashOpen && route.view === 'day' && date === tomorrow && (
                <Check aria-hidden="true" className="size-3.5 text-primary" />
              )}
            </DropdownMenuItem>
            {overflowViews.map((view) => {
              const itemActive = !trashOpen && route.view === view.id;
              return (
                <DropdownMenuItem
                  key={view.id}
                  onSelect={() => onChange({ view: view.id, date: '', start: '', status: null, scope: 'view', taskId: '' })}
                  className="flex items-center justify-between gap-2"
                >
                  <span>{view.title}</span>
                  {itemActive && <Check aria-hidden="true" className="size-3.5 text-primary" />}
                </DropdownMenuItem>
              );
            })}
            {onTrash && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={onTrash}
                  className="flex items-center justify-between gap-2"
                >
                  <span>Trash</span>
                  {trashOpen && <Check aria-hidden="true" className="size-3.5 text-primary" />}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>
      <div className="tasks-toolbar-tools">
        <div
          className="relative min-w-0"
          onMouseEnter={() => setSearchHovered(true)}
          onMouseLeave={() => setSearchHovered(false)}
          onFocusCapture={() => setSearchFocused(true)}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setSearchFocused(false);
            }
          }}
        >
          <WorkspaceSearchInput
            ref={(el) => {
              localSearchRef.current = el;
              if (searchInputRef && 'current' in searchInputRef) {
                (searchInputRef as React.MutableRefObject<HTMLInputElement | null>).current = el;
              }
            }}
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={route.search}
            variant="compact"
            containerClassName="tasks-search"
            onChange={(event) => onChange({ search: event.target.value }, true)}
            onClear={() => onChange({ search: '' }, true)}
          />
          <FloatingSyntaxGuide
            title="Smart Search Palette"
            subtitle="Combine priority, duration (~50m>, ~50m~>, ~50m.>), #categories, and @dates."
            groups={TASK_SEARCH_SYNTAX_GROUPS}
            typedLength={route.search.length}
            active={searchHovered || searchFocused}
            badgeLabel="Search syntax"
            align="right"
            onInsertToken={(token) => {
              const input = localSearchRef.current;
              const prefix = route.search && !route.search.endsWith(' ') ? ' ' : '';
              const nextValue = `${route.search}${prefix}${token}`;
              if (input) {
                input.focus({ preventScroll: true });
                insertTextIntoInput(input, `${prefix}${token}`);
              } else {
                onChange({ search: nextValue }, true);
              }
            }}
          />
        </div>
        {!isRecurring && !isGrid && hasScopeControl && <label className="shrink-0">
          <span className="sr-only">Search scope</span>
          <select className={filterClass} value={route.scope} onChange={(event) => onChange({ scope: event.target.value === 'all' ? 'all' : 'view' })}>
            <option value="view">This view</option><option value="all">All tasks</option>
          </select>
        </label>}
        <Tooltip delayDuration={250}>
          <TooltipTrigger asChild>
            <Button
              ref={filtersTriggerRef}
              type="button"
              variant={activeFilters ? 'secondary' : 'ghost'}
              size="sm"
              aria-expanded={filtersOpen}
              aria-haspopup="dialog"
              onClick={() => setFiltersOpen(!filtersOpen)}
              className="shrink-0 whitespace-nowrap"
            >
              <SlidersHorizontal aria-hidden="true" className="size-4" />
              <span>Filters{activeFilters > 0 ? ` (${activeFilters})` : ''}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="flex items-center gap-1.5 text-xs">
            <span>Filters &amp; sort</span>
            {filterShortcutHint && (
              <kbd className="rounded border border-border/60 bg-background/70 px-1 py-0.5 font-mono text-[10px]">
                {filterShortcutHint}
              </kbd>
            )}
          </TooltipContent>
        </Tooltip>
        <TaskFilterModal
          open={filtersOpen}
          onOpenChange={setFiltersOpen}
          route={route}
          categories={categories}
          goals={goals}
          availableTags={availableTags}
          matchCount={matchCount}
          activeFiltersCount={activeFilters}
          returnFocusTo={filtersTriggerRef.current}
          onChange={onChange}
          onClearAll={clearAllFilters}
        />
        {canBulkEdit && (
          <Tooltip delayDuration={250}>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant={bulkMode ? 'secondary' : 'outline'}
                size="sm"
                disabled={bulkDisabled && !bulkMode}
                aria-pressed={bulkMode}
                aria-label={bulkMode ? 'Exit bulk edit mode' : 'Bulk edit tasks'}
                aria-keyshortcuts={bulkShortcutHint || undefined}
                onClick={onToggleBulkMode}
                className={`tasks-toolbar-bulk-btn h-8 shrink-0 whitespace-nowrap gap-1.5 px-2.5 text-xs font-medium ${
                  bulkMode ? 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/15' : 'border-border/60 text-muted-foreground hover:text-foreground'
                }`}
              >
                <SquareCheckBig aria-hidden="true" className="size-3.5 shrink-0" />
                <span>{bulkMode ? (selectedCount > 0 ? `Done (${selectedCount})` : 'Done') : 'Bulk edit'}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="flex items-center gap-1.5 text-xs">
              <span>{bulkMode ? 'Exit bulk edit mode' : 'Select tasks for bulk editing'}</span>
              {bulkShortcutHint && (
                <kbd className="rounded border border-border/60 bg-background/70 px-1 py-0.5 font-mono text-[10px]">
                  {bulkShortcutHint}
                </kbd>
              )}
            </TooltipContent>
          </Tooltip>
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
            <button
              type="button"
              aria-label="Filter tasks by assigned priority"
              aria-pressed={allPrioritiesSelected}
              onClick={() => onChange({ priorities: allPrioritiesSelected ? [] : [1, 2, 3], priority: null })}
              className={`tasks-filter-chip ${allPrioritiesSelected ? 'tasks-filter-chip-active' : ''}`}
            >
              Priority
            </button>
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
              Uncategorized
            </button>
            <span className="h-4 w-px bg-border/60" aria-hidden="true" />
            {DURATION_OPTIONS.slice(0, 2).map((option) => {
              const pressed = route.duration === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => onChange({ duration: pressed ? null : option.value, estimateMin: null, estimateMax: null })}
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
            {route.due && (
              <Button variant="secondary" size="sm" onClick={() => onChange({ due: null })} aria-label="Remove due date filter">
                {dueLabel(route.due)}<X aria-hidden="true" />
              </Button>
            )}
            {route.duration && (
              <Button variant="secondary" size="sm" onClick={() => onChange({ duration: null })} aria-label="Remove duration filter">
                {durationLabel(route.duration)}<X aria-hidden="true" />
              </Button>
            )}
            {hasCustomEstimate && (
              <Button variant="secondary" size="sm" onClick={() => onChange({ estimateMin: null, estimateMax: null })} aria-label="Remove custom estimate range filter">
                {formatEstimateRangeLabel(route.estimateMin, route.estimateMax)}<X aria-hidden="true" />
              </Button>
            )}
            {selectedCategoryIds.map((id) => (
              <Button key={id} variant="secondary" size="sm" onClick={() => toggleCategory(id)} aria-label={`Remove category filter ${categoryLabel(id)}`}>
                {categoryLabel(id)}<X aria-hidden="true" />
              </Button>
            ))}
            {route.tags.map((tag) => (
              <Button key={tag} variant="secondary" size="sm" onClick={() => toggleTag(tag)} aria-label={`Remove tag filter ${tag}`}>
                #{tag}<X aria-hidden="true" />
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
            {hasNonDefaultSort && (
              <Button variant="secondary" size="sm" onClick={() => onChange({ sort: 'default', sortDir: 'asc' })} aria-label="Reset sort order">
                {route.sort === 'default' && route.sortDir === 'desc'
                  ? 'Order: Reversed'
                  : `Sort: ${sortLabel(route.sort)} (${route.sortDir === 'desc' ? 'Desc' : 'Asc'})`}
                <X aria-hidden="true" />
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
