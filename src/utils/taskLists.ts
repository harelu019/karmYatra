import type { SegmentTask, TaskPriority, TaskStatus } from '@/types/tasks';
import { parseLocalDateId, toLocalDateId } from './localDate';
import { isActivelyRepeatingTask } from './taskRecurrence';
import { computeEffectiveEstimateMinutes } from './taskHierarchy';
import { matchesSmartTaskSearch, parseTaskSearchQuery, type ParsedTaskSearchQuery, type TaskSearchMatchContext } from './taskSearchQuery';

const views = ['all', 'today', 'day', 'upcoming', 'overdue', 'recurring', 'history', 'grid'] as const;
const sorts = ['default', 'date', 'priority', 'title', 'estimate', 'dueDate', 'createdAt'] as const;
const sortDirections = ['asc', 'desc'] as const;
const statuses = ['pending', 'finished', 'dropped'] as const;
const scheduleFilters = ['unscheduled', 'scheduled', 'timed', 'untimed'] as const;
const repeatFilters = ['non_repeating', 'repeating'] as const;
const durationFilters = ['quick', 'medium', 'deep', 'unestimated'] as const;
const dueFilters = ['has_due', 'overdue', 'due_today', 'due_upcoming', 'no_due'] as const;
export const UNCATEGORIZED_FILTER = '__none__';
export const TASK_LIST_WINDOW = 14;
export const TASK_LIST_PAGE_SIZE = 80;
export const TASK_SELECTION_LIMIT = 450;

export type TaskListView = typeof views[number];
export type TaskSortMode = typeof sorts[number];
export type TaskSortDirection = typeof sortDirections[number];
export type TaskScheduleFilter = typeof scheduleFilters[number];
export type TaskRepeatFilter = typeof repeatFilters[number];
export type TaskDurationFilter = typeof durationFilters[number];
export type TaskDueFilter = typeof dueFilters[number];

export function isUnscheduledTask(task: Pick<SegmentTask, 'isInbox' | 'dateId'>): boolean {
  return Boolean(task.isInbox || !task.dateId || task.dateId === 'inbox');
}

export function isRepeatingTask(
  task: Pick<SegmentTask, 'id' | 'dateId' | 'isInbox' | 'status' | 'recurrence' | 'recurrenceSeriesId' | 'recurrenceRules' | 'recurrenceException' | 'recurrenceDateId'>,
): boolean {
  return isActivelyRepeatingTask(task);
}

export function selectTaskRange(ids: readonly string[], anchor: string, end: string, selected: ReadonlySet<string>, limit = TASK_SELECTION_LIMIT) {
  const from = ids.indexOf(anchor);
  const to = ids.indexOf(end);
  if (from < 0 || to < 0) return;
  const next = new Set(selected);
  for (let i = from; ; i += from <= to ? 1 : -1) {
    next.add(ids[i]);
    if (next.size > limit) return;
    if (i === to) return next;
  }
}

export function toggleSingleTaskSelection(
  selected: ReadonlySet<string>,
  taskId: string,
  limit = TASK_SELECTION_LIMIT,
): Set<string> {
  const next = new Set(selected);
  if (!taskId) return next;
  if (!next.delete(taskId)) {
    if (next.size >= limit) return next;
    next.add(taskId);
  }
  return next;
}

/**
 * Inverts the selection state of each row crossed during a Shift+Arrow step
 * relative to the active sweep anchor so accidental overshoots reverse back cleanly.
 */
export function invertTaskSelectionStep(
  ids: readonly string[],
  anchorId: string | undefined,
  fromId: string,
  toId: string,
  selected: ReadonlySet<string>,
  limit = TASK_SELECTION_LIMIT,
): { selected: Set<string>; anchor: string } | undefined {
  const fromIndex = ids.indexOf(fromId);
  const toIndex = ids.indexOf(toId);
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return undefined;

  const hasAnchor = Boolean(anchorId && ids.includes(anchorId));
  const anchor = hasAnchor ? (anchorId as string) : fromId;
  const anchorIndex = ids.indexOf(anchor);
  const next = new Set(selected);

  // Starting a fresh Shift+Arrow sweep from an unselected row anchors and selects it first.
  if (!hasAnchor && !next.has(fromId)) {
    if (next.size >= limit) return undefined;
    next.add(fromId);
  }

  const step = toIndex > fromIndex ? 1 : -1;
  for (let i = fromIndex; i !== toIndex; i += step) {
    const movingAway = (step > 0 && i >= anchorIndex) || (step < 0 && i <= anchorIndex);
    const crossedId = movingAway ? ids[i + step] : ids[i];
    if (!next.delete(crossedId) && next.size < limit) {
      next.add(crossedId);
    }
  }

  return { selected: next, anchor };
}

