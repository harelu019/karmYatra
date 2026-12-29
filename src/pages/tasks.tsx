// Provides the task inbox and list views, with priority cues shared with Today.

import type { FocusedDeleteCommitDetail } from '@/components/FocusedDelete';
import { TaskTrash } from '@/components/tasks/TaskTrash';
import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ListChecks } from 'lucide-react';
import { CssPresence } from '@/components/ui/css-motion';
import { useLocation, useSearch } from 'wouter';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { PlanningFeedback } from '@/components/PlanningFeedback';
import { SmartCaptureInput } from '@/components/capture/SmartCaptureInput';
import { TaskDateOptions } from '@/components/tasks/TaskDateOptions';
import { RecurringTaskList } from '@/components/tasks/RecurringTaskList';
import { TaskWeeklyGrid, TaskWeekNavigation } from '@/components/tasks/TaskWeeklyGrid';
import { TaskBulkDrawer } from '@/components/tasks/TaskBulkDrawer';
import { PowerballActionIsland } from '@/components/tasks/PowerballActionIsland';
import { TaskSection, type PowerballSectionHandlers, type TaskRowAction } from '@/components/tasks/TaskListRows';
import { TaskDateNavigation, TaskListToolbar } from '@/components/tasks/TaskListToolbar';
import { TaskInspectorDrawer } from '@/components/today/TaskInspectorDrawer';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useCategories } from '@/hooks/useCategories';
import { useGoals } from '@/hooks/useGoals';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { usePowerballTaskActions } from '@/hooks/usePowerballTaskActions';
import { useSubtaskPick } from '@/hooks/useSubtaskPick';
import { CategoryManagerModal } from '@/components/modals/CategoryManagerModal';
import { useRecordedMinutesByTaskId, useTaskFocusProgress } from '@/hooks/useTaskFocusProgress';
import { focusTaskTarget } from '@/utils/focusQueue';
import { scheduleTaskFocusRestore } from '@/utils/workspaceKeyboardFocus';
import { useTasks } from '@/hooks/useTasks';
import { useTaskExitTransition } from '@/hooks/useTaskExitTransition';
import { computeAdjacentTaskFocusCandidates, willTaskExitCurrentTasksView } from '@/lib/taskExitTransition';
import { useSettings } from '@/context/SettingsContext';
import { isTypingTarget, shortcutBinding, shortcutMatches, shortcutPermitted, useShortcutHints, openKeyboardOverlay } from '@/hooks/useKeyboardShortcuts';
import { fireConfettiAtElement, playCompletionChime, prefersReducedMotion } from '@/lib/confetti';
import { observePendingWrite } from '@/lib/pendingWrite';
import { UI_DURATION } from '@/lib/uiMotion';
import { COMPLETION_SETTLE_MS } from '@/lib/smoothCompletion';
import { toast } from '@/lib/toast';
import type { NewSegmentTask, RecurrenceEditScope, SegmentTask } from '@/types/tasks';
import type { BulkTaskEdits } from '@/utils/taskCommandRules';
import { mergeUnnestedOrder, type PowerballActionIslandZone } from '@/utils/taskPowerballDrag';
import {
  FOCUS_TODAY_TASKS_EVENT,
  consumePendingFocusTodayTasks,
  focusKeyboardElement,
  hasPendingFocusTodayTasks,
  markKeyboardNavigation,
  peekPendingFocusTasksScope,
  scheduleBoundedTaskFocus,
} from '@/utils/workspaceKeyboardFocus';
import {
  collectTaskHierarchy,
  countActiveLinkedChildren,
  formatTaskDate, indexTaskSearch, invertTaskSelectionStep, isRepeatingTask, limitTaskListSections, makeTaskListSections, matchesTaskListFilters,
  overdueTaskReason, parseTaskListRoute, placeTaskStatusOverlays, selectTaskRange, shiftTaskDate, taskDateWindow, taskListHref,
  toggleSingleTaskSelection, TASK_LIST_PAGE_SIZE, TASK_LIST_WINDOW, TASK_SELECTION_LIMIT, visibleTaskSelection,
  type ParentTrashChildStrategy, type TaskListRoute, type TaskStatusOverlay,
} from '@/utils/taskLists';
import { getTaskSeriesId } from '@/utils/taskRecurrence';
import '@/components/tasks/task-lists.css';

type TaskModal = { kind: 'move' | 'trash'; ids: string[]; fromSelection?: boolean } | { kind: 'templates' };
type StatusAction = Extract<TaskRowAction, 'complete' | 'reopen'>;
type StatusOverlay = TaskStatusOverlay & { action: StatusAction };

const closedSections = new Set(['finished', 'dropped']);
const EMPTY_SEARCH_INDEX: ReadonlyMap<string, string> = new Map();
const titles = { all: 'All tasks', today: 'Today', day: 'Tasks for this day', upcoming: 'Upcoming', overdue: 'Overdue', recurring: 'Recurring', history: 'History', grid: 'Weekly grid' };
const emptyMessages = {
  all: 'No tasks yet. Add one for now and plan it later whenever you are ready.',
  today: 'Nothing planned for today.', day: 'Nothing planned for this date.', upcoming: 'Nothing planned in this date range.',
  overdue: 'No overdue tasks.', recurring: 'No recurring tasks yet.', history: 'No tasks in this history view.', grid: 'Nothing planned this week.',
};

function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  return message && message.length < 230 ? message : 'The change could not be saved. Please try again.';
}

