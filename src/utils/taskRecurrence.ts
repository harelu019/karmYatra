import type { RecurrenceFieldChange, RecurrenceRuleChange, SegmentTask, TaskRecurrence } from '../types/tasks';
import { toLocalDateId } from './localDate';

const millisecondsPerDay = 86_400_000;
const dateIdPattern = /^\d{4}-\d{2}-\d{2}$/;
const weekdayRule = [1, 2, 3, 4, 5];

function calendarNumber(dateId: string): number {
  if (!dateIdPattern.test(dateId)) return NaN;
  const time = Date.parse(`${dateId}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === dateId
    ? time / millisecondsPerDay
    : NaN;
}

function calendarDateId(day: number): string | undefined {
  const time = new Date(day * millisecondsPerDay);
  if (!Number.isFinite(time.getTime())) return undefined;
  const dateId = time.toISOString().slice(0, 10);
  return dateIdPattern.test(dateId) ? dateId : undefined;
}

function allowedWeekdays(rule: TaskRecurrence): number[] {
  return rule.type === 'weekdays' ? weekdayRule : [...new Set(rule.daysOfWeek ?? [])].filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
}

function weekday(day: number): number {
  // The UTC epoch is a Thursday. The normalized remainder also works before 1970.
  return ((day + 4) % 7 + 7) % 7;
}

function intervalDays(rule: TaskRecurrence): number {
  return Math.max(1, Math.floor(rule.intervalDays || 1));
}

export function getNextRecurrenceDate(baseDate: string, rule: TaskRecurrence): string {
  const base = calendarNumber(baseDate);
  const next = nextRuleDay(base, base + 1, rule) ?? base + 1;
  return calendarDateId(next) ?? baseDate;
}

/** Check whether a zero-based occurrence exceeds either of the rule's limits. */
export function isRecurrenceEnded(dateId: string, rule: TaskRecurrence, occurrenceIndex: number): boolean {
  return Boolean(rule.endsOnDate && dateId > rule.endsOnDate)
    || (typeof rule.endsAfterOccurrences === 'number' && rule.endsAfterOccurrences > 0 && occurrenceIndex >= rule.endsAfterOccurrences);
}

export function isDateMatchingRecurrence(target: string, rule: TaskRecurrence, anchor: string): boolean {
  if (target === anchor && (rule.type === 'weekdays' || rule.type === 'specific_days')) {
    return allowedWeekdays(rule).includes(weekday(calendarNumber(target)));
  }
  return recurrenceIndex(anchor, target, rule) >= 0;
}

/** Stable identity makes retries or two tabs completing the same occurrence idempotent. */
export function getRecurrenceOccurrenceId(seriesId: string, dateId: string): string {
  if (!seriesId) throw new Error('Invalid recurring task series ID');
  if (!Number.isFinite(calendarNumber(dateId))) throw new Error('Invalid recurring task date');
  return `rec_${encodeURIComponent(seriesId)}_${dateId}`;
}

/** Parses a deterministic occurrence ID (`rec_<seriesId>_<dateId>`) back into its source series and date slot. */
export function parseRecurrenceOccurrenceId(taskId: string): { seriesId: string; dateId: string } | undefined {
  if (!taskId.startsWith('rec_') || taskId.at(-11) !== '_') return undefined;
  const dateId = taskId.slice(-10);
  if (!Number.isFinite(calendarNumber(dateId))) return undefined;
  try {
    const seriesId = decodeURIComponent(taskId.slice(4, -11));
    if (seriesId && !seriesId.includes('/') && getRecurrenceOccurrenceId(seriesId, dateId) === taskId) {
      return { seriesId, dateId };
    }
  } catch {
    // Ignore malformed external IDs.
  }
  return undefined;
}

/** Deterministic ID linking a mirrored pending subtask occurrence to its parent occurrence and template child. */
export function getRecurrenceSubtaskId(parentOccurrenceId: string, templateChildId: string): string {
  if (!parentOccurrenceId || !templateChildId) throw new Error('Invalid recurring subtask ID');
  return `recsub_${encodeURIComponent(parentOccurrenceId)}_${encodeURIComponent(templateChildId)}`;
}

/**
 * Parses a deterministic occurrence subtask ID (`recsub_<parentOccurrenceId>_<templateChildId>`).
 * Because parentOccurrenceId can itself contain underscores, we check against the known `rec_`
 * date suffix first and fall back to scanning underscore boundaries safely.
 */
export function parseRecurrenceSubtaskId(
  taskId: string,
): { parentOccurrenceId: string; templateChildId: string } | undefined {
  if (!taskId.startsWith('recsub_')) return undefined;
  const rest = taskId.slice('recsub_'.length);
  // Most occurrence subtasks reference a `rec_<series>_<YYYY-MM-DD>` parent (URI-encoded without raw underscores after date).
  const recEncodedMatch = rest.match(/^(rec_.+?_\d{4}-\d{2}-\d{2})_(.+)$/);
  if (recEncodedMatch) {
    try {
      const parentOccurrenceId = decodeURIComponent(recEncodedMatch[1]);
      const templateChildId = decodeURIComponent(recEncodedMatch[2]);
      if (parentOccurrenceId && templateChildId && getRecurrenceSubtaskId(parentOccurrenceId, templateChildId) === taskId) {
        return { parentOccurrenceId, templateChildId };
      }
    } catch {
      // Fall through to general boundary check.
    }
  }
  const sep = rest.indexOf('_');
  if (sep > 0 && sep < rest.length - 1) {
    try {
      const parentOccurrenceId = decodeURIComponent(rest.slice(0, sep));
      const templateChildId = decodeURIComponent(rest.slice(sep + 1));
      if (parentOccurrenceId && templateChildId && getRecurrenceSubtaskId(parentOccurrenceId, templateChildId) === taskId) {
        return { parentOccurrenceId, templateChildId };
      }
    } catch {
      // Ignore malformed external IDs.
    }
  }
  return undefined;
}

/** Canonical ordering value for a repeating series template subtask. */
export function getTemplateSubtaskOrder(task: Pick<SegmentTask, 'templateOrder' | 'order'>): number {
  if (typeof task.templateOrder === 'number' && Number.isFinite(task.templateOrder)) return task.templateOrder;
  return typeof task.order === 'number' && Number.isFinite(task.order) ? task.order : 0;
}

/** True when a template subtask should appear on a repeating parent occurrence for `dateId`. */
export function isTemplateSubtaskActiveOnDate(
  child: Pick<SegmentTask, 'deletedAt' | 'purged' | 'status' | 'effectiveFromDate' | 'endedFromDate'>,
  dateId?: string,
): boolean {
  if (child.deletedAt || child.purged || child.status === 'dropped') return false;
  if (dateId) {
    if (child.effectiveFromDate && dateId < child.effectiveFromDate) return false;
    if (child.endedFromDate && dateId >= child.endedFromDate) return false;
  }
  return true;
}

/** Builds a clean pending child subtask mirroring a projected parent occurrence (never owns recurrence rules). */
export function createRecurringSubtaskOccurrence(
  childTemplate: SegmentTask,
  parentOccurrence: SegmentTask,
): SegmentTask {
  const {
    completedAt: _completedAt,
    completionDates: _completionDates,
    actualMinutes: _actualMinutes,
    attributedDayId: _attributedDayId,
    deletedAt: _deletedAt,
    purged: _purged,
    lastTaskMutationId: _lastMutation,
    updatedAt: _updatedAt,
    recurrence: _recurrence,
    recurrenceSeriesId: _seriesId,
    recurrenceRules: _rules,
    recurrenceFieldChanges: _fieldChanges,
    recurrenceFieldOverrides: _fieldOverrides,
    recurrenceException: _exception,
    recurrenceDateId: _dateId,
    recurrenceCarry: _carry,
    recurrencePurgedDates: _purgedDates,
    recurrenceSuppressedSubtaskIds: _suppressed,
    recurrenceSourceSubtaskId: _sourceSubtaskId,
    isTemplateSubtask: _isTemplate,
    effectiveFromDate: _effectiveFrom,
    endedFromDate: _endedFrom,
    templateOrder: _templateOrder,
    dueDate: _dueDate,
    categoryId: _cat,
    priority: _prio,
    estimateMode: _estMode,
    resolved: _resolved,
    segmentTemplateId: _segTemplate,
    subtasks: _legacySubtasks,
    ...template
  } = childTemplate;
  return {
    ...template,
    id: getRecurrenceSubtaskId(parentOccurrence.id, childTemplate.id),
    parentTaskId: parentOccurrence.id,
    recurrenceSourceSubtaskId: childTemplate.id,
    dateId: parentOccurrence.dateId,
    order: getTemplateSubtaskOrder(childTemplate),
    status: 'pending',
    isInbox: false,
    segmentId: '',
    segmentName: '',
  };
}

export const formatDateId = toLocalDateId;
export const getTaskSeriesId = (task: SegmentTask): string => task.recurrenceSeriesId || task.recurrence?.parentSeriesId || task.id;
export function getOccurrenceDate(task: Pick<SegmentTask, 'id' | 'dateId' | 'recurrenceDateId'>): string {
  if (task.recurrenceDateId) return task.recurrenceDateId;
  const suffix = task.id.slice(-10);
  return task.id.startsWith('rec_') && dateIdPattern.test(suffix) ? suffix : task.dateId;
}

/**
 * True when a task belongs to or retains metadata for a recurring series
 * (including ended rules or detached occurrences whose slot still matters for history).
 */
export function isPartOfRecurrenceSeries(
  task: Pick<SegmentTask, 'recurrence' | 'recurrenceSeriesId' | 'recurrenceRules'>,
): boolean {
  return Boolean(task.recurrence || task.recurrenceSeriesId || task.recurrenceRules?.length);
}

type RecurrenceLookupTask = Pick<
  SegmentTask,
  | 'id'
  | 'dateId'
  | 'isInbox'
  | 'status'
  | 'parentTaskId'
  | 'recurrence'
  | 'recurrenceSeriesId'
  | 'recurrenceRules'
  | 'recurrenceException'
  | 'recurrenceDateId'
>;

/**
 * Resolves a task's true active recurrence rule, preferring `recurrenceRules` over any
 * stale legacy `task.recurrence` field. Standing Inbox items retain `task.recurrence`
 * until anchored to a calendar start date, while detached Inbox copies stay non-repeating.
 * When `lookup` is provided, linked subtasks live-inherit their parent task's repeat rule.
 */
export function getEffectiveTaskRecurrence(
  task: RecurrenceLookupTask,
  lookup?: ReadonlyMap<string, RecurrenceLookupTask> | ((id: string) => RecurrenceLookupTask | undefined),
): TaskRecurrence | undefined {
  if (task.parentTaskId && lookup) {
    const parent = typeof lookup === 'function' ? lookup(task.parentTaskId) : lookup.get(task.parentTaskId);
    if (parent && parent.id !== task.id && !parent.parentTaskId) {
      return getEffectiveTaskRecurrence(parent);
    }
  }
  if (task.isInbox || task.dateId === 'inbox') {
    // Standing unscheduled repeat items retain their rule until anchored to a calendar start date.
    return task.recurrence ?? undefined;
  }
  if (task.recurrenceException) return task.recurrence ?? undefined;
  if (task.recurrenceRules) {
    const sorted = task.recurrenceRules
      .filter((item) => Number.isFinite(calendarNumber(item.fromDate)))
      .sort((a, b) => a.fromDate.localeCompare(b.fromDate));
    if (!sorted.length) return undefined;
    const slot = getOccurrenceDate(task);
    const slotRule = sorted[effectiveRuleIndex(sorted, slot)];
    if (!slotRule?.rule) return undefined;
    // If a pending series root was ended from a cutover date on or before its current dateId, treat it as stopped.
    if (task.status === 'pending' && task.dateId && Number.isFinite(calendarNumber(task.dateId))) {
      const currentRule = sorted[effectiveRuleIndex(sorted, task.dateId)];
      if (currentRule && currentRule.rule === null && currentRule.fromDate <= task.dateId) return undefined;
    }
    return {
      ...slotRule.rule,
      parentSeriesId: task.recurrenceSeriesId ?? task.recurrence?.parentSeriesId ?? task.id,
    };
  }
  return task.recurrence ?? undefined;
}

/** Canonical UI and behavioral predicate: true only while this task (or its parent) actively repeats. */
export function isActivelyRepeatingTask(
  task: RecurrenceLookupTask,
  lookup?: ReadonlyMap<string, RecurrenceLookupTask> | ((id: string) => RecurrenceLookupTask | undefined),
): boolean {
  return Boolean(getEffectiveTaskRecurrence(task, lookup));
}

/** The first occurrence is the anchor, including when it falls outside the selected weekdays. */
export function recurrenceIndex(anchor: string, target: string, rule: TaskRecurrence): number {
  const start = calendarNumber(anchor);
  const days = calendarNumber(target) - start;
  if (days < 0 || !Number.isFinite(days)) return -1;
  if (days === 0) return 0;
  if (rule.type === 'daily') return days;
  if (rule.type === 'interval') {
    const interval = intervalDays(rule);
    return days % interval === 0 ? days / interval : -1;
  }
  const allowed = allowedWeekdays(rule);
  if (!allowed.includes(weekday(start + days))) return -1;
  let count = Math.floor(days / 7) * allowed.length;
  for (let offset = 1; offset <= days % 7; offset++) {
    if (allowed.includes(weekday(start + offset))) count++;
  }
  return count;
}

/** Find the next matching day without visiting the dates between two occurrences. */
function nextRuleDay(anchor: number, from: number, rule: TaskRecurrence): number | undefined {
  if (from <= anchor) return anchor;
  if (rule.type === 'daily') return from;
  if (rule.type === 'interval') return anchor + Math.ceil((from - anchor) / intervalDays(rule)) * intervalDays(rule);
  const day = weekday(from);
  const offsets = allowedWeekdays(rule).map((allowed) => (allowed - day + 7) % 7);
  return offsets.length ? from + Math.min(...offsets) : undefined;
}

function effectiveRuleIndex(rules: RecurrenceRuleChange[], dateId: string): number {
  let start = 0;
  let end = rules.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (rules[middle].fromDate <= dateId) start = middle + 1;
    else end = middle;
  }
  return start - 1;
}

function seriesRules(root: SegmentTask): RecurrenceRuleChange[] {
  const anchor = getOccurrenceDate(root);
  return [...(root.recurrenceRules ?? (root.recurrence ? [{ fromDate: anchor, rule: root.recurrence }] : []))]
    .filter((item) => Number.isFinite(calendarNumber(item.fromDate)))
    .sort((a, b) => a.fromDate.localeCompare(b.fromDate));
}

export function replaceRecurringSeriesRules(
  root: SegmentTask,
  rule: TaskRecurrence | null,
  effectiveDate: string | 'series',
  todayId: string,
): RecurrenceRuleChange[] {
  const anchorDate = effectiveDate === 'series' ? getOccurrenceDate(root) : effectiveDate;
  // Keep the original policy for elapsed slots, including pending tasks it had canceled.
  const fromDate = anchorDate < todayId ? todayId : anchorDate;
  const prior = seriesRules(root).filter((change) => change.fromDate < fromDate);
  const normalized = rule
    ? Object.fromEntries(Object.entries(rule).filter(([key, value]) => key !== 'parentSeriesId' && value !== undefined)) as TaskRecurrence
    : null;
  return [...prior, {
    fromDate, rule: normalized, preserveBeforeDate: todayId,
    ...(fromDate !== anchorDate ? { anchorDate } : {}),
  }];
}

interface SeriesPolicy {
  id: string;
  root: SegmentTask;
  anchor: string;
  rules: RecurrenceRuleChange[];
  items: SegmentTask[];
  occupied: Set<string>;
  movedDates: Set<string>;
  pendingByDate: Map<string, SegmentTask[]>;
  pendingDates: string[];
}

interface RecurrenceSnapshot {
  byDate: Map<string, SegmentTask[]>;
  byTaskId: Map<string, SeriesPolicy>;
  series: Map<string, SeriesPolicy>;
  childrenByParent: Map<string, SegmentTask[]>;
  taskIds: Set<string>;
  projections: Map<string, SegmentTask[]>;
  summaries?: { todayId: string; rows: RecurringSeriesSummary[] };
}

const snapshots = new WeakMap<SegmentTask[], RecurrenceSnapshot>();

function append<Key, Value>(map: Map<Key, Value[]>, key: Key, value: Value) {
  const existing = map.get(key);
  if (existing) existing.push(value);
  else map.set(key, [value]);
}

function isMoved(task: SegmentTask): boolean {
  return task.dateId !== getOccurrenceDate(task);
}

function comparePending(a: SegmentTask, b: SegmentTask): number {
  // A deliberate move takes the destination slot. Preserve any completed or dropped history.
  return Number(isMoved(b)) - Number(isMoved(a))
    || Number(Boolean(b.recurrenceException)) - Number(Boolean(a.recurrenceException))
    || a.id.localeCompare(b.id);
}

function getSnapshot(tasks: SegmentTask[]): RecurrenceSnapshot {
  const cached = snapshots.get(tasks);
  if (cached) return cached;
  const byDate = new Map<string, SegmentTask[]>();
  const byTaskId = new Map<string, SeriesPolicy>();
  const groups = new Map<string, SegmentTask[]>();
  const series = new Map<string, SeriesPolicy>();
  const childrenByParent = new Map<string, SegmentTask[]>();
  const taskIds = new Set<string>();
  const detachedSlotsBySeries = new Map<string, Set<string>>();
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  for (const task of tasks) {
    taskIds.add(task.id);
    append(byDate, task.dateId, task);
    if (task.parentTaskId) {
      // A saved occurrence nested under a parent still occupies its original series date slot even after recurrence fields are stripped.
      const occurrenceKey = parseRecurrenceOccurrenceId(task.id);
      if (occurrenceKey) {
        let slots = detachedSlotsBySeries.get(occurrenceKey.seriesId);
        if (!slots) {
          slots = new Set<string>();
          detachedSlotsBySeries.set(occurrenceKey.seriesId, slots);
        }
        slots.add(occurrenceKey.dateId);
      }
      if (!task.deletedAt && !task.purged && !task.id.startsWith('recsub_')) {
        append(childrenByParent, task.parentTaskId, task);
      }
    }
    if (task.isInbox || task.parentTaskId || (!task.recurrence && !task.recurrenceSeriesId && !task.recurrenceRules)
        || !Number.isFinite(calendarNumber(task.dateId))) continue;
    append(groups, getTaskSeriesId(task), task);
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => {
      const orderDiff = getTemplateSubtaskOrder(a) - getTemplateSubtaskOrder(b);
      if (orderDiff !== 0) return orderDiff;
      const aCreated = typeof a.createdAt === 'string' ? a.createdAt : '';
      const bCreated = typeof b.createdAt === 'string' ? b.createdAt : '';
      return aCreated.localeCompare(bCreated) || a.id.localeCompare(b.id);
    });
  }
  for (const [id, items] of groups) {
    // Older snapshots can lack the explicit series record. Use the earliest identifiable slot.
    items.sort((a, b) => getOccurrenceDate(a).localeCompare(getOccurrenceDate(b)) || a.id.localeCompare(b.id));
    const savedRoot = tasksById.get(id);
    // If the original series root itself was deliberately nested under a parent task, stop projecting future top-level ghosts.
    if (savedRoot?.parentTaskId) continue;
    if (savedRoot && !items.includes(savedRoot)) items.unshift(savedRoot);
    const root = savedRoot ?? items[0];
    const ruleSource = root.recurrence || root.recurrenceRules ? root
      : items.find((task) => !task.recurrenceException && (task.recurrence || task.recurrenceRules)) ?? root;
    const pendingByDate = new Map<string, SegmentTask[]>();
    const occupied = new Set<string>(root.recurrencePurgedDates ?? []);
    for (const detachedDate of detachedSlotsBySeries.get(id) ?? []) {
      occupied.add(detachedDate);
    }
    const movedDates = new Set<string>();
    for (const task of items) {
      occupied.add(getOccurrenceDate(task));
      // A replacement reserves its destination, including after finishing, dropping, or trashing the replacement.
      // A carry that keeps both reserves only its original occurrence date.
      if (isMoved(task) && task.recurrenceCarry !== 'keep') {
        occupied.add(task.dateId);
        movedDates.add(task.dateId);
      }
      if (task.status === 'pending' && !task.deletedAt && !task.purged) append(pendingByDate, task.dateId, task);
    }
    for (const pending of pendingByDate.values()) pending.sort(comparePending);
    const policy = {
      id, root, anchor: getOccurrenceDate(root), rules: seriesRules(ruleSource), items, occupied, movedDates,
      pendingByDate, pendingDates: [...pendingByDate.keys()].sort(),
    };
    series.set(id, policy);
    for (const task of items) byTaskId.set(task.id, policy);
  }
  const snapshot: RecurrenceSnapshot = { byDate, byTaskId, series, childrenByParent, taskIds, projections: new Map() };
  snapshots.set(tasks, snapshot);
  return snapshot;
}

function effectiveChange(policy: SeriesPolicy, dateId: string): RecurrenceRuleChange | undefined {
  return policy.rules[effectiveRuleIndex(policy.rules, dateId)];
}

function matchesRule(change: RecurrenceRuleChange | undefined, dateId: string): boolean {
  if (!change?.rule) return false;
  const index = recurrenceIndex(change.anchorDate ?? change.fromDate, dateId, change.rule);
  return index >= 0 && !isRecurrenceEnded(dateId, change.rule, index);
}

function savedPendingTask(task: SegmentTask, policy: SeriesPolicy, todayId: string): SegmentTask | undefined {
  if (task.purged) return undefined;
  const slot = getOccurrenceDate(task);
  const change = effectiveChange(policy, slot);
  if (!change || !policy.root.recurrenceRules || task.dateId < (change.preserveBeforeDate ?? todayId)
      || task.recurrenceException || isMoved(task)) {
    // Scrub stale copied recurrence if an ended rule applies and this is not a standalone exception rule.
    if (change?.rule === null && !task.recurrenceException && task.recurrence) {
      return { ...task, recurrence: undefined };
    }
    return task;
  }
  if (slot !== (change.anchorDate ?? change.fromDate) && !matchesRule(change, slot)) return undefined;
  return { ...task, recurrence: change.rule ? { ...change.rule, parentSeriesId: policy.id } : undefined };
}

function pendingOnDate(policy: SeriesPolicy, dateId: string, todayId: string): SegmentTask[] {
  const pending: SegmentTask[] = [];
  let includedRegularOrLegacy = false;
  for (const task of policy.pendingByDate.get(dateId) ?? []) {
    if (policy.movedDates.has(dateId) && !isMoved(task)) continue;
    const carried = isMoved(task) && task.recurrenceCarry !== undefined;
    if (!carried && includedRegularOrLegacy) continue;
    const visible = savedPendingTask(task, policy, todayId);
    if (visible) {
      pending.push(visible);
      if (!carried) includedRegularOrLegacy = true;
    }
  }
  return pending;
}

export function applyRecurrenceFieldChanges(root: SegmentTask, dateId: string): SegmentTask {
  const changes = root.recurrenceFieldChanges;
  if (!changes?.length) return root;
  const applicable = changes
    .filter((item) => item.fromDate <= dateId)
    .sort((a, b) => a.fromDate.localeCompare(b.fromDate));
  if (!applicable.length) return root;
  const next: Record<string, unknown> = { ...root };
  for (const item of applicable) {
    for (const [key, value] of Object.entries(item.fields)) {
      if (value === null || value === undefined) delete next[key];
      else next[key] = value;
    }
  }
  return next as unknown as SegmentTask;
}

export function getRecurringDeadline(root: SegmentTask, dateId: string, inherited: SegmentTask): SegmentTask['dueDate'] {
  if (!inherited.dueDate) return undefined;
  const latest = root.recurrenceFieldChanges?.reduce<RecurrenceFieldChange | undefined>((previous, entry) =>
    entry.fromDate <= dateId && (!previous || entry.fromDate >= previous.fromDate) && 'dueDate' in entry.fields
      ? entry : previous, undefined);
  return latest?.deadlineIsAbsolute ? inherited.dueDate : dateId;
}

export function stripRecurrenceFieldChanges(
  changes: RecurrenceFieldChange[] | undefined,
  keys: readonly string[],
  fromDateInclusive?: string,
): RecurrenceFieldChange[] | undefined {
  if (!changes?.length || !keys.length) return changes;
  const removeSet = new Set(keys);
  const next: RecurrenceFieldChange[] = [];
  for (const entry of changes) {
    if (fromDateInclusive !== undefined && entry.fromDate < fromDateInclusive) {
      next.push(entry);
      continue;
    }
    const filtered = Object.fromEntries(Object.entries(entry.fields).filter(([key]) => !removeSet.has(key)));
    if (Object.keys(filtered).length > 0) {
      next.push({ fromDate: entry.fromDate, fields: filtered, ...('dueDate' in filtered && entry.deadlineIsAbsolute ? { deadlineIsAbsolute: true } : {}) });
    }
  }
  return next.length ? next.sort((a, b) => a.fromDate.localeCompare(b.fromDate)) : undefined;
}

export function mergeRecurrenceFieldChanges(
  changes: RecurrenceFieldChange[] | undefined,
  fromDate: string,
  patch: Record<string, unknown>,
): RecurrenceFieldChange[] {
  const entries = Object.entries(patch);
  if (!entries.length) return changes ?? [];
  const normalizedFields = Object.fromEntries(entries.map(([key, value]) => [key, value === undefined ? null : value]));
  const base = stripRecurrenceFieldChanges(changes, entries.map(([key]) => key), fromDate) ?? [];
  const deadline = 'dueDate' in patch ? { deadlineIsAbsolute: true } : {};
  const existing = base.find((item) => item.fromDate === fromDate);
  if (existing) {
    return base.map((item) => item.fromDate === fromDate
      ? { ...item, ...deadline, fields: { ...item.fields, ...normalizedFields } }
      : item);
  }
  return [...base, { fromDate, ...deadline, fields: normalizedFields }].sort((a, b) => a.fromDate.localeCompare(b.fromDate));
}

export function captureBaselineFieldChanges(
  root: SegmentTask,
  fromDate: string,
  keys: readonly string[],
): RecurrenceFieldChange[] | undefined {
  const existing = root.recurrenceFieldChanges ?? [];
  const toCapture: Record<string, unknown> = {};
  for (const key of keys) {
    const hasPriorRule = existing.some((entry) => entry.fromDate <= fromDate && Object.prototype.hasOwnProperty.call(entry.fields, key));
    if (hasPriorRule) continue;
    const current = (root as unknown as Record<string, unknown>)[key];
    toCapture[key] = current === undefined ? null : current;
  }
  if (!Object.keys(toCapture).length) return existing.length ? existing : undefined;
  const currentAtDate = existing.find((entry) => entry.fromDate === fromDate);
  if (currentAtDate) {
    return existing.map((entry) => entry.fromDate === fromDate
      ? { ...entry, fields: { ...toCapture, ...entry.fields } }
      : entry);
  }
  return [...existing, { fromDate, fields: toCapture }].sort((a, b) => a.fromDate.localeCompare(b.fromDate));
}

function projectOnDate(policy: SeriesPolicy, dateId: string): SegmentTask | undefined {
  if (policy.root.purged || policy.occupied.has(dateId)) return undefined;
  const change = effectiveChange(policy, dateId);
  if (!change?.rule || !matchesRule(change, dateId)) return undefined;
  const template = applyRecurrenceFieldChanges(policy.root, dateId);
  return createRecurringOccurrence({ ...template, recurrence: change.rule }, policy.id, dateId,
    getRecurringDeadline(policy.root, dateId, template));
}

/** Mirrors active series template subtasks onto a parent occurrence without overriding saved or suppressed children. */
function appendMirroredTemplateSubtasks(
  parentOccurrence: SegmentTask,
  templateChildren: readonly SegmentTask[],
  effectiveDateId: string,
  snapshot: RecurrenceSnapshot,
  result: SegmentTask[],
  emittedIds: Set<string>,
) {
  if (!templateChildren.length) return;
  const suppressed = new Set(parentOccurrence.recurrenceSuppressedSubtaskIds ?? []);
  const parentIsSaved = snapshot.taskIds.has(parentOccurrence.id);
  const hasCustomSavedChildren = parentIsSaved && (snapshot.childrenByParent.get(parentOccurrence.id)?.length ?? 0) > 0;
  for (const child of templateChildren) {
    // Legacy series children lacking isTemplateSubtask yield to a saved occurrence's own subtasks.
    if (!child.isTemplateSubtask && hasCustomSavedChildren) continue;
    if (!isTemplateSubtaskActiveOnDate(child, effectiveDateId)) continue;
    if (suppressed.has(child.id)) continue;
    const mirroredId = getRecurrenceSubtaskId(parentOccurrence.id, child.id);
    if (snapshot.taskIds.has(mirroredId) || emittedIds.has(mirroredId)) continue;
    emittedIds.add(mirroredId);
    result.push(createRecurringSubtaskOccurrence(child, parentOccurrence));
  }
}

/** Returns ordered direct template subtasks owned by a repeating series (optionally filtered to those active on `dateId`). */
export function getSeriesTemplateSubtasks(
  tasks: SegmentTask[],
  seriesId: string,
  dateId?: string,
): SegmentTask[] {
  const children = getSnapshot(tasks).childrenByParent.get(seriesId) ?? [];
  return children.filter((child) => isTemplateSubtaskActiveOnDate(child, dateId));
}

/** Indexed once per task snapshot; browsing never writes future documents. */
export function projectRecurringTasks(tasks: SegmentTask[], dateIds: string[], todayId: string, includePreviews = true): SegmentTask[] {
  const snapshot = getSnapshot(tasks);
  const dates = [...new Set(dateIds)];
  const key = `${includePreviews}:${todayId}:${dates.join(',')}`;
  const cached = snapshot.projections.get(key);
  if (cached) return cached;
  const result: SegmentTask[] = [];
  const emittedSubtaskIds = new Set<string>();
  for (const dateId of dates) {
    const pending = new Map<string, Map<string, SegmentTask>>();
    const canceledParentIds = new Set<string>();
    const savedPendingOccurrences: Array<{ parent: SegmentTask; seriesId: string; slotDate: string }> = [];
    for (const task of snapshot.byDate.get(dateId) ?? []) {
      if (task.deletedAt) continue;
      // Avoid emitting saved occurrence subtasks whose parent occurrence was canceled by a rule change.
      if (task.parentTaskId && canceledParentIds.has(task.parentTaskId)) continue;
      const policy = snapshot.byTaskId.get(task.id);
      if (!policy || task.status !== 'pending') {
        result.push(task);
        continue;
      }
      if (!pending.has(policy.id)) pending.set(policy.id, new Map(pendingOnDate(policy, dateId, todayId).map(item => [item.id, item])));
      const visible = pending.get(policy.id)?.get(task.id);
      if (visible) {
        result.push(visible);
        // Saved non-root pending occurrences (`rec_*`) also mirror newly added/updated template subtasks.
        if (visible.id !== policy.id && includePreviews && dateId >= todayId) {
          savedPendingOccurrences.push({ parent: visible, seriesId: policy.id, slotDate: getOccurrenceDate(visible) });
        }
      } else {
        canceledParentIds.add(task.id);
      }
    }
    if (!includePreviews || dateId < todayId || !Number.isFinite(calendarNumber(dateId))) continue;
    for (const { parent, seriesId, slotDate } of savedPendingOccurrences) {
      const templateChildren = snapshot.childrenByParent.get(seriesId) ?? [];
      appendMirroredTemplateSubtasks(parent, templateChildren, slotDate, snapshot, result, emittedSubtaskIds);
    }
    for (const policy of snapshot.series.values()) {
      const preview = projectOnDate(policy, dateId);
      // Never emit a projected preview that shadows or duplicates an already saved task document with the same ID.
      if (!preview || snapshot.taskIds.has(preview.id)) continue;
      result.push(preview);
      // Mirror active template subtasks onto each projected occurrence so repeating routines carry their steps.
      const templateChildren = snapshot.childrenByParent.get(policy.id) ?? [];
      appendMirroredTemplateSubtasks(preview, templateChildren, dateId, snapshot, result, emittedSubtaskIds);
    }
  }
  if (snapshot.projections.size >= 24) {
    const oldest = snapshot.projections.keys().next().value;
    if (oldest !== undefined) snapshot.projections.delete(oldest);
  }
  snapshot.projections.set(key, result);
  return result;
}

function nextProjectedDate(policy: SeriesPolicy, fromDate: string): string | undefined {
  const from = calendarNumber(fromDate);
  if (!Number.isFinite(from)) return undefined;
  const startIndex = Math.max(0, effectiveRuleIndex(policy.rules, fromDate));
  for (let index = startIndex; index < policy.rules.length; index++) {
    const change = policy.rules[index];
    if (!change.rule) continue;
    const start = calendarNumber(change.fromDate);
    const anchor = calendarNumber(change.anchorDate ?? change.fromDate);
    const end = policy.rules[index + 1]?.fromDate;
    let candidate = nextRuleDay(anchor, Math.max(start, from), change.rule);
    while (candidate !== undefined) {
      const dateId = calendarDateId(candidate);
      if (!dateId || (end && dateId >= end) || !matchesRule(change, dateId)) break;
      if (!policy.occupied.has(dateId)) return dateId;
      // Each iteration consumes a saved original slot or destination. Empty years are a single jump.
      candidate = nextRuleDay(anchor, candidate + 1, change.rule);
    }
  }
}

function lowerBound(dates: string[], from: string): number {
  let start = 0;
  let end = dates.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (dates[middle] < from) start = middle + 1;
    else end = middle;
  }
  return start;
}

function nextInSeries(policy: SeriesPolicy, fromDate: string, todayId: string, scheduledOnly = false): SegmentTask | undefined {
  const projectedDate = nextProjectedDate(policy, fromDate < todayId ? todayId : fromDate);
  for (let index = lowerBound(policy.pendingDates, fromDate); index < policy.pendingDates.length; index++) {
    const dateId = policy.pendingDates[index];
    if (projectedDate && dateId > projectedDate) break;
    for (const pending of pendingOnDate(policy, dateId, todayId)) {
      const slot = getOccurrenceDate(pending);
      if (!scheduledOnly || matchesRule(effectiveChange(policy, slot), slot)) return pending;
    }
  }
  return projectedDate ? projectOnDate(policy, projectedDate) : undefined;
}

export function getNextRecurringOccurrence(tasks: SegmentTask[], seriesId: string, fromDateInclusive: string, todayId: string): SegmentTask | undefined {
  const policy = getSnapshot(tasks).series.get(seriesId);
  return policy ? nextInSeries(policy, fromDateInclusive, todayId) : undefined;
}

export interface RecurringSeriesOccurrence {
  task: SegmentTask;
  projected: boolean;
}

export interface RecurringSeriesSummary {
  id: string;
  root: SegmentTask;
  anchor: string;
  rule: TaskRecurrence | null;
  next?: RecurringSeriesOccurrence;
  ended: boolean;
  endedOn?: string;
  canEdit: boolean;
}

function describeOccurrence(task: SegmentTask, policy: SeriesPolicy): RecurringSeriesOccurrence {
  return { task, projected: !policy.occupied.has(getOccurrenceDate(task)) };
}

function lastRecurringRule(rules: RecurrenceRuleChange[]): TaskRecurrence | null {
  for (let index = rules.length - 1; index >= 0; index--) {
    if (rules[index].rule) return rules[index].rule;
  }
  return null;
}

export function getRecurringSeriesSummaries(tasks: SegmentTask[], todayId: string): RecurringSeriesSummary[] {
  const snapshot = getSnapshot(tasks);
  if (snapshot.summaries?.todayId === todayId) return snapshot.summaries.rows;
  const rows = Array.from(snapshot.series.values()).filter(policy => !policy.root.purged).map(policy => {
    const next = nextInSeries(policy, todayId, todayId);
    const nextSlot = next && getOccurrenceDate(next);
    const nextRule = nextSlot ? effectiveChange(policy, nextSlot) : undefined;
    const scheduled = nextSlot && matchesRule(nextRule, nextSlot) ? next : nextInSeries(policy, todayId, todayId, true);
    const effective = effectiveChange(policy, todayId);
    const scheduledRule = scheduled && effectiveChange(policy, getOccurrenceDate(scheduled))?.rule;
    const lastChange = policy.rules[policy.rules.length - 1];
    return {
      id: policy.id,
      root: policy.root,
      anchor: policy.anchor,
      rule: scheduledRule ?? effective?.rule ?? lastRecurringRule(policy.rules),
      next: next && describeOccurrence(next, policy),
      ended: !scheduled,
      endedOn: !scheduled && lastChange?.rule === null ? lastChange.fromDate : undefined,
      canEdit: policy.root.id === policy.id && Number.isFinite(calendarNumber(policy.anchor)),
    };
  });
  rows.sort((a, b) => Number(a.ended) - Number(b.ended)
    || (a.next?.task.dateId ?? '9999-12-31').localeCompare(b.next?.task.dateId ?? '9999-12-31')
    || a.root.title.localeCompare(b.root.title)
    || a.id.localeCompare(b.id));
  snapshot.summaries = { todayId, rows };
  return rows;
}

/**
 * Returns non-trashed root Inbox tasks that carry a standing repeat rule.
 * These are kept out of calendar projections and overdue counts until assigned a start date.
 */
export function getUnscheduledRepeatingTasks(tasks: SegmentTask[]): SegmentTask[] {
  return tasks
    .filter((task) => (
      !task.deletedAt
      && !task.purged
      && !task.parentTaskId
      && (task.isInbox || !task.dateId || task.dateId === 'inbox')
      && Boolean(getEffectiveTaskRecurrence(task))
    ))
    .sort((a, b) => (
      Number(a.status === 'finished') - Number(b.status === 'finished')
      || (a.order ?? 0) - (b.order ?? 0)
      || a.title.localeCompare(b.title)
    ));
}

function seriesPreview(policy: SeriesPolicy, todayId: string, limit: number): RecurringSeriesOccurrence[] {
  const preview: RecurringSeriesOccurrence[] = [];
  const count = Math.min(30, limit);
  let from: string | undefined = todayId;
  while (preview.length < count && from) {
    const next = nextInSeries(policy, from, todayId);
    if (!next) break;
    const onDate = pendingOnDate(policy, next.dateId, todayId);
    const projected = projectOnDate(policy, next.dateId);
    if (projected) onDate.push(projected);
    preview.push(...onDate.slice(0, count - preview.length).map(task => describeOccurrence(task, policy)));
    from = calendarDateId(calendarNumber(next.dateId) + 1);
  }
  return preview;
}

export function getRecurringSeriesPreview(tasks: SegmentTask[], seriesId: string, todayId: string, limit = 5): RecurringSeriesOccurrence[] {
  const policy = getSnapshot(tasks).series.get(seriesId);
  return policy ? seriesPreview(policy, todayId, limit) : [];
}

export interface RecurringSeriesHistoryItem {
  task: SegmentTask;
  state: 'pending' | 'completed' | 'dropped' | 'trashed' | 'canceled' | 'overlapping';
  moved: boolean;
}

export function getRecurringSeriesHistory(tasks: SegmentTask[], seriesId: string, todayId: string): RecurringSeriesHistoryItem[] {
  const policy = getSnapshot(tasks).series.get(seriesId);
  if (!policy) return [];
  return policy.items.filter(task => !task.purged).map((task): RecurringSeriesHistoryItem => {
    let state: RecurringSeriesHistoryItem['state'] = 'pending';
    if (task.deletedAt) state = 'trashed';
    else if (task.status === 'finished') state = 'completed';
    else if (task.status === 'dropped') state = 'dropped';
    else if (!savedPendingTask(task, policy, todayId)) state = 'canceled';
    else if (!pendingOnDate(policy, task.dateId, todayId).some(pending => pending.id === task.id)) state = 'overlapping';
    return { task, state, moved: isMoved(task) };
  }).sort((a, b) => b.task.dateId.localeCompare(a.task.dateId) || a.task.id.localeCompare(b.task.id));
}

export function previewRecurringSeriesChange(
  tasks: SegmentTask[],
  seriesId: string,
  rule: TaskRecurrence | null,
  effectiveDate: string | 'series',
  todayId: string,
) {
  const policy = getSnapshot(tasks).series.get(seriesId);
  if (!policy) return undefined;
  const rules = replaceRecurringSeriesRules(policy.root, rule, effectiveDate, todayId);
  const updated = { ...policy, root: { ...policy.root, recurrenceRules: rules }, rules };
  let hidden = 0;
  let restored = 0;
  for (const dateId of policy.pendingDates) {
    if (dateId < todayId) continue;
    const before = new Set(pendingOnDate(policy, dateId, todayId).map(task => task.id));
    const after = new Set(pendingOnDate(updated, dateId, todayId).map(task => task.id));
    hidden += [...before].filter(id => !after.has(id)).length;
    restored += [...after].filter(id => !before.has(id)).length;
  }
  return { hidden, restored, upcoming: seriesPreview(updated, todayId, 3) };
}

export function createRecurringOccurrence(source: SegmentTask, seriesId: string, dateId: string, dueDate = source.dueDate ? dateId : undefined): SegmentTask {
  const {
    completedAt: _completedAt, completionDates: _completionDates, actualMinutes: _actualMinutes,
    attributedDayId: _attributedDayId, deletedAt: _deletedAt, lastTaskMutationId: _lastTaskMutationId,
    dueDate: _sourceDeadline, segmentTemplateId: _segmentTemplateId, recurrenceRules: _recurrenceRules,
    recurrenceFieldChanges: _recurrenceFieldChanges, recurrenceFieldOverrides: _recurrenceFieldOverrides,
    recurrenceException: _recurrenceException, recurrenceCarry: _recurrenceCarry, updatedAt: _updatedAt,
    resolved: _resolved, subtasks: _legacySubtasks, ...template
  } = source;
  return {
    ...template, id: getRecurrenceOccurrenceId(seriesId, dateId), dateId, recurrenceDateId: dateId,
    recurrenceSeriesId: seriesId, status: 'pending', isInbox: false,
    // A segment belongs to a particular day. A template can resolve a new day's segment.
    segmentId: '', segmentName: '',
    ...(source.linkedTemplateId ? { resolved: false } : {}),
    recurrence: { ...source.recurrence!, parentSeriesId: seriesId },
    ...(dueDate ? { dueDate } : {}),
  };
}

/** Generates a human-friendly label for the recurrence rule. */
export function getRecurrenceLabel(recurrence?: TaskRecurrence | null): string {
  if (!recurrence) return 'Never';
  let base: string;
  switch (recurrence.type) {
    case 'daily':
      base = 'Repeats daily';
      break;
    case 'weekdays':
      base = 'Repeats weekdays (Mon–Fri)';
      break;
    case 'specific_days': {
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const days = allowedWeekdays(recurrence).map((day) => dayNames[day]).join(', ');
      base = days ? `Repeats on ${days}` : 'Repeats on selected days';
      break;
    }
    case 'interval':
      base = `Repeats every ${intervalDays(recurrence)} days`;
      break;
    default:
      base = 'Recurring';
  }

  if (recurrence.endsOnDate) {
    base += ` until ${recurrence.endsOnDate}`;
  } else if (recurrence.endsAfterOccurrences) {
    base += ` (${recurrence.endsAfterOccurrences} times)`;
  }
  return base;
}

export interface MissingOccurrencePlan {
  occurrenceId: string;
  seriesId: string;
  sourceTask: SegmentTask;
  dateId: string;
}

/** Identify missing activity-day instances while preserving pending tasks from earlier days. */
export function findMissingRecurringOccurrencesForToday(allTasks: SegmentTask[], todayId: string): MissingOccurrencePlan[] {
  const existingIds = new Set(allTasks.map((task) => task.id));
  return projectRecurringTasks(allTasks, [todayId], todayId)
    .filter((task) => task.recurrence && !existingIds.has(task.id))
    .map((task) => ({
      occurrenceId: task.id,
      seriesId: task.recurrence!.parentSeriesId!,
      sourceTask: task,
      dateId: todayId,
    }));
}