export interface TaskListRoute {
  view: typeof views[number];
  date: string;
  start: string;
  taskId: string;
  search: string;
  scope: 'view' | 'all';
  categoryId: string;
  categoryIds: readonly string[];
  goalId: string;
  priority: TaskPriority | null;
  priorities: readonly TaskPriority[];
  tags: readonly string[];
  status: TaskStatus | null;
  schedule: TaskScheduleFilter | null;
  repeat: TaskRepeatFilter | null;
  due: TaskDueFilter | null;
  duration: TaskDurationFilter | null;
  estimateMin: number | null;
  estimateMax: number | null;
  sort: TaskSortMode;
  sortDir: TaskSortDirection;
}

function isOneOf<T extends string>(values: readonly T[], value: string): value is T {
  return values.some((item) => item === value);
}

function parseCategoryIds(params: URLSearchParams): string[] {
  const multi = params.get('categories');
  const single = params.get('categoryId');
  const raw = (multi ? multi.split(',') : single ? [single] : [])
    .map((item) => item.trim())
    .filter(Boolean);
  return [...new Set(raw)];
}

function parsePriorities(params: URLSearchParams): TaskPriority[] {
  const multi = params.get('priorities');
  const single = params.get('priority');
  const raw = (multi ? multi.split(',') : single ? [single] : [])
    .map((item) => Number(item))
    .filter((value): value is TaskPriority => value === 1 || value === 2 || value === 3);
  return [...new Set(raw)].sort((a, b) => a - b);
}

