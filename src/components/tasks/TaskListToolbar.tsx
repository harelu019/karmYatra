import { CalendarDays, ChevronLeft, ChevronRight, Search, SlidersHorizontal, SquareCheckBig, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { Category } from '@/types/categories';
import type { TaskPriority, TaskStatus } from '@/types/tasks';
import { formatTaskDate, shiftTaskDate, type TaskListRoute } from '@/utils/taskLists';
import { TaskDateOptions } from './TaskDateOptions';
import { useId, useState, type RefObject } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';

const views = [
  { id: 'today', title: 'Today' },
  { id: 'upcoming', title: 'Upcoming' },
  { id: 'overdue', title: 'Overdue' },
  { id: 'recurring', title: 'Recurring' },
  { id: 'history', title: 'History' },
] as const;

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
  const navigationId = useId();
  const [uncontrolledFiltersOpen, setUncontrolledFiltersOpen] = useState(false);
  const filtersOpen = controlledFiltersOpen ?? uncontrolledFiltersOpen;
  const setFiltersOpen = onFiltersOpenChange ?? setUncontrolledFiltersOpen;
  const tomorrow = shiftTaskDate(todayId, 1);
  const activeFilters = Number(Boolean(route.categoryId)) + Number(Boolean(route.goalId)) + Number(Boolean(route.priority))
    + Number(Boolean(route.status && route.view !== 'history' && route.view !== 'recurring'))
    + Number(route.sort !== 'default' && route.view !== 'recurring');
  const isRecurring = route.view === 'recurring';
  const hasScopeControl = route.search.trim() || route.goalId || route.scope === 'all';

  return (
    <div className="tasks-toolbar">
      <div className="tasks-toolbar-controls">
      <LayoutGroup id={navigationId}><nav aria-label="Task lists" data-keyboard-tabs data-keyboard-tabs-primary className="tasks-view-tabs">
        {views.flatMap((view) => {
          const active = route.view === view.id;
          const tab = <Button key={view.id} size="sm" variant="ghost" className="tasks-view-tab" aria-current={active ? 'page' : undefined}
            onClick={() => onChange({ view: view.id, date: '', start: '', status: null, scope: 'view', taskId: '' })}>
            {active && <motion.span layoutId="active-task-view" className="tasks-tab-indicator" transition={{ type: 'spring', stiffness: 440, damping: 38 }} />}
            <span className="relative">{view.title}</span>
          </Button>;
          return view.id === 'today' ? [tab, <Button key="tomorrow" variant="ghost" className="tasks-view-tab" size="sm"
            disabled={!tomorrow} aria-current={route.view === 'day' && date === tomorrow ? 'date' : undefined} onClick={() => onDate(tomorrow)}>
              {route.view === 'day' && date === tomorrow && <motion.span layoutId="active-task-view" className="tasks-tab-indicator" transition={{ type: 'spring', stiffness: 440, damping: 38 }} />}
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
            {trashOpen && <motion.span layoutId="active-task-view" className="tasks-tab-indicator" transition={{ type: 'spring', stiffness: 440, damping: 38 }} />}
            <span className="relative">Trash</span>
          </Button>
        )}
      </nav></LayoutGroup>
      <div className="tasks-toolbar-tools">
        <div className="tasks-search" data-filled={Boolean(route.search) || undefined}>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input ref={searchInputRef} aria-label={isRecurring ? 'Search recurring tasks' : 'Search tasks'} type="search" maxLength={200}
            placeholder={isRecurring ? 'Search recurring tasks' : 'Search tasks'} value={route.search}
            className="h-8 pl-9 pr-7" onChange={(event) => onChange({ search: event.target.value }, true)} />
          {searchShortcutHint && (
            <Kbd aria-hidden="true" className="tasks-search-hint pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 text-[10px] sm:inline-flex">
              {searchShortcutHint}
            </Kbd>
          )}
        </div>
        {!isRecurring && hasScopeControl && <label className="shrink-0">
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
              {filterShortcutHint && <Kbd className="bg-primary-foreground/20 text-primary-foreground">{filterShortcutHint}</Kbd>}
            </TooltipContent>
          </Tooltip>
          <PopoverContent align="end" className="w-[min(19rem,calc(100vw-2rem))] p-0" scrollClassName="space-y-3 p-4" aria-label="Task filters">
            <label className="block space-y-1 text-sm"><span>Category</span>
              <select className={filterClass} value={route.categoryId} onChange={(event) => onChange({ categoryId: event.target.value })}>
                <option value="">All categories</option>
                {route.categoryId && !categories.some((category) => category.id === route.categoryId) && <option value={route.categoryId}>Linked category</option>}
                {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-sm"><span>Goal</span>
              <select className={filterClass} value={route.goalId} onChange={(event) => onChange({ goalId: event.target.value })}>
                <option value="">All goals</option>
                {route.goalId && !goals.some((goal) => goal.id === route.goalId) && <option value={route.goalId}>Linked goal</option>}
                {goals.map((goal) => <option key={goal.id} value={goal.id}>{goal.title}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-sm"><span>Priority</span>
              <select className={filterClass} value={route.priority ?? ''} onChange={(event) => onChange({ priority: Number(event.target.value) as TaskPriority || null })}>
                <option value="">All priorities</option><option value="1">High</option><option value="2">Medium</option><option value="3">Low</option>
              </select>
            </label>
            {!isRecurring && (route.scope === 'all' || (route.view !== 'history' && route.view !== 'overdue')) &&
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
      <AnimatePresence initial={false}>{activeFilters > 0 && <motion.div key="applied-filters" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: .18 }} className="overflow-hidden" >
      <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Applied task filters">
        {route.categoryId && <Button variant="secondary" size="sm" onClick={() => onChange({ categoryId: '' })} aria-label="Remove category filter">
          {categories.find((category) => category.id === route.categoryId)?.name ?? 'Linked category'}<X aria-hidden="true" />
        </Button>}
        {route.goalId && <Button variant="secondary" size="sm" onClick={() => onChange({ goalId: '' })} aria-label="Remove goal filter">
          {goals.find((goal) => goal.id === route.goalId)?.title ?? 'Linked goal'}<X aria-hidden="true" />
        </Button>}
        {route.priority && <Button variant="secondary" size="sm" onClick={() => onChange({ priority: null })} aria-label="Remove priority filter">
          {['High', 'Medium', 'Low'][route.priority - 1]} priority<X aria-hidden="true" />
        </Button>}
        {route.status && route.view !== 'history' && route.view !== 'recurring' &&
          <Button variant="secondary" size="sm" onClick={() => onChange({ status: null })} aria-label="Remove status filter">
            {route.status === 'finished' ? 'Completed' : route.status === 'dropped' ? 'Dropped' : 'Pending'}<X aria-hidden="true" />
          </Button>}
        <Button variant="ghost" size="sm" onClick={() => onChange({ categoryId: '', goalId: '', priority: null, status: null, sort: 'default' })}>Clear filters</Button>
      </div></motion.div>}</AnimatePresence>
      {date && <span className="sr-only" aria-live="polite">{formatTaskDate(date, true)}</span>}
    </div>
  );
}
