import type { SegmentTask, TaskPriority, TaskStatus } from '@/types/tasks';
import { parseLocalDateId, toLocalDateId } from './localDate';

const views = ['today', 'day', 'upcoming', 'overdue', 'recurring', 'history', 'grid'] as const;
const sorts = ['default', 'date', 'priority', 'title'] as const;
const statuses = ['pending', 'finished', 'dropped'] as const;
export const TASK_LIST_WINDOW = 14;
export const TASK_LIST_PAGE_SIZE = 80;
export const TASK_SELECTION_LIMIT = 450;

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

export interface TaskListRoute {
  view: typeof views[number];
  date: string;
  start: string;
  taskId: string;
  search: string;
  scope: 'view' | 'all';
  categoryId: string;
  goalId: string;
  priority: TaskPriority | null;
  status: TaskStatus | null;
  sort: typeof sorts[number];
}

function isOneOf<T extends string>(values: readonly T[], value: string): value is T {
  return values.some((item) => item === value);
}

export function parseTaskListRoute(search: string): TaskListRoute {
  const params = new URLSearchParams(search);
  const read = (key: string) => params.get(key) ?? '';
  const date = parseLocalDateId(read('date')) ? read('date') : '';
  const start = parseLocalDateId(read('start')) ? read('start') : '';
  const view = read('view');
  const sort = read('sort');
  const status = read('status');
  const priority = Number(read('priority'));
  const query = read('search').slice(0, 200);
  const goalId = read('goalId');
  // Old goal/search links were workspace-wide. Explicit scope takes precedence.
  const scope = params.has('scope') ? (read('scope') === 'all' ? 'all' : 'view')
    : query || goalId ? 'all' : 'view';
  const activeView = date && (!view || view === 'day') ? 'day'
    : isOneOf(views, view) && view !== 'day' ? view : 'today';
  const eligibleStatus = isOneOf(statuses, status) && (scope === 'all'
    || activeView !== 'overdue' && (activeView !== 'history' || status !== 'pending'));
  return {
    view: activeView,
    date, start, taskId: read('taskId'), search: query, scope,
    categoryId: read('categoryId'), goalId,
    priority: priority === 1 || priority === 2 || priority === 3 ? priority : null,
    status: eligibleStatus ? status : null,
    sort: isOneOf(sorts, sort) ? sort : 'default',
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
  if (route.categoryId) query.set('categoryId', route.categoryId);
  if (route.scope === 'all' || route.search || route.goalId) query.set('scope', route.scope);
  if (route.priority) query.set('priority', String(route.priority));
  if (route.status) query.set('status', route.status);
  if (route.sort !== 'default') query.set('sort', route.sort);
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
): boolean {
  if (route.categoryId && task.categoryId !== route.categoryId) return false;
  if (route.goalId && task.goalId !== route.goalId) return false;
  if (route.priority && task.priority !== route.priority) return false;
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
}

export function makeTaskListSections({ route, todayId, savedTasks, savedIds, dayTasks, dateWindow, searchIndex }: TaskListInput): TaskListSection[] {
  if (route.view === 'recurring' || route.view === 'grid') return [];
  const terms = route.search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const source = route.scope === 'all' || route.view === 'history' || route.view === 'overdue'
    ? savedTasks : dayTasks;
  const eligible = source.filter((task) => {
    if (route.status && task.status !== route.status) return false;
    if (!matchesTaskListFilters(task, route, searchIndex, terms)) return false;
    if (route.scope === 'all') return true;
    if (route.view === 'overdue') return overdueTaskReason(task, todayId) !== null;
    if (route.view === 'history') return task.status === (route.status ?? 'finished');
    return route.status ? true : route.view === 'upcoming' ? task.status === 'pending' : task.status !== 'dropped';
  });
  const ordered = [...eligible].sort((a, b) => {
    if (route.sort === 'priority') {
      const priority = (a.priority ?? 4) - (b.priority ?? 4);
      if (priority) return priority;
    }
    if (route.sort === 'title') {
      const title = titleSort.compare(a.title, b.title);
      if (title) return title;
    }
    if (route.scope === 'view' && route.view === 'history' && route.sort !== 'date') {
      const recency = taskTimestamp(b.completedAt ?? b.updatedAt ?? b.createdAt) - taskTimestamp(a.completedAt ?? a.updatedAt ?? a.createdAt);
      if (recency) return recency;
    }
    if (route.view === 'overdue' && route.scope === 'view' && route.sort === 'default') {
      const overdueDate = (task: SegmentTask) => task.dueDate && task.dueDate < todayId ? task.dueDate : task.dateId;
      const overdue = overdueDate(a).localeCompare(overdueDate(b));
      if (overdue) return overdue;
    }
    const date = a.dateId.localeCompare(b.dateId);
    if (date) return date;
    return compareTaskManualOrder(a, b);
  });
  const entries: TaskListEntry[] = ordered.map((task) => ({ kind: savedIds.has(task.id) ? 'saved' : 'projected', task }));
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