function parseTagsParam(params: URLSearchParams): string[] {
  const raw = params.get('tags');
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

function parseEstimateBound(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.floor(parsed);
}

export function parseTaskListRoute(search: string): TaskListRoute {
  const params = new URLSearchParams(search);
  const read = (key: string) => params.get(key) ?? '';
  const date = parseLocalDateId(read('date')) ? read('date') : '';
  const start = parseLocalDateId(read('start')) ? read('start') : '';
  const view = read('view');
  const sort = read('sort');
  const sortDir = read('dir');
  const status = read('status');
  const schedule = read('schedule');
  const repeat = read('repeat');
  const due = read('due');
  const duration = read('duration');
  const estimateMin = parseEstimateBound(read('estMin'));
  const estimateMax = parseEstimateBound(read('estMax'));
  const categoryIds = parseCategoryIds(params);
  const priorities = parsePriorities(params);
  const tags = parseTagsParam(params);
  const query = read('search').slice(0, 200);
  const goalId = read('goalId');
  // Old goal/search links were workspace-wide. Explicit scope takes precedence.
  const scope = params.has('scope') ? (read('scope') === 'all' ? 'all' : 'view')
    : query || goalId ? 'all' : 'view';
  const activeView = date && (!view || view === 'day') ? 'day'
    : isOneOf(views, view) && view !== 'day' ? view : 'today';
  const eligibleStatus = isOneOf(statuses, status) && (scope === 'all'
    || activeView !== 'overdue' && (activeView !== 'history' || status !== 'pending'));
  const singleCategory = categoryIds.length === 1 ? categoryIds[0] : '';
  const singlePriority = priorities.length === 1 ? priorities[0] : null;
  return {
    view: activeView,
    date, start, taskId: read('taskId'), search: query, scope,
    categoryId: singleCategory,
    categoryIds,
    goalId,
    priority: singlePriority,
    priorities,
    tags,
    status: eligibleStatus ? status : null,
    schedule: isOneOf(scheduleFilters, schedule) ? schedule : null,
    repeat: isOneOf(repeatFilters, repeat) ? repeat : null,
    due: isOneOf(dueFilters, due) ? due : null,
    duration: isOneOf(durationFilters, duration) ? duration : null,
    estimateMin,
    estimateMax,
    sort: isOneOf(sorts, sort) ? sort : 'default',
    sortDir: isOneOf(sortDirections, sortDir) ? sortDir : 'asc',
  };
}

export function taskListHref(route: TaskListRoute): string {
  const query = new URLSearchParams();
  if (route.view !== 'today') query.set('view', route.view);
  if (route.view === 'day' && route.date) query.set('date', route.date);
  if (route.view === 'upcoming' && route.start) query.set('start', route.start);
  if (route.taskId) query.set('taskId', route.taskId);
  if (route.search) query.set('search', route.search);
  if (route.goalId) query.set('goalId', route.goalId);
  const cats = route.categoryIds.length ? route.categoryIds : route.categoryId ? [route.categoryId] : [];
  if (cats.length === 1) query.set('categoryId', cats[0]);
  else if (cats.length > 1) query.set('categories', cats.join(','));
  if (route.scope === 'all' || route.search || route.goalId) query.set('scope', route.scope);
  const pris = route.priorities.length ? route.priorities : route.priority ? [route.priority] : [];
  if (pris.length === 1) query.set('priority', String(pris[0]));
  else if (pris.length > 1) query.set('priorities', pris.join(','));
  if (route.tags.length) query.set('tags', route.tags.join(','));
  if (route.status) query.set('status', route.status);
  if (route.schedule) query.set('schedule', route.schedule);
  if (route.repeat) query.set('repeat', route.repeat);
  if (route.due) query.set('due', route.due);
  if (route.duration) query.set('duration', route.duration);
  if (route.estimateMin !== null && route.estimateMin >= 0) query.set('estMin', String(route.estimateMin));
  if (route.estimateMax !== null && route.estimateMax >= 0) query.set('estMax', String(route.estimateMax));
  if (route.sort !== 'default') query.set('sort', route.sort);
  if (route.sortDir === 'desc') query.set('dir', 'desc');
  return query.size ? `/tasks?${query}` : '/tasks';
}

export function shiftTaskDate(dateId: string, days: number): string {
  const date = parseLocalDateId(dateId);
  if (!date) return '';
  date.setDate(date.getDate() + days);
  const shifted = toLocalDateId(date);
  return parseLocalDateId(shifted) ? shifted : '';
}

export function taskDateWindow(start: string, days = TASK_LIST_WINDOW): string[] {
  return Array.from({ length: days }, (_, index) => shiftTaskDate(start, index)).filter(Boolean);
}

const fullDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const shortTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const titleSort = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function formatTaskDate(dateId: string, long = false): string {
  if (dateId === 'inbox') return 'Unscheduled';
  const date = parseLocalDateId(dateId);
  return date ? (long ? fullDate : shortDate).format(date) : dateId;
}

export function formatTaskTime(time: string): string {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return time;
  const [hour, minute] = time.split(':').map(Number);
  return shortTime.format(new Date(2000, 0, 1, hour, minute));
}

export function taskTimestamp(value: SegmentTask['createdAt'] | null | undefined): number {
  if (!value) return 0;
  if (typeof value === 'string') return Date.parse(value) || 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  return Number(value.seconds) * 1000 || 0;
}

export function compareTaskManualOrder(a: SegmentTask, b: SegmentTask): number {
  const aOrder = typeof a.order === 'number' && Number.isFinite(a.order) ? a.order : Infinity;
  const bOrder = typeof b.order === 'number' && Number.isFinite(b.order) ? b.order : Infinity;
  return (aOrder === bOrder ? 0 : aOrder - bOrder)
    || taskTimestamp(b.createdAt) - taskTimestamp(a.createdAt) || a.id.localeCompare(b.id);
}

/**
 * Floats pending tasks included in `topPriorityIds` above regular pending tasks
 * while preserving the user's priority pick order on top and original order elsewhere.
 */
export function sortTasksWithTopPriorities<T extends Pick<SegmentTask, 'id' | 'status'>>(
  tasks: readonly T[],
  topPriorityIds: readonly string[] | undefined,
  enabled = true,
): T[] {
  if (!enabled || !topPriorityIds?.length || tasks.length < 2) return [...tasks];
  const rank = new Map<string, number>();
  topPriorityIds.forEach((id, index) => {
    if (!rank.has(id)) rank.set(id, index);
  });
  if (!rank.size) return [...tasks];
  const prioritized: T[] = [];
  const regularPending: T[] = [];
  const nonPending: T[] = [];
  for (const task of tasks) {
    if (task.status !== 'pending') {
      nonPending.push(task);
    } else if (rank.has(task.id)) {
      prioritized.push(task);
    } else {
      regularPending.push(task);
    }
  }
  if (!prioritized.length) return [...tasks];
  prioritized.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  return [...prioritized, ...regularPending, ...nonPending];
}

/**
 * Groups active linked child tasks under their parent task ID and indexes child
 * text for parent-level search matching.
 */
export function collectTaskHierarchy(tasks: readonly SegmentTask[]): {
  childrenByParentId: Map<string, SegmentTask[]>;
  childSearchTextByParentId: Map<string, string>;
} {
  const byId = new Map<string, SegmentTask>();
  for (const task of tasks) {
    if (!task.deletedAt) byId.set(task.id, task);
  }
  const childrenByParentId = new Map<string, SegmentTask[]>();
  const childSearchTextByParentId = new Map<string, string>();
  for (const task of tasks) {
    if (task.deletedAt || !task.parentTaskId || task.parentTaskId === task.id) continue;
    const parent = byId.get(task.parentTaskId);
    if (!parent) continue;
    const list = childrenByParentId.get(parent.id);
    if (list) list.push(task);
    else childrenByParentId.set(parent.id, [task]);
  }
  for (const [parentId, children] of childrenByParentId) {
    children.sort((a, b) => {
      const aDone = a.status === 'finished' ? 1 : a.status === 'dropped' ? 2 : 0;
      const bDone = b.status === 'finished' ? 1 : b.status === 'dropped' ? 2 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return compareTaskManualOrder(a, b);
    });
    childSearchTextByParentId.set(
      parentId,
      children.map((child) => `${child.title} ${child.notes ?? ''} ${(child.tags ?? []).join(' ')}`).join(' ').toLocaleLowerCase(),
    );
  }
  return { childrenByParentId, childSearchTextByParentId };
}

/**
 * Counts active linked child subtasks belonging to any task in `targetIds`
 * that are not themselves already included in `targetIds`.
 */
export function countActiveLinkedChildren(
  tasks: readonly SegmentTask[],
  targetIds: readonly string[],
): number {
  if (!targetIds.length) return 0;
  const targetSet = new Set(targetIds);
  let count = 0;
  for (const task of tasks) {
    if (task.deletedAt || !task.parentTaskId) continue;
    if (targetSet.has(task.parentTaskId) && !targetSet.has(task.id)) {
      count += 1;
    }
  }
  return count;
}

export type ParentTrashChildStrategy = 'cascade' | 'orphan';

/**
 * Resolves the full set of affected IDs and per-task trash/orphan patches
 * for parent-aware deletion. Cascade keeps child.parentTaskId intact so Undo
 * restores the hierarchy atomically; orphan promotes children to standalone tasks.
 */
export function planTrashHierarchy(
  tasks: readonly SegmentTask[],
  targetIds: readonly string[],
  strategy: ParentTrashChildStrategy = 'orphan',
): {
  deletingIds: Set<string>;
  linkedChildIds: string[];
  allAffectedIds: string[];
} {
  const targetSet = new Set(targetIds);
  const linkedChildIds = tasks
    .filter((item) => !item.deletedAt && item.parentTaskId && targetSet.has(item.parentTaskId) && !targetSet.has(item.id))
    .map((item) => item.id);
  const deletingIds = new Set(
    strategy === 'cascade' ? [...targetIds, ...linkedChildIds] : targetIds,
  );
  const allAffectedIds = [...new Set([...targetIds, ...linkedChildIds])];
  return { deletingIds, linkedChildIds, allAffectedIds };
}

export function overdueTaskReason(task: SegmentTask, todayId: string): string | null {
  if (task.status !== 'pending') return null;
  if (task.dueDate && task.dueDate < todayId) return 'Deadline passed';
  if (!task.isInbox && task.dateId && task.dateId !== 'inbox' && task.dateId < todayId) return 'Missed planned day';
  return null;
}

export function indexTaskSearch(tasks: readonly SegmentTask[]): ReadonlyMap<string, string> {
  return new Map(tasks.map((task) => [task.id, taskSearchText(task)]));
}

function taskSearchText(task: SegmentTask): string {
  return [task.title, task.notes, ...(task.tags ?? []), ...(task.subtasks ?? []).map((item) => item.title)]
    .join(' ').toLocaleLowerCase();
}

export function matchesTaskSearch(task: SegmentTask, searchIndex: ReadonlyMap<string, string>, terms: readonly string[]): boolean {
  if (!terms.length) return true;
  const text = searchIndex.get(task.id) ?? taskSearchText(task);
  return terms.every(term => text.includes(term));
}

export function matchesTaskListFilters(
  task: SegmentTask,
  route: TaskListRoute,
  searchIndex: ReadonlyMap<string, string>,
  terms: readonly string[],
  todayId?: string,
  searchContext?: TaskSearchMatchContext,
  parsedQuery?: ParsedTaskSearchQuery,
  tasksById?: ReadonlyMap<string, SegmentTask>,
  childrenByParentId?: ReadonlyMap<string, readonly SegmentTask[]>,
): boolean {
  const parent = task.parentTaskId && tasksById ? tasksById.get(task.parentTaskId) : undefined;
  const activeParent = parent && !parent.deletedAt && !parent.purged ? parent : undefined;
  const effectiveCategoryId = activeParent ? activeParent.categoryId : task.categoryId;
  const effectivePriority = activeParent ? activeParent.priority : task.priority;
  const effectiveEstimate = computeEffectiveEstimateMinutes(
    task,
    !task.parentTaskId && childrenByParentId ? (childrenByParentId.get(task.id) ?? []) : [],
  ).effectiveEstimatedMinutes;

  const categories = route.categoryIds.length ? route.categoryIds : route.categoryId ? [route.categoryId] : [];
  if (categories.length) {
    const taskCategory = effectiveCategoryId || UNCATEGORIZED_FILTER;
    if (!categories.includes(taskCategory)) return false;
  }
  if (route.goalId && task.goalId !== route.goalId) return false;
  const priorities = route.priorities.length ? route.priorities : route.priority ? [route.priority] : [];
  if (priorities.length && (!effectivePriority || !priorities.includes(effectivePriority))) return false;
  if (route.tags.length) {
    const taskTags = new Set((task.tags ?? []).map((tag) => tag.trim().toLocaleLowerCase()).filter(Boolean));
    if (!route.tags.some((tag) => taskTags.has(tag.trim().toLocaleLowerCase()))) return false;
  }
  if (route.schedule) {
    const unscheduled = isUnscheduledTask(task);
    if (route.schedule === 'unscheduled' && !unscheduled) return false;
    if (route.schedule === 'scheduled' && unscheduled) return false;
    if (route.schedule === 'timed' && (unscheduled || !task.scheduledTime)) return false;
    if (route.schedule === 'untimed' && (unscheduled || Boolean(task.scheduledTime))) return false;
  }
  if (route.repeat) {
    // Subtasks follow their parent task's repeat schedule when resolving repeat filters.
    const repeating = isActivelyRepeatingTask(task, tasksById);
    if (route.repeat === 'repeating' && !repeating) return false;
    if (route.repeat === 'non_repeating' && repeating) return false;
  }
  if (route.due) {
    const effectiveToday = todayId || toLocalDateId(new Date());
    const due = task.dueDate;
    if (route.due === 'has_due' && !due) return false;
    if (route.due === 'no_due' && Boolean(due)) return false;
    if (route.due === 'overdue' && (!due || due >= effectiveToday)) return false;
    if (route.due === 'due_today' && due !== effectiveToday) return false;
    if (route.due === 'due_upcoming' && (!due || due <= effectiveToday)) return false;
  }
  if (route.duration) {
    const mins = effectiveEstimate;
    if (route.duration === 'quick' && !(mins > 0 && mins <= 15)) return false;
    if (route.duration === 'medium' && !(mins > 15 && mins <= 45)) return false;
    if (route.duration === 'deep' && !(mins > 45)) return false;
    if (route.duration === 'unestimated' && mins > 0) return false;
  }
  if (route.estimateMin !== null || route.estimateMax !== null) {
    const est = effectiveEstimate > 0 ? effectiveEstimate : null;
    if (route.estimateMin !== null) {
      if (route.estimateMin > 0) {
        if (est === null || est < route.estimateMin) return false;
      }
    }
    if (route.estimateMax !== null) {
      if (route.estimateMin === 0) {
        if ((est ?? 0) > route.estimateMax) return false;
      } else if (est === null || est <= 0 || est > route.estimateMax) {
        return false;
      }
    }
  }
  if (route.search.trim()) {
    const query = parsedQuery ?? parseTaskSearchQuery(route.search);
    return matchesSmartTaskSearch(task, query, searchIndex, {
      todayId,
      ...searchContext,
    });
  }
  return matchesTaskSearch(task, searchIndex, terms);
}

export type TaskListEntry =
  | { kind: 'saved'; task: SegmentTask }
  | { kind: 'projected'; task: SegmentTask };

export interface TaskListSection {
  id: string;
  title: string;
  entries: TaskListEntry[];
  collapsible?: boolean;
}

export interface TaskStatusOverlay {
  entry: TaskListEntry;
  section: Omit<TaskListSection, 'entries'>;
  index: number;
}

export function placeTaskStatusOverlays(
  sections: ReturnType<typeof limitTaskListSections>,
  overlays: ReadonlyMap<string, TaskStatusOverlay>,
  collapsed: ReadonlySet<string>,
) {
  if (!overlays.size) return sections;
  const output = sections.map((section) => ({
    ...section, entries: section.entries.filter(({ task }) => !overlays.has(task.id)),
  }));
  // Day sections follow status order and Upcoming sections follow date order.
  const sectionOrder = (id: string) => isOneOf(statuses, id) ? String(statuses.indexOf(id)) : id;
  for (const overlay of [...overlays.values()].sort((a, b) => a.index - b.index)) {
    if (collapsed.has(overlay.section.id)) continue;
    let section = output.find(({ id }) => id === overlay.section.id);
    if (!section) {
      section = { ...overlay.section, total: 0, entries: [] };
      const next = output.findIndex(({ id }) => sectionOrder(id) > sectionOrder(overlay.section.id));
      output.splice(next < 0 ? output.length : next, 0, section);
    }
    section.entries.splice(overlay.index, 0, overlay.entry);
    section.total = Math.max(section.total, section.entries.length);
  }
  return output;
}

interface TaskListInput {
  route: TaskListRoute;
  todayId: string;
  savedTasks: readonly SegmentTask[];
  savedIds: ReadonlySet<string>;
  dayTasks: readonly SegmentTask[];
  dateWindow: readonly string[];
  searchIndex: ReadonlyMap<string, string>;
  prioritizeTopTasksOnTop?: boolean;
  topPrioritiesByDate?: ReadonlyMap<string, readonly string[]>;
  recordedMinutesByTaskId?: ReadonlyMap<string, number>;
  categoryNameById?: ReadonlyMap<string, string>;
  childSearchTextByParentId?: ReadonlyMap<string, string>;
}

export function makeTaskListSections({
  route, todayId, savedTasks, savedIds, dayTasks, dateWindow, searchIndex,
  topPrioritiesByDate, recordedMinutesByTaskId, categoryNameById, childSearchTextByParentId,
}: TaskListInput): TaskListSection[] {
  if (route.view === 'recurring' || route.view === 'grid') return [];
  const terms = route.search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const parsedQuery = route.search.trim() ? parseTaskSearchQuery(route.search) : undefined;
  const allView = route.view === 'all';
  const source = allView || route.scope === 'all' || route.view === 'history' || route.view === 'overdue'
    ? savedTasks : dayTasks;
  const sourceById = new Map(source.map((task) => [task.id, task]));
  const hierarchy = collectTaskHierarchy(source);
  const resolvedChildSearch = childSearchTextByParentId ?? hierarchy.childSearchTextByParentId;
  const searchContext: TaskSearchMatchContext = {
    todayId,
    topPrioritiesByDate,
    recordedMinutesByTaskId,
    categoryNameById,
    childSearchTextByParentId: resolvedChildSearch,
  };
  const eligible = source.filter((task) => {
    if (route.status && task.status !== route.status) return false;
    if (!matchesTaskListFilters(task, route, searchIndex, terms, todayId, searchContext, parsedQuery, sourceById, hierarchy.childrenByParentId)) return false;
    if (allView || route.scope === 'all') return true;
    if (route.view === 'overdue') return overdueTaskReason(task, todayId) !== null;
    if (route.view === 'history') return task.status === (route.status ?? 'finished');
    return route.status ? true : route.view === 'upcoming' ? task.status === 'pending' : task.status !== 'dropped';
  });
  const dirFactor = route.sortDir === 'desc' ? -1 : 1;
  const compareDefaultBase = (a: SegmentTask, b: SegmentTask): number => {
    if ((route.scope === 'view' && route.view === 'history' && route.sort !== 'date')
      || (allView && route.sort === 'default' && a.status !== 'pending' && b.status !== 'pending')) {
      const recency = taskTimestamp(b.completedAt ?? b.updatedAt ?? b.createdAt) - taskTimestamp(a.completedAt ?? a.updatedAt ?? a.createdAt);
      if (recency) return recency;
    }
    if (route.view === 'overdue' && route.scope === 'view' && route.sort === 'default') {
      const overdueDate = (task: SegmentTask) => task.dueDate && task.dueDate < todayId ? task.dueDate : task.dateId;
      const overdue = overdueDate(a).localeCompare(overdueDate(b));
      if (overdue) return overdue;
    }
    if (allView && route.sort === 'date') {
      const aUnscheduled = isUnscheduledTask(a);
      const bUnscheduled = isUnscheduledTask(b);
      if (aUnscheduled !== bUnscheduled) return aUnscheduled ? 1 : -1;
    }
    const aKey = isUnscheduledTask(a) ? 'inbox' : a.dateId;
    const bKey = isUnscheduledTask(b) ? 'inbox' : b.dateId;
    const date = aKey.localeCompare(bKey);
    if (date) return date;
    return compareTaskManualOrder(a, b);
  };
  const effectivePriorityOf = (task: SegmentTask): number | undefined => {
    const parent = task.parentTaskId ? sourceById.get(task.parentTaskId) : undefined;
    return parent && !parent.deletedAt && !parent.purged ? parent.priority : task.priority;
  };
  const effectiveEstimateOf = (task: SegmentTask): number | null => {
    const mins = computeEffectiveEstimateMinutes(
      task,
      !task.parentTaskId ? (hierarchy.childrenByParentId.get(task.id) ?? []) : [],
    ).effectiveEstimatedMinutes;
    return mins > 0 ? mins : null;
  };
  const ordered = [...eligible].sort((a, b) => {
    if (route.sort === 'priority') {
      const aPrio = effectivePriorityOf(a);
      const bPrio = effectivePriorityOf(b);
      const aHas = typeof aPrio === 'number' && aPrio >= 1 && aPrio <= 3;
      const bHas = typeof bPrio === 'number' && bPrio >= 1 && bPrio <= 3;
      if (aHas !== bHas) return aHas ? -1 : 1;
      if (aHas && bHas && aPrio !== bPrio) {
        return ((aPrio as number) - (bPrio as number)) * dirFactor;
      }
      return compareDefaultBase(a, b);
    }
    if (route.sort === 'title') {
      const title = titleSort.compare(a.title, b.title);
      if (title) return title * dirFactor;
      return compareDefaultBase(a, b);
    }
    if (route.sort === 'estimate') {
      const aEst = effectiveEstimateOf(a);
      const bEst = effectiveEstimateOf(b);
      if ((aEst !== null) !== (bEst !== null)) return aEst !== null ? -1 : 1;
      if (aEst !== null && bEst !== null && aEst !== bEst) {
        return (aEst - bEst) * dirFactor;
      }
      return compareDefaultBase(a, b);
    }
    if (route.sort === 'dueDate') {
      const aDue = a.dueDate?.trim() || null;
      const bDue = b.dueDate?.trim() || null;
      if ((aDue !== null) !== (bDue !== null)) return aDue !== null ? -1 : 1;
      if (aDue !== null && bDue !== null) {
        const cmp = aDue.localeCompare(bDue);
        if (cmp) return cmp * dirFactor;
      }
      return compareDefaultBase(a, b);
    }
    if (route.sort === 'createdAt') {
      const diff = taskTimestamp(a.createdAt) - taskTimestamp(b.createdAt);
      if (diff) return diff * dirFactor;
      return compareDefaultBase(a, b);
    }
    if (route.sort === 'date') {
      const aUnscheduled = isUnscheduledTask(a);
      const bUnscheduled = isUnscheduledTask(b);
      if (aUnscheduled !== bUnscheduled) return aUnscheduled ? 1 : -1;
      if (!aUnscheduled && !bUnscheduled) {
        const cmp = a.dateId.localeCompare(b.dateId);
        if (cmp) return cmp * dirFactor;
      }
      return compareTaskManualOrder(a, b);
    }
    return compareDefaultBase(a, b) * dirFactor;
  });
  const sectionBucketForTask = (task: SegmentTask): string => {
    if (allView) {
      if (route.status === 'finished' || (!route.status && task.status === 'finished')) return 'finished';
      if (route.status === 'dropped' || (!route.status && task.status === 'dropped')) return 'dropped';
      return isUnscheduledTask(task) ? 'unscheduled' : 'scheduled';
    }
    if (route.scope === 'all') return 'results';
    if (route.view === 'upcoming') return task.dateId;
    if (route.view === 'today' || route.view === 'day') return task.status;
    return route.view;
  };
  const visibleSectionBuckets = new Map<string, string>(
    ordered.map((task) => [task.id, sectionBucketForTask(task)]),
  );
  // Hide child tasks from the top-level list only when their parent is in the exact same section bucket,
  // preventing duplicate rows while keeping orphaned or differently-filtered children directly accessible.
  const visibleRoots = ordered.filter((task) => {
    if (!task.parentTaskId) return true;
    const parentBucket = visibleSectionBuckets.get(task.parentTaskId);
    return !parentBucket || parentBucket !== visibleSectionBuckets.get(task.id);
  });
  const entries: TaskListEntry[] = visibleRoots.map((task) => ({ kind: savedIds.has(task.id) ? 'saved' : 'projected', task }));
  if (allView) {
    if (route.status === 'finished') {
      const rows = entries.filter(({ task }) => task.status === 'finished');
      return rows.length ? [{ id: 'finished', title: 'Completed', entries: rows }] : [];
    }
    if (route.status === 'dropped') {
      const rows = entries.filter(({ task }) => task.status === 'dropped');
      return rows.length ? [{ id: 'dropped', title: 'Dropped', entries: rows }] : [];
    }
    const unscheduled = entries.filter(({ task }) => task.status === 'pending' && isUnscheduledTask(task));
    const scheduled = entries.filter(({ task }) => task.status === 'pending' && !isUnscheduledTask(task));
    const finished = route.status ? [] : entries.filter(({ task }) => task.status === 'finished');
    const dropped = route.status ? [] : entries.filter(({ task }) => task.status === 'dropped');
    return [
      { id: 'unscheduled', title: 'Unscheduled · Plan later', collapsible: true, entries: unscheduled },
      { id: 'scheduled', title: 'Scheduled', collapsible: true, entries: scheduled },
      { id: 'finished', title: 'Completed', collapsible: true, entries: finished },
      { id: 'dropped', title: 'Dropped', collapsible: true, entries: dropped },
    ].filter((section) => section.entries.length > 0);
  }
  if (route.scope === 'all') return [{ id: 'results', title: 'Search results', entries }];
  if (route.view === 'upcoming') {
    const byDate = new Map<string, TaskListEntry[]>();
    for (const entry of entries) {
      const rows = byDate.get(entry.task.dateId) ?? [];
      rows.push(entry);
      byDate.set(entry.task.dateId, rows);
    }
    return dateWindow.flatMap((date) => {
      const rows = byDate.get(date);
      return rows?.length ? [{ id: date, title: formatTaskDate(date, true), entries: rows }] : [];
    });
  }
  if (route.view === 'today' || route.view === 'day') {
    return [
      { id: 'pending', title: 'Pending', collapsible: true, entries: entries.filter(({ task }) => task.status === 'pending') },
      { id: 'finished', title: 'Completed', collapsible: true, entries: entries.filter(({ task }) => task.status === 'finished') },
      { id: 'dropped', title: 'Dropped', collapsible: true, entries: entries.filter(({ task }) => task.status === 'dropped') },
    ].filter((section) => section.entries.length > 0);
  }
  const title = route.view === 'overdue' ? 'Overdue' : route.status === 'dropped' ? 'Dropped' : 'Completed';
  return [{ id: route.view, title, entries }].filter((section) => section.entries.length > 0);
}

export function limitTaskListSections(sections: readonly TaskListSection[], count: number, collapsed: ReadonlySet<string>, offset = 0) {
  let remaining = count;
  let skip = offset;
  return sections.map((section) => {
    if (collapsed.has(section.id)) return { ...section, entries: [], total: section.entries.length };
    const entries = section.entries.slice(skip, skip + remaining);
    skip = Math.max(0, skip - section.entries.length);
    remaining -= entries.length;
    return { ...section, entries, total: section.entries.length };
  });
}

export function visibleTaskSelection(selected: ReadonlySet<string>, visible: ReadonlySet<string>): Set<string> {
  return new Set([...selected].filter((id) => visible.has(id)));
}