export default function TasksPage() {
  const { activeDayId: todayId, activeDayRecord: todayRecord, dayRecords, isYesterdayOpen, openDay } = useDayCycle();
  const tasks = useTasks();
  const { categories } = useCategories();
  const { goals } = useGoals();
  const { toggleFocusTask } = useFocusTimer();
  const taskFocusProgress = useTaskFocusProgress();
  const recordedMinutesByTaskId = useRecordedMinutesByTaskId();
  const { settings } = useSettings();
  const showShortcutHints = useShortcutHints(settings);
  const [location, navigate] = useLocation();
  const onTasksTab = location === '/tasks';
  const search = useSearch();
  const [trashOpen, setTrashOpen] = useState(false);
  const route = useMemo(() => parseTaskListRoute(search), [search]);
  const deferredSearch = useDeferredValue(route.search);
  const { acquireFullHistory: acquireTaskHistory } = tasks;
  useEffect(() => {
    if (
      trashOpen
      || route.view === 'history'
      || route.view === 'all'
      || route.scope === 'all'
      || deferredSearch.trim().length > 0
      || (route.view === 'day' && Boolean(route.date))
    ) {
      const lease = acquireTaskHistory();
      void lease.promise;
      return () => lease.release();
    }
  }, [acquireTaskHistory, trashOpen, route.view, route.scope, route.date, deferredSearch]);
  const filtering = route.search !== deferredSearch;
  const tasksRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const modalOpenerRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const selectionAnchor = useRef<string>();
  const bulkEditBusy = useRef(false);
  const actionsRef = useRef(new Map<string, TaskRowAction>());
  const [rowActions, setRowActions] = useState<ReadonlyMap<string, TaskRowAction>>(new Map());
  const statusOverlaysRef = useRef(new Map<string, StatusOverlay>());
  const [statusOverlays, setStatusOverlays] = useState<ReadonlyMap<string, StatusOverlay>>(new Map());
  const statusTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const statusScope = useRef(0);
  const [slowWrites, setSlowWrites] = useState(0);
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkExpanded, setBulkExpanded] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(closedSections);
  const [focusTodayTick, setFocusTodayTick] = useState(0);
  const [pageOffset, setPageOffset] = useState(0);
  const [sectionOffsets, setSectionOffsets] = useState<ReadonlyMap<string, number>>(new Map());
  const [modal, setModal] = useState<TaskModal | null>(null);
  const renderedModal = useExitRetainedValue(modal);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState('');
  const [moveConfirmation, setMoveConfirmation] = useState('');
  const [notice, setNotice] = useState('');
  const [gridWeekDate, setGridWeekDate] = useState(() => new Date(`${todayId}T12:00:00`));
  const [gridInfiniteScroll, setGridInfiniteScroll] = useState(false);
  const [gridSelectedDay, setGridSelectedDay] = useState(() => todayId);
  const prevTodayIdRef = useRef(todayId);
  useEffect(() => {
    const previous = prevTodayIdRef.current;
    if (previous === todayId) return;
    prevTodayIdRef.current = todayId;
    setGridSelectedDay((currentDay) => (currentDay === previous ? todayId : currentDay));
    setGridWeekDate(new Date(`${todayId}T12:00:00`));
  }, [todayId]);
  const [powerballDrag, setPowerballDrag] = useState<{
    activeId?: string;
    hoveredAction: PowerballActionIslandZone | null;
  }>({ hoveredAction: null });

  const displayedDate = route.view === 'today' ? todayId : route.view === 'day' ? route.date : '';
  const tomorrow = shiftTaskDate(todayId, 1);
  const windowStart = route.start > tomorrow ? route.start : tomorrow;
  const upcoming = route.view === 'upcoming' && route.scope === 'view';
  const dateWindow = useMemo(() => upcoming ? taskDateWindow(windowStart) : [], [upcoming, windowStart]);
  const dayTasks = useMemo(() => {
    if (route.scope !== 'view') return [];
    if (route.view === 'today' || route.view === 'day' && route.date === todayId) {
      const projected = tasks.getTasksForDates([todayId]);
      const ids = new Set(projected.map((task) => task.id));
      return [...projected, ...tasks.todayTasks.filter((task) => !ids.has(task.id))];
    }
    if (route.view === 'day') return tasks.getTasksForDates([route.date]);
    if (upcoming) return tasks.getTasksForDates(dateWindow);
    return [];
  }, [dateWindow, route.date, route.scope, route.view, tasks.getTasksForDates, tasks.todayTasks, todayId, upcoming]);
  const savedIds = useMemo(() => new Set(tasks.storedTasks.filter((task) => !task.deletedAt).map((task) => task.id)), [tasks.storedTasks]);
  const hasSearchQuery = deferredSearch.trim().length > 0;
  const searchIndex = useMemo(() => (hasSearchQuery ? indexTaskSearch(tasks.allTasks) : EMPTY_SEARCH_INDEX), [hasSearchQuery, tasks.allTasks]);
  const categoryById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);
  const categoryNameById = useMemo(() => new Map(categories.map((category) => [category.id, category.name])), [categories]);
  const goalById = useMemo(() => new Map(goals.map((goal) => [goal.id, goal])), [goals]);
  const availableTags = useMemo(() => {
    const map = new Map<string, string>();
    for (const task of tasks.allTasks) {
      if (task.deletedAt) continue;
      for (const raw of task.tags ?? []) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        const key = trimmed.toLocaleLowerCase();
        if (!map.has(key)) map.set(key, trimmed);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [tasks.allTasks]);
  const overdueCount = tasks.overdueTasks.length;
  const { view, date, start, scope, categoryId, categoryIds, goalId, priority, priorities, tags, status, schedule, repeat, due, duration, estimateMin, estimateMax, sort, sortDir } = route;
  const filterRoute = useMemo(() => ({ view, date, start, scope, categoryId, categoryIds, goalId, priority, priorities, tags, status, schedule, repeat, due, duration, estimateMin, estimateMax, sort, sortDir, search: deferredSearch, taskId: '' }),
    [view, date, start, scope, categoryId, categoryIds, goalId, priority, priorities, tags, status, schedule, repeat, due, duration, estimateMin, estimateMax, sort, sortDir, deferredSearch]);
  const topPrioritiesByDate = useMemo(() => {
    const map = new Map<string, readonly string[]>();
    for (const record of dayRecords) {
      if (record.topPriorities?.length) map.set(record.dateId, record.topPriorities);
    }
    if (todayRecord?.topPriorities?.length) map.set(todayRecord.dateId, todayRecord.topPriorities);
    return map;
  }, [dayRecords, todayRecord]);
  const listKey = [route.view, displayedDate, upcoming ? windowStart : '', route.scope].join(':');
  const taskHierarchy = useMemo(() => collectTaskHierarchy(tasks.allTasks), [tasks.allTasks]);
  const sections = useMemo(() => makeTaskListSections({
    route: filterRoute,
    todayId,
    savedTasks: tasks.allTasks,
    savedIds,
    dayTasks,
    dateWindow,
    searchIndex,
    topPrioritiesByDate,
    recordedMinutesByTaskId,
    categoryNameById,
    childSearchTextByParentId: taskHierarchy.childSearchTextByParentId,
  }), [filterRoute, todayId, tasks.allTasks, savedIds, dayTasks, dateWindow, searchIndex, topPrioritiesByDate, recordedMinutesByTaskId, categoryNameById, taskHierarchy.childSearchTextByParentId]);
  const openCount = sections.reduce((total, section) => total + (collapsed.has(section.id) ? 0 : section.entries.length), 0);
  const offset = Math.min(pageOffset, Math.max(0, Math.floor((openCount - 1) / TASK_LIST_PAGE_SIZE) * TASK_LIST_PAGE_SIZE));
  const sectionsPageIndependently = (Boolean(displayedDate) || route.view === 'all') && route.scope === 'view';
  const sectionOffset = useCallback((id: string, total: number) =>
    Math.min(sectionOffsets.get(id) ?? 0, Math.max(0, Math.floor((total - 1) / TASK_LIST_PAGE_SIZE) * TASK_LIST_PAGE_SIZE)), [sectionOffsets]);
  const visible = useMemo(() => {
    if (!sectionsPageIndependently) return limitTaskListSections(sections, TASK_LIST_PAGE_SIZE, collapsed, offset);
    return sections.map((section) => {
      const first = sectionOffset(section.id, section.entries.length);
      return { ...section, total: section.entries.length, entries: collapsed.has(section.id) ? [] : section.entries.slice(first, first + TASK_LIST_PAGE_SIZE) };
    });
  }, [sections, collapsed, offset, sectionOffset, sectionsPageIndependently]);
  const visibleIds = useMemo(() => new Set(visible.flatMap((section) => section.entries.map(({ task }) => task.id))), [visible]);
  const orderedVisibleIds = useMemo(() => [...visibleIds], [visibleIds]);
  const reduceMotion = Boolean(settings.reduceMotion || settings.performanceMode || prefersReducedMotion());
  const exitTransition = useTaskExitTransition({ orderedVisibleIds, reduceMotion, rootRef: tasksRef });
  const visibleSelection = useMemo(() => visibleTaskSelection(selected, visibleIds), [selected, visibleIds]);
  const isRecurringView = route.view === 'recurring';
  const isGridView = route.view === 'grid';
  const selecting = !isRecurringView && !isGridView && (bulkMode || visibleSelection.size > 0);
  const pendingSection = visible.find((section) => section.id === 'pending');
  const pendingRows = pendingSection?.entries ?? [];
  const manualOrder = (route.view === 'today' || (route.view === 'day' && Boolean(route.date))) && route.scope === 'view' && route.sort === 'default' && route.sortDir === 'asc' && !filtering;
  const upcomingManualOrder = upcoming && route.sort === 'default' && route.sortDir === 'asc' && !filtering;
  const count = sections.reduce((total, section) => total + section.entries.length, 0);
  const inspectorTask = route.taskId ? tasks.getTaskById(route.taskId) ?? null : null;
  const presentation = useMemo(() => placeTaskStatusOverlays(visible, statusOverlays, collapsed), [collapsed, statusOverlays, visible]);

  const current = useRef({ route, tasks, todayId, visibleIds, orderedVisibleIds, displayedDate, dateWindow, visible, pendingRows, manualOrder, upcomingManualOrder, navigate, settings, sections });
  current.current = { route, tasks, todayId, visibleIds, orderedVisibleIds, displayedDate, dateWindow, visible, pendingRows, manualOrder, upcomingManualOrder, navigate, settings, sections };

  useEffect(() => {
    selectionAnchor.current = undefined;
    setBulkMode(false);
    setSelected(new Set());
    setCollapsed(closedSections);
    setPageOffset(0);
  }, [listKey]);
  useEffect(() => {
    setPageOffset(0);
    setSectionOffsets(new Map());
    statusOverlaysRef.current.clear();
    setStatusOverlays(new Map());
    const timers = statusTimers.current;
    return () => {
      statusScope.current += 1;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, [filterRoute, listKey]);
  useEffect(() => {
    setSelected((selection) => {
      const next = visibleTaskSelection(selection, visibleIds);
      return next.size === selection.size ? selection : next;
    });
  }, [visibleIds]);
  useEffect(() => {
    if (selecting || isGridView || isRecurringView || route.taskId) {
      setSubtaskPick(null);
    }
  }, [isGridView, isRecurringView, route.taskId, selecting]);

  useEffect(() => {
    const onFocusToday = () => setFocusTodayTick((t) => t + 1);
    window.addEventListener(FOCUS_TODAY_TASKS_EVENT, onFocusToday);
    return () => window.removeEventListener(FOCUS_TODAY_TASKS_EVENT, onFocusToday);
  }, []);

  useEffect(() => {
    if (!onTasksTab || tasks.loading || tasksRef.current?.closest('[inert], [data-route-inactive]')) return;
    if (!hasPendingFocusTodayTasks()) return;
    const scope = peekPendingFocusTasksScope();
    // Only redirect to Today when W was triggered from another workspace route; preserve whichever view/day is open in Tasks.
    if (scope === 'today-tasks' && route.view !== 'today') {
      navigate('/tasks?view=today');
      return;
    }
    const targetSection =
      sections.find((section) => section.entries.length > 0 && section.id !== 'finished' && section.id !== 'dropped')
      ?? sections.find((section) => section.entries.length > 0);
    if (targetSection && collapsed.has(targetSection.id)) {
      setCollapsed((prev) => {
        const next = new Set(prev);
        next.delete(targetSection.id);
        return next;
      });
      return;
    }
    if (!consumePendingFocusTodayTasks()) return;
    return scheduleBoundedTaskFocus(() => tasksRef.current, {
      maxFrames: 14,
    });
  }, [collapsed, focusTodayTick, navigate, onTasksTab, route.view, sections, tasks.loading]);

  const updateRoute = useCallback((patch: Partial<TaskListRoute>, replace = false) => {
    const { route: previous, navigate: go } = current.current;
    const href = taskListHref({ ...previous, ...patch });
    if (href !== taskListHref(previous)) go(href, { replace });
  }, []);

  const openDate = useCallback((dateId: string) => {
    updateRoute({ view: 'day', date: dateId, start: '', scope: 'view', status: null, taskId: '' });
  }, [updateRoute]);

  const lastInspectedId = useRef('');
  const lastInspectedAdjacentIds = useRef<string[]>([]);
  const cancelRestoreFocusRef = useRef<(() => void) | null>(null);
  useEffect(() => () => { cancelRestoreFocusRef.current?.(); }, []);
  const inspectRow = useCallback((id: string, source: HTMLButtonElement) => {
    cancelRestoreFocusRef.current?.();
    cancelRestoreFocusRef.current = null;
    openerRef.current = source;
    lastInspectedId.current = id;
    lastInspectedAdjacentIds.current = computeAdjacentTaskFocusCandidates(
      current.current.orderedVisibleIds,
      new Set([id]),
      current.current.tasks.getTaskById(id)?.parentTaskId,
    );
    updateRoute({ taskId: id });
  }, [updateRoute]);

  const restoreFocus = useCallback(() => {
    const fallbackId = lastInspectedId.current;
    cancelRestoreFocusRef.current?.();
    cancelRestoreFocusRef.current = scheduleTaskFocusRestore({
      getOpener: () => openerRef.current,
      getRoot: () => tasksRef.current,
      taskId: fallbackId,
      getAdjacentIds: () => (
        exitTransition.lastAdjacentRef.current.length
          ? exitTransition.lastAdjacentRef.current
          : lastInspectedAdjacentIds.current
      ),
      fallback: () => tasksRef.current?.querySelector<HTMLElement>('[data-keyboard-primary]') ?? null,
      preventScroll: true,
      onSettled: () => {
        openerRef.current = null;
        cancelRestoreFocusRef.current = null;
      },
    });
  }, [exitTransition.lastAdjacentRef]);

  const closeInspector = useCallback(() => updateRoute({ taskId: '' }, true), [updateRoute]);
  const toggleSection = useCallback((id: string) => {
    setPageOffset(0);
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  const toggleSelected = useCallback((id: string, extend = false) => {
    if (bulkEditBusy.current || !current.current.visibleIds.has(id) || actionsRef.current.has(id) || statusOverlaysRef.current.has(id)) return;
    const anchor = selectionAnchor.current;
    const visibleOrder = [...current.current.visibleIds].filter((key) => !actionsRef.current.has(key) && !statusOverlaysRef.current.has(key));
    const range = extend && anchor && visibleOrder.includes(anchor);
    selectionAnchor.current = id;
    setSelected((previous) => {
      const next = visibleTaskSelection(previous, current.current.visibleIds);
      if (range && anchor && next.has(anchor)) return selectTaskRange(visibleOrder, anchor, id, next) ?? next;
      if (extend) { if (next.size < TASK_SELECTION_LIMIT) next.add(id); }
      else if (!next.delete(id) && next.size < TASK_SELECTION_LIMIT) next.add(id);
      return next;
    });
  }, []);

  useEffect(() => {
    const node = tasksRef.current;
    if (!node) return;
    const toggleSelection = (event: Event) => {
      if (!onTasksTab || node.closest('[inert], [data-route-inactive]')) return;
      const taskId = (event as CustomEvent<string>).detail;
      const { visibleIds: currentVisibleIds, route: activeRoute } = current.current;
      if (!taskId || activeRoute.view === 'recurring' || activeRoute.view === 'grid') return;
      if (bulkEditBusy.current || !currentVisibleIds.has(taskId) || actionsRef.current.has(taskId) || statusOverlaysRef.current.has(taskId)) return;
      selectionAnchor.current = undefined;
      setSelected((previous) => toggleSingleTaskSelection(visibleTaskSelection(previous, currentVisibleIds), taskId));
    };
    const extendSelection = (event: Event) => {
      if (!onTasksTab || node.closest('[inert], [data-route-inactive]')) return;
      const { visibleIds: currentVisibleIds, route: activeRoute } = current.current;
      if (activeRoute.view === 'recurring' || activeRoute.view === 'grid' || bulkEditBusy.current) return;
      const target = event.target as HTMLElement | null;
      const fromId = (event as CustomEvent<string>).detail;
      const toId = target?.dataset.taskId || target?.dataset.focusedDeleteTask || target?.dataset.keyboardItem;
      if (!fromId || !toId) return;
      const visibleOrder = [...currentVisibleIds].filter((key) => !actionsRef.current.has(key) && !statusOverlaysRef.current.has(key));
      setSelected((previous) => {
        const result = invertTaskSelectionStep(
          visibleOrder,
          selectionAnchor.current,
          fromId,
          toId,
          visibleTaskSelection(previous, currentVisibleIds),
        );
        if (!result) return previous;
        selectionAnchor.current = result.anchor;
        return result.selected;
      });
    };
    const sweepEnd = () => {
      selectionAnchor.current = undefined;
    };
    node.addEventListener('karmyatra:toggle-selection', toggleSelection);
    node.addEventListener('karmyatra:extend-selection', extendSelection);
    window.addEventListener('karmyatra:selection-sweep-end', sweepEnd);
    return () => {
      node.removeEventListener('karmyatra:toggle-selection', toggleSelection);
      node.removeEventListener('karmyatra:extend-selection', extendSelection);
      window.removeEventListener('karmyatra:selection-sweep-end', sweepEnd);
    };
  }, [onTasksTab]);

  const closeSelection = useCallback((restore = true) => {
    if (bulkEditBusy.current) return;
    selectionAnchor.current = undefined;
    setBulkMode(false);
    setSelected(new Set());
    if (restore) {
      const firstRow = tasksRef.current?.querySelector<HTMLElement>('[data-keyboard-item][data-task-open]:not([data-task-exiting])');
      if (firstRow) focusKeyboardElement(firstRow, { preventScroll: true });
      else tasksRef.current?.querySelector<HTMLElement>('[data-keyboard-primary]')?.focus({ preventScroll: true });
    }
  }, []);

  const toggleBulkMode = useCallback(() => {
    if (bulkEditBusy.current || current.current.route.view === 'recurring') return;
    if (bulkMode || visibleSelection.size > 0) {
      closeSelection(false);
    } else {
      setBulkMode(true);
    }
  }, [bulkMode, closeSelection, visibleSelection.size]);

  useEffect(() => {
    if (!onTasksTab || !selecting || modal || route.taskId) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (!onTasksTab || tasksRef.current?.closest('[inert], [data-route-inactive]')) return;
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      event.preventDefault();
      closeSelection(Boolean(document.activeElement?.closest('.tasks-bulk-drawer')));
    }
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [closeSelection, modal, onTasksTab, route.taskId, selecting]);

  // Keep day stepping consistent with Schedule and Daily blocks. Grid and recurring views
  // use their own arrow navigation, and text fields or open dialogs take precedence.
  useEffect(() => {
    if (!onTasksTab || !settings.enableShortcuts) return;
    const previousKey = shortcutBinding(settings.keyboardBindings, 'day:previous');
    const nextKey = shortcutBinding(settings.keyboardBindings, 'day:next');
    function onDayKey(event: KeyboardEvent) {
      if (!onTasksTab || tasksRef.current?.closest('[inert], [data-route-inactive]')) return;
      if (event.defaultPrevented || event.isComposing || event.getModifierState('AltGraph')) return;
      if (isTypingTarget(event.target) || modal || route.taskId || openKeyboardOverlay()) return;
      if (document.querySelector('[role="alertdialog"], [role="menu"], [data-shortcuts-help]')) return;
      const currentRoute = current.current.route;
      if (currentRoute.view === 'grid' || currentRoute.view === 'recurring') return;
      const step = shortcutPermitted(previousKey, settings.enableCharacterShortcuts) && shortcutMatches(event, previousKey)
        ? -1
        : shortcutPermitted(nextKey, settings.enableCharacterShortcuts) && shortcutMatches(event, nextKey)
          ? 1
          : 0;
      if (!step) return;
      event.preventDefault();
      const base = currentRoute.view === 'day' ? currentRoute.date : todayId;
      openDate(shiftTaskDate(base, step));
    }
    window.addEventListener('keydown', onDayKey);
    return () => window.removeEventListener('keydown', onDayKey);
  }, [onTasksTab, settings.enableShortcuts, settings.enableCharacterShortcuts, settings.keyboardBindings, modal, route.taskId, todayId, openDate]);

  useEffect(() => {
    if (!onTasksTab || !settings.enableShortcuts) return;
    const searchKey = shortcutBinding(settings.keyboardBindings, 'tasks:search');
    const filterKey = shortcutBinding(settings.keyboardBindings, 'tasks:filter');
    const bulkEditKey = shortcutBinding(settings.keyboardBindings, 'tasks:bulkEdit');
    function onKeyDown(event: KeyboardEvent) {
      if (!onTasksTab || tasksRef.current?.closest('[inert], [data-route-inactive]')) return;
      if (event.defaultPrevented || event.isComposing || event.getModifierState('AltGraph')) return;
      if (event.key === 'Escape' && document.activeElement === searchInputRef.current) {
        searchInputRef.current?.blur();
        return;
      }
      if (isTypingTarget(event.target)) return;
      if (modal || route.taskId || document.querySelector('[role="alertdialog"], [role="menu"], [data-shortcuts-help]')) return;
      const openDialog = openKeyboardOverlay();
      if (openDialog && !filtersOpen) return;
      if (!openDialog && shortcutPermitted(searchKey, settings.enableCharacterShortcuts) && shortcutMatches(event, searchKey)) {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (shortcutPermitted(filterKey, settings.enableCharacterShortcuts) && shortcutMatches(event, filterKey)) {
        event.preventDefault();
        setFiltersOpen((previous) => !previous);
      } else if (
        !openDialog
        && current.current.route.view !== 'recurring'
        && current.current.route.view !== 'grid'
        && shortcutPermitted(bulkEditKey, settings.enableCharacterShortcuts)
        && shortcutMatches(event, bulkEditKey)
      ) {
        event.preventDefault();
        if (bulkMode || visibleSelection.size > 0) {
          closeSelection(false);
        } else if (current.current.visibleIds.size > 0) {
          setBulkMode(true);
        } else {
          setNotice('No tasks in this view to bulk edit.');
        }
      }
    }
    function onClearFilters() {
      if (!onTasksTab || tasksRef.current?.closest('[inert], [data-route-inactive]')) return;
      setFiltersOpen(false);
      updateRoute({
        search: '', categoryId: '', categoryIds: [], goalId: '',
        priority: null, priorities: [], tags: [], status: null,
        schedule: null, repeat: null, due: null, duration: null,
        estimateMin: null, estimateMax: null, sort: 'default', sortDir: 'asc', scope: 'view',
      });
      setNotice('Filters cleared.');
    }
    function onNewItem() {
      if (!onTasksTab || tasksRef.current?.closest('[inert], [data-route-inactive]')) return;
      window.dispatchEvent(new Event('lumina_open_quick_add'));
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('karmyatra:clear-filters', onClearFilters);
    window.addEventListener('karmyatra:new-item', onNewItem);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('karmyatra:clear-filters', onClearFilters);
      window.removeEventListener('karmyatra:new-item', onNewItem);
    };
  }, [bulkMode, closeSelection, filtersOpen, modal, onTasksTab, route.taskId, settings.enableShortcuts, settings.enableCharacterShortcuts, settings.keyboardBindings, updateRoute, visibleSelection.size]);

  const run = useCallback(async (
    ids: string[], action: TaskRowAction, write: () => Promise<unknown>, failure: (message: string) => void = toast.error,
  ): Promise<boolean> => {
    if (ids.some((id) => actionsRef.current.has(id) || statusOverlaysRef.current.has(id))) return false;
    for (const id of ids) actionsRef.current.set(id, action);
    setRowActions(new Map(actionsRef.current));
    let slow = false;
    try {
      await observePendingWrite(Promise.resolve().then(write), () => {
        slow = true;
        setSlowWrites((count) => count + 1);
      }, 1400);
      return true;
    } catch (error) {
      failure(errorMessage(error));
      return false;
    } finally {
      if (slow) setSlowWrites((count) => Math.max(0, count - 1));
      for (const id of ids) actionsRef.current.delete(id);
      setRowActions(new Map(actionsRef.current));
    }
  }, []);

  const openModal = useCallback((next: TaskModal | null, trigger?: HTMLElement | null) => {
    if (next) modalOpenerRef.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setModal(next);
    setModalError('');
    setMoveConfirmation('');
    setModalBusy(false);
  }, []);

  const persistOrder = useCallback(async (ids: string[], baseline: string[]) => {
    const { visible: sectionsList, pendingRows: rows, tasks: api } = current.current;
    const idSet = new Set(ids);
    const matchingSection = sectionsList.find((section) =>
      section.entries.some(({ task }) => idSet.has(task.id)),
    );
    const sourceRows = matchingSection?.entries ?? rows;
    const byId = new Map(sourceRows.map(({ task }) => [task.id, task]));
    const ordered = ids.map((id) => byId.get(id)).filter((task): task is SegmentTask => Boolean(task));
    if (!ordered.length) return false;
    let changed = false;
    const saved = await run(ordered.map((task) => task.id), 'earlier', async () => { changed = await api.reorderTasks(ordered, baseline); });
    return saved && changed;
  }, [run]);

  const {
    executeIslandAction,
    reorderSubtasks,
    newCategoryTarget,
    closeNewCategoryModal,
    handleSelectNewCategory,
  } = usePowerballTaskActions({
    fallbackDateId: displayedDate || todayId,
    onNotice: setNotice,
    onMoveToTomorrow: async (taskId, tomorrowId, commitMove) => {
      const { route: activeRoute, displayedDate: viewDate, todayId: activeTodayId, dateWindow: activeWindow, tasks: api } = current.current;
      const shouldExit = willTaskExitCurrentTasksView({
        targetDateId: tomorrowId,
        view: activeRoute.view,
        scope: activeRoute.scope,
        displayedDate: viewDate,
        todayId: activeTodayId,
        dateWindow: activeWindow,
      });
      if (!shouldExit) {
        await commitMove();
        return;
      }
      const parentId = api.getTaskById(taskId)?.parentTaskId;
      await exitTransition.animateAndCommit([taskId], 'moving', commitMove, {
        parentTaskId: parentId,
        onBeforeAnimate: () => {
          if (activeRoute.taskId === taskId) closeInspector();
        },
      });
    },
  });

  useEffect(() => {
    const node = tasksRef.current;
    if (!node) return;
    const onFocusedDeleteCommit = (event: Event) => {
      if (!onTasksTab || node.closest('[inert], [data-route-inactive]')) return;
      const detail = (event as CustomEvent<FocusedDeleteCommitDetail>).detail;
      if (!detail?.taskId) return;
      event.preventDefault();
      const { taskId, childStrategy } = detail;
      const { route: activeRoute, tasks: api } = current.current;
      const targetTask = api.getTaskById(taskId);
      const inspectorBelongsToDeleted = Boolean(
        activeRoute.taskId && (
          activeRoute.taskId === taskId
          || (childStrategy === 'cascade' && api.getTaskById(activeRoute.taskId)?.parentTaskId === taskId)
        ),
      );
      void exitTransition.animateAndCommit(
        [taskId],
        'deleting',
        () => api.deleteTask(taskId, childStrategy ? { childStrategy } : undefined),
        {
          parentTaskId: targetTask?.parentTaskId,
          onBeforeAnimate: () => {
            if (inspectorBelongsToDeleted) closeInspector();
          },
        },
      ).then((ok) => {
        if (ok) setNotice('Moved to Trash.');
      }).catch((error) => {
        toast.error(errorMessage(error));
      });
    };
    node.addEventListener('karmyatra:focused-delete-commit', onFocusedDeleteCommit);
    return () => node.removeEventListener('karmyatra:focused-delete-commit', onFocusedDeleteCommit);
  }, [closeInspector, exitTransition, onTasksTab]);

  const handleNestAsSubtask = useCallback(async (childId: string, parentId: string) => {
    await run([childId], 'earlier', async () => {
      const ok = await current.current.tasks.nestTaskAsSubtask(childId, parentId);
      if (ok) setNotice('Added as subtask.');
    });
  }, [run]);

  const {
    subtaskPick,
    setSubtaskPick,
    cancelSubtaskPick,
    handleArrowLeftTask,
  } = useSubtaskPick({
    containerRef: tasksRef,
    active: onTasksTab && !modal && !route.taskId,
    disabled: selecting || filtering || isGridView || isRecurringView || Boolean(route.taskId),
    allTasks: tasks.allTasks,
    onNest: handleNestAsSubtask,
    onNotice: setNotice,
  });

  useEffect(() => {
    setSubtaskPick(null);
  }, [filterRoute, listKey, setSubtaskPick]);

  const handleUnnestToGap = useCallback(async (taskId: string, orderedVisibleIds: string[]) => {
    const { sections: allSections, tasks: api, route: activeRoute, upcomingManualOrder: canUpcomingOrder, manualOrder: canDayOrder } = current.current;
    const matchingSection = allSections.find((section) =>
      section.entries.some(({ task }) => orderedVisibleIds.includes(task.id)),
    );
    const sectionTasks = (matchingSection?.entries ?? []).map(({ task }) => task);
    const child = api.getTaskById(taskId);
    const isManualSection = Boolean(
      matchingSection
      && ((canDayOrder && matchingSection.id === 'pending')
        || canUpcomingOrder
        || (activeRoute.view === 'all' && activeRoute.scope === 'view' && activeRoute.sort === 'default' && activeRoute.sortDir === 'asc' && matchingSection.id === 'unscheduled')),
    );
    const merged = isManualSection
      ? mergeUnnestedOrder(sectionTasks.map((item) => item.id), orderedVisibleIds, taskId)
      : undefined;
    const targetDateId = isManualSection
      ? (sectionTasks[0]?.dateId ?? (child?.isInbox ? 'inbox' : child?.dateId))
      : undefined;
    await run([taskId], 'earlier', async () => {
      const ok = await api.unnestAndReorderTask(taskId, merged, targetDateId);
      if (ok) setNotice('Moved subtask to main list.');
    });
  }, [run]);

  const handleUnnestChildTask = useCallback((child: SegmentTask) => {
    if (selecting || filtering || isRecurringView || isGridView) return;
    setSubtaskPick(null);
    const { sections: allSections, tasks: api, route: activeRoute, upcomingManualOrder: canUpcomingOrder, manualOrder: canDayOrder } = current.current;
    const matchingSection = allSections.find((section) =>
      section.entries.some(({ task }) => task.id === child.parentTaskId),
    );
    const sectionTasks = (matchingSection?.entries ?? []).map(({ task }) => task);
    const isManualSection = Boolean(
      matchingSection
      && ((canDayOrder && matchingSection.id === 'pending')
        || canUpcomingOrder
        || (activeRoute.view === 'all' && activeRoute.scope === 'view' && activeRoute.sort === 'default' && activeRoute.sortDir === 'asc' && matchingSection.id === 'unscheduled')),
    );
    let merged: string[] | undefined;
    if (isManualSection && child.parentTaskId) {
      const rootIds = sectionTasks.map((item) => item.id).filter((id) => id !== child.id);
      const parentIndex = rootIds.indexOf(child.parentTaskId);
      if (parentIndex >= 0) {
        rootIds.splice(parentIndex + 1, 0, child.id);
        merged = rootIds;
      }
    }
    const targetDateId = isManualSection
      ? (sectionTasks[0]?.dateId ?? (child.isInbox ? 'inbox' : child.dateId))
      : undefined;
    void run([child.id], 'earlier', async () => {
      const ok = await api.unnestAndReorderTask(child.id, merged, targetDateId);
      if (ok) {
        setNotice('Moved subtask to main list.');
        markKeyboardNavigation();
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const promoted = tasksRef.current?.querySelector<HTMLElement>(`[data-task-open][data-keyboard-item="${CSS.escape(child.id)}"]`);
            if (promoted) focusKeyboardElement(promoted);
          });
        });
      }
    });
  }, [filtering, isGridView, isRecurringView, run, selecting]);

  const handlePowerballDragStateChange = useCallback((state: { activeId?: string; hoveredAction: PowerballActionIslandZone | null }) => {
    setPowerballDrag((prev) =>
      prev.activeId === state.activeId && prev.hoveredAction === state.hoveredAction
        ? prev
        : state,
    );
  }, []);

  const handleReorderChecklistItems = useCallback(async (parentId: string, orderedItemIds: string[]) => {
    try {
      return await tasks.reorderChecklistItems(parentId, orderedItemIds);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not reorder checklist items.');
      return false;
    }
  }, [tasks]);

  const handleInspectChecklistItem = useCallback(async (parentId: string, item: { id: string }, source: HTMLButtonElement) => {
    try {
      const promoted = await tasks.promoteChecklistItem(parentId, item.id);
      if (promoted) inspectRow(promoted.id, source);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not open subtask details.');
    }
  }, [inspectRow, tasks]);

  const powerballHandlers = useMemo<PowerballSectionHandlers>(() => ({
    enabled: !selecting && !filtering && !isRecurringView && !isGridView,
    onNestAsSubtask: handleNestAsSubtask,
    onUnnestToGap: handleUnnestToGap,
    onReorderSubtasks: reorderSubtasks,
    onReorderChecklistItems: handleReorderChecklistItems,
    onIslandAction: executeIslandAction,
    onDragStateChange: handlePowerballDragStateChange,
  }), [
    executeIslandAction,
    filtering,
    handleNestAsSubtask,
    handlePowerballDragStateChange,
    handleReorderChecklistItems,
    handleUnnestToGap,
    isGridView,
    isRecurringView,
    reorderSubtasks,
    selecting,
  ]);

  const restoreTaskActionFocus = useCallback((id: string) => {
    if (document.activeElement !== document.body) return;
    const title = tasksRef.current?.querySelector<HTMLButtonElement>(`[data-task-title="${CSS.escape(id)}"]:not([data-task-exiting] *)`);
    if (title && !title.closest('[data-task-exiting]')) {
      title.focus({ preventScroll: true });
      return;
    }
    const candidates = computeAdjacentTaskFocusCandidates(
      current.current.orderedVisibleIds,
      new Set([id]),
      current.current.tasks.getTaskById(id)?.parentTaskId,
    );
    exitTransition.restoreFocusToCandidates(candidates);
  }, [exitTransition]);

  const animateStatusChange = useCallback((id: string, action: StatusAction) => {
    const { visible: rows, settings: preferences } = current.current;
    if (preferences.reduceMotion || prefersReducedMotion()) return;
    const section = rows.find(({ entries }) => entries.some(({ task }) => task.id === id));
    const index = section?.entries.findIndex(({ task }) => task.id === id) ?? -1;
    if (!section || index < 0) return;
    const overlay: StatusOverlay = {
      entry: section.entries[index], section: { id: section.id, title: section.title, collapsible: section.collapsible },
      index, action,
    };
    const started = performance.now();
    const scopeAtStart = statusScope.current;
    statusOverlaysRef.current.set(id, overlay);
    setStatusOverlays(new Map(statusOverlaysRef.current));
    return (saved: boolean) => {
      if (scopeAtStart !== statusScope.current) return;
      function removeOverlay() {
        if (statusOverlaysRef.current.get(id) !== overlay) return;
        statusOverlaysRef.current.delete(id);
        setStatusOverlays(new Map(statusOverlaysRef.current));
      }
      function after(delay: number, action: () => void) {
        const timer = setTimeout(() => { statusTimers.current.delete(timer); action(); }, delay);
        statusTimers.current.add(timer);
      }
      if (!saved) {
        removeOverlay();
        after(0, () => restoreTaskActionFocus(id));
        return;
      }
      // The visual feedback gets a frame of its own, independent of storage latency.
      const settle = action === 'complete' ? COMPLETION_SETTLE_MS : UI_DURATION.standard * 1000;
      after(Math.max(0, settle - (performance.now() - started)), () => {
        removeOverlay();
        after(UI_DURATION.standard * 1000, () => restoreTaskActionFocus(id));
      });
    };
  }, [restoreTaskActionFocus]);

  const handleRowAction = useCallback((id: string, action: TaskRowAction, source?: Element) => {
    const { tasks: api, todayId: currentTodayId, pendingRows: rows, manualOrder: reorder, navigate: go } = current.current;
    if (actionsRef.current.has(id) || statusOverlaysRef.current.has(id)) return;
    if (action === 'reschedule-today') {
      const { route: activeRoute, displayedDate: viewDate, dateWindow: activeWindow } = current.current;
      const shouldExit = willTaskExitCurrentTasksView({
        targetDateId: currentTodayId,
        view: activeRoute.view,
        scope: activeRoute.scope,
        displayedDate: viewDate,
        todayId: currentTodayId,
        dateWindow: activeWindow,
      });
      if (shouldExit) {
        void exitTransition.animateAndCommit(
          [id],
          'moving',
          () => api.moveTaskDate(id, currentTodayId),
          {
            parentTaskId: api.getTaskById(id)?.parentTaskId,
            onBeforeAnimate: () => {
              if (activeRoute.taskId === id) closeInspector();
            },
          },
        ).then((ok) => {
          if (ok) setNotice('Task planned for Today.');
        }).catch((error) => toast.error(errorMessage(error)));
        return;
      }
      void run([id], action, async () => {
        await api.moveTaskDate(id, currentTodayId);
        setNotice('Task planned for Today.');
      });
      return;
    }
    if (action === 'reschedule' || action === 'delete') {
      openModal({ kind: action === 'reschedule' ? 'move' : 'trash', ids: [id] }, source instanceof HTMLElement ? source : undefined);
      return;
    }
    if (action === 'earlier' || action === 'later') {
      if (!reorder) return;
      const baseline = rows.map(({ task }) => task.id);
      const index = baseline.indexOf(id);
      const target = index + (action === 'earlier' ? -1 : 1);
      if (index < 0 || target < 0 || target >= baseline.length) return;
      const next = [...baseline];
      [next[index], next[target]] = [next[target], next[index]];
      persistOrder(next, baseline);
      return;
    }
    if (action === 'focus') {
      const existing = api.getTaskById(id);
      if (existing && !existing.id.startsWith('recurring:')) {
        toggleFocusTask(focusTaskTarget(existing));
        return;
      }
      void run([id], action, async () => {
        const task = await api.prepareTaskForFocus(id);
        toggleFocusTask(focusTaskTarget(task));
      });
      return;
    }
    const statusAction = action === 'complete' || action === 'reopen';
    const scopeAtStart = statusScope.current;
    let finishMotion: ReturnType<typeof animateStatusChange>;
    void run([id], action, async () => {
      if (statusAction && scopeAtStart === statusScope.current) {
        finishMotion = animateStatusChange(id, action);
        if (source && action === 'complete') {
          fireConfettiAtElement(source);
          playCompletionChime();
        }
      }
      if (action === 'template') {
        await api.saveTaskAsTemplate(id);
        setNotice('Saved as a task template.');
      } else if (action === 'duplicate') {
        await api.duplicateTask(id);
        setNotice('Task duplicated as a new, independent task.');
      } else if (action === 'skip') {
        await api.skipRecurrenceOccurrence(id);
        setNotice('Occurrence skipped.');
      } else {
        await api.setTaskStatus(id, action === 'complete' ? 'finished' : action === 'drop' ? 'dropped' : 'pending');
        if (action === 'complete' && !source) playCompletionChime();
        setNotice(action === 'complete' ? 'Task completed.' : action === 'drop' ? 'Task dropped.' : 'Task reopened.');
        if (action === 'drop') restoreTaskActionFocus(id);
      }
    }).then((saved) => {
      if (finishMotion) finishMotion(saved);
      else if (statusAction && scopeAtStart === statusScope.current) {
        requestAnimationFrame(() => {
          if (scopeAtStart === statusScope.current) restoreTaskActionFocus(id);
        });
      }
    });
  }, [animateStatusChange, openModal, persistOrder, restoreTaskActionFocus, run, toggleFocusTask]);

  const moveReplacesOccurrence = useCallback((ids: string[], dateId: string) => {
    const moving = ids.map(tasks.getTaskById).filter((task): task is SegmentTask => Boolean(task));
    const series = new Set(moving.filter((task) => task.status === 'pending' && task.dateId !== dateId && isRepeatingTask(task)).map(getTaskSeriesId));
    return series.size > 0 && tasks.getTasksForDates([dateId]).some((task) => !ids.includes(task.id) && task.status === 'pending' && series.has(getTaskSeriesId(task)));
  }, [tasks]);

  const moveSelection = useCallback(async (dateId: string, confirmed = false) => {
    if (!modal || modal.kind !== 'move') return;
    if (modal.fromSelection && modal.ids.some((id) => !current.current.visibleIds.has(id))) {
      setModalError('Your displayed selection changed. Close this dialog and select the tasks again.');
      return;
    }
    const ids = modal.ids.filter((id) => Boolean(tasks.getTaskById(id)));
    if (!ids.length || ids.length !== modal.ids.length) {
      setModalError('A selected task changed or was removed. Reopen reschedule to continue.');
      return;
    }
    if (!confirmed && dateId !== 'inbox' && moveReplacesOccurrence(ids, dateId)) {
      setMoveConfirmation(dateId);
      return;
    }
    const { route: activeRoute, displayedDate: viewDate, todayId: activeTodayId, dateWindow: activeWindow } = current.current;
    const willExit = willTaskExitCurrentTasksView({
      targetDateId: dateId,
      view: activeRoute.view,
      scope: activeRoute.scope,
      displayedDate: viewDate,
      todayId: activeTodayId,
      dateWindow: activeWindow,
    });
    if (willExit) {
      setModalError('');
      openModal(null);
      setBulkMode(false);
      setSelected(new Set());
      if (activeRoute.taskId && ids.includes(activeRoute.taskId)) closeInspector();
      const firstParentId = ids.length === 1 ? tasks.getTaskById(ids[0])?.parentTaskId : undefined;
      try {
        const done = await exitTransition.animateAndCommit(
          ids,
          'moving',
          async () => {
            await (ids.length === 1 ? tasks.moveTaskDate(ids[0], dateId) : tasks.bulkMoveDate(ids, dateId));
          },
          { parentTaskId: firstParentId },
        );
        if (done) setNotice('Moved to ' + formatTaskDate(dateId) + '.');
      } catch (error) {
        toast.error(errorMessage(error));
      }
      return;
    }
    setModalError('');
    setModalBusy(true);
    const done = await run(ids, 'reschedule', () => ids.length === 1 ? tasks.moveTaskDate(ids[0], dateId) : tasks.bulkMoveDate(ids, dateId), setModalError);
    setModalBusy(false);
    if (done) {
      openModal(null);
      setBulkMode(false);
      setSelected(new Set());
      setNotice('Moved to ' + formatTaskDate(dateId) + '.');
    }
  }, [closeInspector, exitTransition, modal, moveReplacesOccurrence, openModal, run, tasks]);

  async function applyBulk(action: 'complete' | 'drop' | 'reopen' | 'delete', childStrategy?: ParentTrashChildStrategy) {
    const ids = action === 'delete' && modal?.kind === 'trash' ? modal.ids : [...visibleSelection];
    if (!ids.length || filtering) return;
    if (modal?.kind === 'trash' && modal.fromSelection && ids.some((id) => !visibleIds.has(id))) {
      setModalError('Your displayed selection changed. Close this dialog and select the tasks again.');
      return;
    }
    if (action === 'delete') {
      const idSet = new Set(ids);
      const inspectorBelongsToDeleted = Boolean(
        route.taskId && (
          idSet.has(route.taskId)
          || (childStrategy === 'cascade' && (() => {
            const inspected = tasks.getTaskById(route.taskId);
            return Boolean(inspected?.parentTaskId && idSet.has(inspected.parentTaskId));
          })())
        ),
      );
      const firstParentId = ids.length === 1 ? tasks.getTaskById(ids[0])?.parentTaskId : undefined;
      setModalError('');
      openModal(null);
      setBulkMode(false);
      setSelected(new Set());
      if (inspectorBelongsToDeleted) closeInspector();
      try {
        const done = await exitTransition.animateAndCommit(
          ids,
          'deleting',
          () => tasks.bulkDelete(ids, childStrategy ? { childStrategy } : undefined),
          { parentTaskId: firstParentId },
        );
        if (done) setNotice('Moved to Trash.');
      } catch (error) {
        toast.error(errorMessage(error));
      }
      return;
    }
    const done = await run(ids, action, () =>
      tasks.bulkSetStatus(ids, action === 'complete' ? 'finished' : action === 'drop' ? 'dropped' : 'pending'),
    toast.error);
    if (!done) return;
    setBulkMode(false);
    setSelected(new Set());
    setNotice(action === 'reopen' ? 'Selected tasks are pending.' : 'Tasks updated.');
  }

  async function capture(task: NewSegmentTask) {
    let slow = false;
    try {
      const saved = await observePendingWrite(tasks.addTask(task), () => {
        slow = true;
        setSlowWrites((count) => count + 1);
      }, 1400);
      if (!saved) throw new Error('The task could not be created.');
      setNotice('Task added for ' + formatTaskDate(saved.dateId) + '.');
    } finally {
      if (slow) setSlowWrites((count) => Math.max(0, count - 1));
    }
  }

  async function captureWithSubtasks(parent: NewSegmentTask, subtasks: readonly NewSegmentTask[]) {
    let slow = false;
    try {
      const saved = await observePendingWrite(tasks.addTaskWithSubtasks(parent, subtasks), () => {
        slow = true;
        setSlowWrites((count) => count + 1);
      }, 1400);
      if (!saved) throw new Error('The task could not be created.');
      setNotice(
        subtasks.length
          ? `Task and ${subtasks.length} ${subtasks.length === 1 ? 'subtask' : 'subtasks'} added for ${formatTaskDate(saved.parent.dateId)}.`
          : 'Task added for ' + formatTaskDate(saved.parent.dateId) + '.',
      );
      return saved;
    } finally {
      if (slow) setSlowWrites((count) => Math.max(0, count - 1));
    }
  }

  const recurringFilter = useCallback((task: SegmentTask) => matchesTaskListFilters(
    task, filterRoute, searchIndex, filterRoute.search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean), todayId,
    { todayId, topPrioritiesByDate, recordedMinutesByTaskId, categoryNameById },
  ), [filterRoute, searchIndex, todayId, topPrioritiesByDate, recordedMinutesByTaskId, categoryNameById]);
  const heading = route.view === 'day' ? displayedDate === tomorrow ? 'Tomorrow' : formatTaskDate(displayedDate, true) : titles[route.view];
  const captureDate = route.view === 'all' ? 'inbox' : (displayedDate || todayId);
  const captureLabel = captureDate === 'inbox' ? 'Plan later' : captureDate === todayId ? 'Today' : captureDate === tomorrow ? 'Tomorrow' : formatTaskDate(captureDate);
  const windowEnd = dateWindow.at(-1) ?? windowStart;
  const previousWindow = shiftTaskDate(windowStart, -TASK_LIST_WINDOW);
  const nextWindow = shiftTaskDate(windowStart, TASK_LIST_WINDOW);
  const selectedIds = useMemo(() => [...visibleSelection], [visibleSelection]);
  const canBulkAct = !filtering && selectedIds.length > 0 && selectedIds.every((id) => !rowActions.has(id) && !statusOverlays.has(id));
  const selectedTasks = visible.flatMap((section) => section.entries.filter(({ task }) => visibleSelection.has(task.id)).map(({ task }) => task));
  const showDate = route.view === 'all' || route.scope === 'all' || route.view === 'overdue' || route.view === 'history';
  const hasFilters = Boolean(
    route.search
    || route.categoryIds.length
    || route.categoryId
    || route.goalId
    || route.priorities.length
    || route.priority
    || route.tags.length
    || route.schedule
    || route.repeat
    || route.due
    || route.duration
    || route.estimateMin !== null
    || route.estimateMax !== null
    || ((route.sort !== 'default' || route.sortDir !== 'asc') && route.view !== 'recurring')
    || (route.status && route.view !== 'history')
  );

  useEffect(() => {
    if (!onTasksTab || !canBulkAct || modal || route.taskId) return;
    const deleteBinding = shortcutBinding(settings.keyboardBindings, 'list:delete');
    if (!settings.enableShortcuts || !shortcutPermitted(deleteBinding, settings.enableCharacterShortcuts)) return;

    function onBulkDeleteKeyDown(event: KeyboardEvent) {
      if (!onTasksTab || tasksRef.current?.closest('[inert], [data-route-inactive]')) return;
      if (event.defaultPrevented || event.isComposing || event.repeat || event.getModifierState('AltGraph')) return;
      if (openKeyboardOverlay() || isTypingTarget(event.target)) return;
      if (document.querySelector('[role="alertdialog"], [role="menu"], [data-shortcuts-help]')) return;
      if (!shortcutMatches(event, deleteBinding)) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target && tasksRef.current && !tasksRef.current.contains(target) && target !== document.body) return;
      event.preventDefault();
      event.stopPropagation();
      openModal({ kind: 'trash', ids: selectedIds, fromSelection: true }, target);
    }

    window.addEventListener('keydown', onBulkDeleteKeyDown, true);
    return () => window.removeEventListener('keydown', onBulkDeleteKeyDown, true);
  }, [canBulkAct, modal, onTasksTab, openModal, route.taskId, selectedIds, settings.enableCharacterShortcuts, settings.enableShortcuts, settings.keyboardBindings]);

  async function editSelection(edits: BulkTaskEdits, repeatScope?: RecurrenceEditScope) {
    if (!canBulkAct || bulkEditBusy.current) throw new Error('Wait for the current task changes to finish.');
    let changed = 0;
    let failure = '';
    bulkEditBusy.current = true;
    try {
      const saved = await run(selectedIds, 'bulk-edit', async () => { changed = await tasks.bulkEditTasks(selectedIds, edits, repeatScope); }, (message) => { failure = message; });
      if (!saved) throw new Error(failure || 'The changes could not be saved. Try again.');
      if (changed) setNotice(`Updated ${changed} ${changed === 1 ? 'task record' : 'task records'}.`);
      return changed;
    } finally {
      bulkEditBusy.current = false;
    }
  }

  function travelHistory(direction: 'undo' | 'redo') {
    const change = direction === 'undo' ? tasks.undoLastTaskAction : tasks.redoLastTaskAction;
    void change().then(() => setNotice(direction === 'undo' ? 'Task action undone.' : 'Task action redone.'))
      .catch((error) => toast.error(errorMessage(error)));
  }

  const history = { canUndo: tasks.canUndoTaskAction, canRedo: tasks.canRedoTaskAction, onUndo: () => travelHistory('undo'), onRedo: () => travelHistory('redo') };

  return (
    <div
      ref={tasksRef}
      className="tasks-workspace app-glass-canvas min-h-full"
      data-bulk-open={selectedIds.length > 0 || undefined}
      data-bulk-expanded={bulkExpanded && selectedIds.length > 0 ? 'true' : undefined}
    >
      <div className="workspace-page space-y-2.5 sm:space-y-4">
        <TaskTrash open={trashOpen} onOpenChange={setTrashOpen} />
        <TaskListToolbar route={route} todayId={todayId} date={displayedDate} categories={categories} goals={goals}
          availableTags={availableTags}
          matchCount={isGridView || isRecurringView ? undefined : count}
          overdueCount={overdueCount} templateCount={tasks.taskTemplates.length}
          canBulkEdit={!isRecurringView && !isGridView} bulkMode={selecting} bulkDisabled={!tasks.loading && visibleIds.size === 0}
          selectedCount={visibleSelection.size}
          searchInputRef={searchInputRef}
          filtersOpen={filtersOpen}
          onFiltersOpenChange={setFiltersOpen}
          searchShortcutHint={showShortcutHints ? shortcutBinding(settings.keyboardBindings, 'tasks:search') : ''}
          filterShortcutHint={showShortcutHints ? shortcutBinding(settings.keyboardBindings, 'tasks:filter') : ''}
          bulkShortcutHint={showShortcutHints ? shortcutBinding(settings.keyboardBindings, 'tasks:bulkEdit') : ''}
          onToggleBulkMode={toggleBulkMode}
          onChange={updateRoute} onDate={openDate} onTemplates={trigger => openModal({ kind: 'templates' }, trigger)}
          onTrash={() => setTrashOpen(true)} trashOpen={trashOpen} />
        {tasks.error && <p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{tasks.error} Saved tasks may still be available.</p>}
        {slowWrites > 0 && <p role="status" className="rounded-lg border border-border p-3 text-sm text-muted-foreground">Waiting for storage to confirm your changes.</p>}
        <div className="flex flex-wrap items-center gap-2 empty:hidden">
          <p role="status" className="mr-auto text-xs text-muted-foreground empty:sr-only">{notice}</p>
        </div>
        <div className="tasks-list-layout" data-keyboard-primary tabIndex={-1} aria-label="Task results">
          <div className="min-w-0 space-y-2 sm:space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5 sm:gap-x-3 sm:gap-y-1">
                <h1 ref={titleRef} tabIndex={-1} className="font-serif text-xl font-bold tracking-tight text-foreground focus-visible:outline-ring sm:text-3xl"><span key={listKey} className="tasks-view-enter inline-block">{route.scope === 'all' && route.view !== 'recurring' ? 'All tasks' : heading}</span></h1>
                {isYesterdayOpen && openDay && (
                  <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300 sm:text-xs">
                    Active day pinned to {formatTaskDate(openDay.dateId)} until closed
                  </span>
                )}
                {displayedDate && route.scope === 'view' && <div key={displayedDate} className="tasks-view-enter min-w-0"><PlanningFeedback tasks={dayTasks} dateId={displayedDate} compact inline /></div>}
              </div>
              <div className="flex flex-wrap items-center gap-1 sm:gap-2">
                {isGridView && route.scope === 'view' ? (
                  <TaskWeekNavigation
                    todayId={todayId}
                    weekDate={gridWeekDate}
                    infiniteScroll={gridInfiniteScroll}
                    onInfiniteScrollChange={setGridInfiniteScroll}
                    onWeekChange={setGridWeekDate}
                    onSelectedDayChange={setGridSelectedDay}
                  />
                ) : (
                  <TaskDateNavigation todayId={todayId} date={displayedDate} onDate={openDate} />
                )}
              </div>
            </div>
            {!isGridView && (
              <SmartCaptureInput appearance="inline" captureScope="task-list" defaultDateId={captureDate}
                placeholder={captureDate === 'inbox' ? 'Add task for now (plan later, or @today / @tomorrow)…' : 'Add task for ' + captureLabel}
                compact onAddTask={capture} onAddTaskWithSubtasks={captureWithSubtasks} className="tasks-capture" />
            )}
            {upcoming && <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-muted-foreground" aria-live="polite">{formatTaskDate(windowStart)} – {formatTaskDate(windowEnd)}</span>
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" disabled={windowStart <= tomorrow} onClick={() => updateRoute({ start: previousWindow > tomorrow ? previousWindow : '', taskId: '' })}>
                  <ChevronLeft aria-hidden="true" /> Previous {TASK_LIST_WINDOW} days
                </Button>
                <Button variant="ghost" size="sm" disabled={!nextWindow} onClick={() => updateRoute({ start: nextWindow, taskId: '' })}>
                  Next {TASK_LIST_WINDOW} days <ChevronRight aria-hidden="true" />
                </Button>
              </div>
            </div>}
            {route.view === 'history' && route.scope === 'view' && <div className="flex gap-2" aria-label="History status">
              <Button variant={route.status !== 'dropped' ? 'secondary' : 'ghost'} size="sm" aria-pressed={route.status !== 'dropped'} onClick={() => updateRoute({ status: null })}>Completed</Button>
              <Button variant={route.status === 'dropped' ? 'secondary' : 'ghost'} size="sm" aria-pressed={route.status === 'dropped'} onClick={() => updateRoute({ status: 'dropped' })}>Dropped</Button>
            </div>}
            <div key={listKey} className="tasks-view-enter space-y-2 sm:space-y-3" aria-busy={tasks.loading || filtering}>
              {subtaskPick && (
                <div role="status" aria-live="polite" tabIndex={-1} data-subtask-pick-bar className="tasks-subtask-pick-bar">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-foreground sm:text-sm">
                      Pick parent for “{subtaskPick.title}”
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Move with ↑ / ↓ and press ← on a pending parent task · Esc to cancel
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => cancelSubtaskPick(true)}
                  >
                    Cancel
                  </Button>
                </div>
              )}
              {tasks.loading ? <div className="space-y-2" aria-label="Loading tasks">{[0, 1, 2].map((id) => <Skeleton key={id} className="h-12" />)}</div>
                : isGridView && route.scope === 'view' ? (
                  <TaskWeeklyGrid
                    weekDate={gridWeekDate}
                    todayId={todayId}
                    infiniteScroll={gridInfiniteScroll}
                    selectedDay={gridSelectedDay}
                    onSelectedDayChange={setGridSelectedDay}
                    onOpenDate={openDate}
                    onInspectTask={(task: SegmentTask) => updateRoute({ taskId: task.id })}
                    filterTask={hasFilters ? recurringFilter : undefined}
                  />
                ) : route.view === 'recurring' ? <RecurringTaskList storedTasks={tasks.storedTasks} todayId={todayId} filter={hasFilters ? recurringFilter : undefined}
                  onOpenTask={(id) => updateRoute({ taskId: id })} onOpenDate={openDate} />
                  : <>
                    {count > 0 || presentation.some((section) => section.entries.length) ? presentation.map((section) => {
                      const sectionManual =
                        (manualOrder && section.id === 'pending')
                        || upcomingManualOrder
                        || (route.view === 'all' && route.scope === 'view' && !hasFilters && route.sort === 'default' && route.sortDir === 'asc' && !filtering && section.id === 'unscheduled');
                      return (
                      <div key={section.id} className="ui-enter-surface">
                        <TaskSection section={section} collapsed={collapsed.has(section.id)}
                          manual={sectionManual}
                          subtaskPickMode={Boolean(subtaskPick)}
                          powerball={powerballHandlers}
                          onToggle={toggleSection} onReorder={persistOrder}
                          scope={`${JSON.stringify(filterRoute)}:${sectionOffset(section.id, section.total)}:${collapsed.has(section.id)}`}
                          paging={sectionsPageIndependently && section.total > TASK_LIST_PAGE_SIZE ? {
                            offset: sectionOffset(section.id, section.total), size: TASK_LIST_PAGE_SIZE,
                            onChange: (next) => setSectionOffsets((previous) => new Map(previous).set(section.id, next)),
                          } : undefined}
                          rows={section.entries.map((entry, index) => ({
                            entry, category: categoryById.get(entry.task.categoryId ?? ''), goal: goalById.get(entry.task.goalId ?? '') ?? null, focusSeconds: taskFocusProgress(entry.task.id).totalSeconds,
                            todayPriority: Boolean(topPrioritiesByDate.get(entry.task.dateId)?.includes(entry.task.id)),
                            reason: route.view === 'overdue' ? overdueTaskReason(entry.task, todayId) : null,
                            pending: statusOverlays.get(entry.task.id)?.action ?? rowActions.get(entry.task.id),
                            exiting: exitTransition.getExitingKind(entry.task.id),
                            selected: visibleSelection.has(entry.task.id), selecting,
                            inspecting: route.taskId === entry.task.id, showDate, showCompletedAt: route.view === 'history' || section.id === 'finished',
                            moveUp: sectionManual && index > 0,
                            moveDown: sectionManual && index < section.entries.length - 1,
                            childTasks: taskHierarchy.childrenByParentId.get(entry.task.id),
                            childFocusMinutes: (childId) => taskFocusProgress(childId).totalSeconds / 60,
                            onToggleChildTask: (childId) => run([childId], 'complete', () => tasks.toggleTaskStatus(childId)),
                            onUnnestChildTask: handleUnnestChildTask,
                            onToggleChecklistItem: (parentId, subId) => tasks.toggleSubtask(parentId, subId),
                            onInspectChecklistItem: handleInspectChecklistItem,
                            subtaskPickSource: subtaskPick?.childId === entry.task.id,
                            subtaskPickCandidate: Boolean(subtaskPick && subtaskPick.childId !== entry.task.id && entry.task.status === 'pending'),
                            onArrowLeftTask: handleArrowLeftTask,
                            onInspect: inspectRow, onAction: handleRowAction, onSelect: toggleSelected,
                          }))} />
                      </div>
                      );
                    })
                    : <div key="empty" className="app-panel flex min-h-32 items-center justify-center gap-2 p-5 text-sm text-muted-foreground">
                      <ListChecks aria-hidden="true" className="size-4 shrink-0" />
                      <span>{hasFilters || route.scope === 'all' ? 'No tasks match these filters.' : emptyMessages[route.view]}</span>
                    </div>}
                  </>}
              {!isGridView && route.view !== 'recurring' && !sectionsPageIndependently && openCount > TASK_LIST_PAGE_SIZE && <div className="flex flex-wrap items-center justify-between gap-2">
                <Button variant="outline" size="sm" disabled={!offset} onClick={() => setPageOffset(offset - TASK_LIST_PAGE_SIZE)}>Previous tasks</Button>
                <span role="status" className="text-xs tabular-nums text-muted-foreground">{offset + 1}–{Math.min(offset + TASK_LIST_PAGE_SIZE, openCount)} of {openCount}</span>
                <Button variant="outline" size="sm" disabled={offset + TASK_LIST_PAGE_SIZE >= openCount} onClick={() => setPageOffset(offset + TASK_LIST_PAGE_SIZE)}>Next tasks</Button>
              </div>}
            </div>
          </div>
          <TaskInspectorDrawer
            task={inspectorTask}
            isOpen={Boolean(inspectorTask)}
            onClose={closeInspector}
            onRestoreFocus={restoreFocus}
            onReschedule={trigger => { if (inspectorTask) openModal({ kind: 'move', ids: [inspectorTask.id] }, trigger); }}
            onDeleteTask={async (deletedTask, childStrategy) => {
              try {
                const done = await exitTransition.animateAndCommit(
                  [deletedTask.id],
                  'deleting',
                  () => tasks.deleteTask(deletedTask.id, childStrategy ? { childStrategy } : undefined),
                  { parentTaskId: deletedTask.parentTaskId },
                );
                if (done) setNotice('Moved to Trash.');
              } catch (error) {
                toast.error(errorMessage(error));
              }
            }}
          />
        </div>
        {!tasks.loading && route.taskId && !inspectorTask && <p role="alert" className="rounded-lg border border-border p-3 text-sm">
          This task is unavailable. <Button variant="link" size="sm" onClick={closeInspector}>Dismiss</Button>
        </p>}
        <CssPresence open={selectedTasks.length > 0}>
          {(state) => selectedTasks.length > 0 && (
            <TaskBulkDrawer
              presenceState={state}
              tasks={selectedTasks}
              allTasks={tasks.allTasks}
              categories={categories}
              goals={goals}
              ready={canBulkAct}
              slow={slowWrites > 0}
              history={history}
              onExpandedChange={setBulkExpanded}
              onClose={() => closeSelection(true)}
              onApply={editSelection}
              moveReplacesOccurrence={(day) => moveReplacesOccurrence(selectedIds, day)}
              onQuickAction={(action, trigger) => {
                if (action === 'move' || action === 'trash') openModal({ kind: action, ids: selectedIds, fromSelection: true }, trigger);
                else void applyBulk(action);
              }}
            />
          )}
        </CssPresence>
        <PowerballActionIsland
          open={!selecting && Boolean(powerballDrag.activeId)}
          activeTaskId={powerballDrag.activeId}
          isSubtask={Boolean(powerballDrag.activeId && tasks.getTaskById(powerballDrag.activeId)?.parentTaskId)}
          isTodayPriority={Boolean(
            powerballDrag.activeId
            && (() => {
              const target = tasks.getTaskById(powerballDrag.activeId);
              return target ? topPrioritiesByDate.get(target.dateId)?.includes(target.id) : false;
            })(),
          )}
          currentPriority={powerballDrag.activeId ? tasks.getTaskById(powerballDrag.activeId)?.priority : undefined}
          currentCategoryId={powerballDrag.activeId ? tasks.getTaskById(powerballDrag.activeId)?.categoryId : undefined}
          categories={categories}
          hoveredAction={powerballDrag.hoveredAction}
        />
        {newCategoryTarget && (
          <CategoryManagerModal
            isOpen
            initialCreateOpen
            selectedCategoryId={newCategoryTarget.categoryId}
            onClose={closeNewCategoryModal}
            onSelectCategory={(categoryId) => { void handleSelectNewCategory(categoryId); }}
          />
        )}
      </div>
      <Dialog open={Boolean(modal)} onOpenChange={(open) => { if (!open && !modalBusy) openModal(null); }}>
        {renderedModal && <DialogContent contextual={renderedModal.kind !== 'trash'} anchorElement={modalOpenerRef.current} className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto" onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (modal) return;
          const target = modalOpenerRef.current;
          if (target?.isConnected && !target.closest('[data-task-exiting]')) {
            target.focus({ preventScroll: true });
          } else if (exitTransition.lastAdjacentRef.current.length) {
            exitTransition.restoreFocusToCandidates(exitTransition.lastAdjacentRef.current);
          } else {
            const fallbackRow = tasksRef.current?.querySelector<HTMLElement>('[data-keyboard-item][data-task-open]:not([data-task-exiting])');
            (fallbackRow ?? tasksRef.current?.querySelector<HTMLElement>('[data-keyboard-primary]'))?.focus({ preventScroll: true });
          }
          modalOpenerRef.current = null;
        }}>
          {(() => {
            const trashLinkedChildren = renderedModal.kind === 'trash'
              ? countActiveLinkedChildren(tasks.allTasks, renderedModal.ids)
              : 0;
            const plural = renderedModal.kind === 'trash' && renderedModal.ids.length > 1;
            return <>
              <DialogHeader>
                <DialogTitle>{renderedModal.kind === 'templates' ? 'Task templates' : renderedModal.kind === 'move' ? 'Reschedule tasks' : 'Move to Trash?'}</DialogTitle>
                <DialogDescription>
                  {renderedModal.kind === 'templates' ? 'Use a template to add a task for ' + captureLabel + '.'
                    : renderedModal.kind === 'move' ? 'Choose a planned day. Start times and deadlines are preserved.'
                      : trashLinkedChildren > 0
                        ? `${plural ? 'These selected tasks have' : 'This task has'} ${trashLinkedChildren} linked ${trashLinkedChildren === 1 ? 'subtask' : 'subtasks'}. Move them to Trash too or keep them as standalone tasks?`
                        : 'You can restore ' + (renderedModal.ids.length === 1 ? 'this task' : 'these ' + renderedModal.ids.length + ' tasks') + ' from Data & Storage.'}
                </DialogDescription>
              </DialogHeader>
              {modalError && <p role="alert" className="text-sm text-destructive">{modalError}</p>}
              {modalBusy && slowWrites > 0 && <p role="status" className="text-sm text-muted-foreground">Waiting for storage to confirm this change.</p>}
              {renderedModal.kind === 'move' && <>
                {moveConfirmation ? <>
                  <p role="status" className="text-sm">This series already has an occurrence on {formatTaskDate(moveConfirmation)}. The moved task takes its place on that day.</p>
                  <DialogFooter>
                    <Button variant="outline" disabled={modalBusy} onClick={() => setMoveConfirmation('')}>Choose another date</Button>
                    <Button disabled={modalBusy} onClick={() => void moveSelection(moveConfirmation, true)}>Move occurrence</Button>
                  </DialogFooter>
                </> : <TaskDateOptions todayId={todayId} initialDateId={renderedModal.ids.length === 1 ? (tasks.getTaskById(renderedModal.ids[0])?.isInbox ? 'inbox' : tasks.getTaskById(renderedModal.ids[0])?.dateId || captureDate) : captureDate}
                  allowUnscheduled={!renderedModal.ids.some((id) => { const item = tasks.getTaskById(id); return Boolean(item && isRepeatingTask(item)); })}
                  submitLabel="Move tasks" disabled={modalBusy} onSelect={(date) => void moveSelection(date)} />}
              </>}
              {renderedModal.kind === 'trash' && <DialogFooter className="flex-wrap gap-2">
                <Button variant="outline" disabled={modalBusy} onClick={() => openModal(null)}>Cancel</Button>
                {trashLinkedChildren > 0 ? <>
                  <Button variant="outline" disabled={modalBusy} onClick={() => void applyBulk('delete', 'orphan')}>
                    {plural ? 'Delete selected only' : 'Delete task only'}
                  </Button>
                  <Button variant="destructive" disabled={modalBusy} onClick={() => void applyBulk('delete', 'cascade')}>
                    {plural ? 'Delete tasks & subtasks' : 'Delete task & subtasks'}
                  </Button>
                </> : (
                  <Button variant="destructive" disabled={modalBusy} onClick={() => void applyBulk('delete')}>Move to Trash</Button>
                )}
              </DialogFooter>}
            </>;
          })()}
          {renderedModal.kind === 'templates' && <ul className="divide-y divide-border">
            {tasks.taskTemplates.map((template) => <li key={template.id} className="flex flex-wrap items-center gap-2 py-2">
              <div className="mr-auto min-w-0">
                <span className="break-words text-sm">{template.title}</span>
                {Boolean(template.linkedSubtasks?.length) && (
                  <span className="ml-2 inline-block rounded-md bg-indigo-500/12 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                    +{template.linkedSubtasks!.length} {template.linkedSubtasks!.length === 1 ? 'subtask' : 'subtasks'}
                  </span>
                )}
              </div>
              <Button variant="outline" size="sm" disabled={modalBusy} onClick={async () => {
                setModalError('');
                setModalBusy(true);
                try {
                  await tasks.addTaskFromTemplate(template.id, captureDate);
                  openModal(null);
                  setNotice('Added from template for ' + captureLabel + '.');
                } catch (error) {
                  setModalError(errorMessage(error));
                } finally { setModalBusy(false); }
              }}>Use template</Button>
              <Button variant="ghost" size="sm" disabled={modalBusy} aria-label={'Delete template ' + template.title} onClick={async () => {
                setModalError('');
                setModalBusy(true);
                try { await tasks.deleteTaskTemplate(template.id); }
                catch (error) { setModalError(errorMessage(error)); }
                finally { setModalBusy(false); }
              }}>Delete</Button>
            </li>)}
          </ul>}
        </DialogContent>}
      </Dialog>
    </div>
  );
}
