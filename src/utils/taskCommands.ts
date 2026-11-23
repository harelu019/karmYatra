import type { Firestore, SetOptions } from 'firebase/firestore';
import { deleteField, doc, getDocFromCache, runTransaction, writeBatch, type ApplicationTransaction } from '../lib/dataStore';
import { LOCAL_WORKSPACE_UID } from '../lib/storage/localDatabase';
import { localCache } from '../lib/localCache';
import { getFirestoreNetworkPaused, isTransientNetworkError } from '../lib/firebaseNetwork';
import type { HabitTemplates, TimeSegment } from '../types/habits';
import type { RecurrenceEditScope, SegmentTask, TaskEditScope, TaskRecurrence, TaskStatus } from '../types/tasks';
import { parseLocalDateId } from './localDate';
import { shiftTaskDate } from './taskLists';
import { assertTaskDate, assertTaskWriteLimit, normalizeRecurrenceRule, taskEditFields, taskMoveFields, taskStatusFields, type BulkTaskEdits, type TaskPatch } from './taskCommandRules';
import {
  applyRecurrenceFieldChanges,
  captureBaselineFieldChanges,
  getNextRecurringOccurrence,
  getOccurrenceDate,
  getRecurringDeadline,
  getRecurrenceOccurrenceId,
  getTaskSeriesId,
  mergeRecurrenceFieldChanges,
  projectRecurringTasks,
  replaceRecurringSeriesRules,
  stripRecurrenceFieldChanges,
} from './taskRecurrence';
import {
  assertTaskUndoAllowed,
  makeTaskUndo,
  taskUndoPatch,
  taskValuesEqual,
  type TaskUndoAction,
  type TaskUndoChange,
} from './taskRecovery';

export interface TaskCommandContext {
  database: Firestore;
  workspaceUid: string;
  todayId: string;
  getStoredTasks: () => SegmentTask[];
  isCurrentWorkspace: () => boolean;
}

interface TaskRecord {
  task: SegmentTask;
  saved: boolean;
}

interface TaskCommandOptions {
  skipUnavailable?: boolean;
  allowTrashed?: boolean;
  spawnNext?: boolean;
  queuePatch?: TaskPatch;
  captureOccurrenceEdits?: boolean;
  requireSaved?: boolean;
  writeRelated?: (transaction: ApplicationTransaction) => void;
}

function taskRef({ database, workspaceUid }: TaskCommandContext, taskId: string) {
  if (!taskId || taskId.includes('/')) throw new Error('This task is no longer available.');
  return doc(database, 'users', workspaceUid, 'segmentTasks', taskId);
}

function assertWorkspace(context: TaskCommandContext) {
  if (!context.workspaceUid) throw new Error('Sign in to save this task.');
  if (!context.isCurrentWorkspace()) throw new Error('Your workspace changed. Return to it to retry this action.');
}

function cloudOffline(context: TaskCommandContext) {
  return (
    context.workspaceUid !== LOCAL_WORKSPACE_UID
    && ((typeof navigator !== 'undefined' && navigator.onLine === false) || getFirestoreNetworkPaused())
  );
}

function makeOfflineSnapshot(ref: any, data: Record<string, unknown> | undefined) {
  return {
    id: ref.id,
    ref,
    exists: () => data !== undefined,
    data: () => data,
    get: (field: string) => field.split('.').reduce<any>((acc, key) => acc?.[key], data),
    metadata: { fromCache: true, hasPendingWrites: false, isEqual: () => false },
  };
}

async function offlineCloudTransaction<T>(
  context: TaskCommandContext,
  operation: (transaction: ApplicationTransaction) => Promise<T>,
): Promise<T> {
  assertWorkspace(context);
  const { database, workspaceUid } = context;
  const knownTasks = new Map(context.getStoredTasks().map((task) => [task.id, task]));
  const batch = writeBatch(database);
  let writing = false;
  let hasWrites = false;

  const validate = (ref: any) => {
    if (!ref.path.startsWith(`users/${workspaceUid}/`)) {
      throw new Error('Transaction belongs to another workspace');
    }
  };

  const transaction: ApplicationTransaction = {
    async get(ref) {
      validate(ref);
      if (writing) throw new Error('Transaction reads must precede writes');
      const taskPrefix = `users/${workspaceUid}/segmentTasks/`;
      if (ref.path.startsWith(taskPrefix)) {
        const taskId = ref.path.slice(taskPrefix.length);
        const stored = knownTasks.get(taskId);
        if (stored) return makeOfflineSnapshot(ref, taskData(stored)) as any;
        try {
          return await getDocFromCache(ref);
        } catch {
          return makeOfflineSnapshot(ref, undefined) as any;
        }
      }
      const habitsPrefix = `users/${workspaceUid}/dailyHabits/`;
      if (ref.path.startsWith(habitsPrefix)) {
        const dateId = ref.path.slice(habitsPrefix.length);
        const cachedDay = localCache.get<Record<string, unknown>>(workspaceUid, `habits:${dateId}:daily`);
        if (cachedDay) return makeOfflineSnapshot(ref, cachedDay) as any;
      }
      if (ref.path === `users/${workspaceUid}/habitTemplates/main`) {
        const cachedTemplates = localCache.get<Record<string, unknown>>(workspaceUid, 'habitTemplates');
        if (cachedTemplates) return makeOfflineSnapshot(ref, cachedTemplates) as any;
      }
      try {
        return await getDocFromCache(ref);
      } catch {
        return makeOfflineSnapshot(ref, undefined) as any;
      }
    },
    set(ref, data, setOptions?: SetOptions) {
      validate(ref);
      writing = true;
      hasWrites = true;
      batch.set(ref, data, setOptions ?? { merge: true });
      return transaction as any;
    },
    update(ref, ...args: unknown[]) {
      validate(ref);
      writing = true;
      hasWrites = true;
      (batch.update as (...values: any[]) => unknown)(ref, ...args);
      return transaction as any;
    },
    delete(ref) {
      validate(ref);
      writing = true;
      hasWrites = true;
      batch.delete(ref);
      return transaction as any;
    },
  };

  const result = await operation(transaction);
  assertWorkspace(context);
  if (hasWrites) await batch.commit();
  return result;
}

async function taskTransaction<T>(
  context: TaskCommandContext,
  operation: (transaction: ApplicationTransaction) => Promise<T>,
): Promise<T> {
  assertWorkspace(context);
  if (cloudOffline(context)) {
    return offlineCloudTransaction(context, operation);
  }
  try {
    return await runTransaction(context.database, async (transaction) => {
      assertWorkspace(context);
      return operation(transaction);
    }, { workspaceUid: context.workspaceUid });
  } catch (error) {
    if (context.workspaceUid !== LOCAL_WORKSPACE_UID && (cloudOffline(context) || isTransientNetworkError(error))) {
      return offlineCloudTransaction(context, operation);
    }
    throw error;
  }
}

export function getProjectedTaskKey(taskId: string): { seriesId: string; dateId: string } | undefined {
  if (!taskId.startsWith('rec_') || taskId.at(-11) !== '_') return;
  const dateId = taskId.slice(-10);
  if (!parseLocalDateId(dateId)) return;
  try {
    const seriesId = decodeURIComponent(taskId.slice(4, -11));
    if (seriesId && !seriesId.includes('/') && getRecurrenceOccurrenceId(seriesId, dateId) === taskId) {
      return { seriesId, dateId };
    }
  } catch {
    // A malformed external link has no projected target.
  }
}

function createTaskReader(context: TaskCommandContext, transaction: ApplicationTransaction) {
  const cached = context.getStoredTasks();
  const known = new Set(cached.map((task) => task.id));
  const series = new Map<string, SegmentTask[]>();
  for (const task of cached) {
    if (!isRepeating(task)) continue;
    const id = getTaskSeriesId(task);
    const group = series.get(id);
    if (group) group.push(task);
    else series.set(id, [task]);
  }
  const reads = new Map<string, Promise<SegmentTask | undefined>>();
  function read(taskId: string) {
    let pending = reads.get(taskId);
    if (!pending) {
      pending = transaction.get(taskRef(context, taskId)).then((snapshot) =>
        snapshot.exists() ? { ...snapshot.data(), id: taskId } as SegmentTask : undefined);
      reads.set(taskId, pending);
    }
    return pending;
  }
  async function resolve(taskId: string): Promise<TaskRecord | undefined> {
    const saved = await read(taskId);
    if (known.has(taskId)) return saved && { task: saved, saved: true };
    if (saved?.deletedAt) return { task: saved, saved: true };
    const key = getProjectedTaskKey(taskId);
    if (!key) return saved && { task: saved, saved: true };
    const root = await read(key.seriesId);
    if (!root) return saved && { task: saved, saved: true };
    const candidates = (series.get(key.seriesId) ?? []).filter((item) => item.id !== key.seriesId && item.id !== taskId);
    candidates.push(root);
    if (saved) candidates.push(saved);
    const canonical = projectRecurringTasks(candidates, [key.dateId], context.todayId)
      .find((item) => item.id === taskId);
    if (!canonical) return;
    return { task: saved ?? canonical, saved: Boolean(saved) };
  }
  return { cached, read, resolve };
}

function taskData(task: SegmentTask) {
  const { id, ...data } = task;
  return data;
}

function applyPatch(task: SegmentTask, patch: TaskPatch): SegmentTask {
  return Object.fromEntries(Object.entries({ ...task, ...patch }).filter(([, value]) => value !== undefined)) as unknown as SegmentTask;
}

function updatePatch(patch: TaskPatch): Record<string, unknown> {
  return Object.fromEntries(Object.entries(patch).map(([field, value]) =>
    [field, value === undefined ? deleteField() : value]));
}

function changedFields(task: SegmentTask, patch: TaskPatch): TaskPatch {
  return Object.fromEntries(Object.entries(patch).filter(([field, value]) =>
    !taskValuesEqual(task[field as keyof SegmentTask], value))) as TaskPatch;
}

export function assertExpectedTaskFields(task: SegmentTask, expected?: Partial<SegmentTask>) {
  if (!expected) return;
  const conflict = Object.entries(expected).some(([key, value]) =>
    !taskValuesEqual(task[key as keyof SegmentTask] ?? undefined, value ?? undefined));
  if (conflict) throw new Error('This field was changed elsewhere. Review the latest value and retry.');
}

function saveTaskChanges(
  context: TaskCommandContext,
  transaction: ApplicationTransaction,
  records: Map<string, TaskRecord>,
  patches: Map<string, TaskPatch>,
  now: string,
): TaskUndoChange[] {
  const changes: TaskUndoChange[] = [];
  for (const [id, patch] of patches) {
    const record = records.get(id);
    if (!record) throw new Error('A selected task is no longer available.');
    const mutationId = crypto.randomUUID();
    const payload: TaskPatch = { ...patch, updatedAt: now, lastTaskMutationId: mutationId };
    const ref = taskRef(context, id);
    const after = applyPatch(record.task, payload);
    changes.push(makeTaskUndo(record.task, payload, mutationId, after));
    if (record.saved) transaction.update(ref, updatePatch(payload));
    else transaction.set(ref, { ...taskData(after), createdAt: now });
  }
  return changes;
}

async function findNextTasks(
  context: TaskCommandContext,
  reader: ReturnType<typeof createTaskReader>,
  records: Map<string, TaskRecord>,
  patches: Map<string, TaskPatch>,
) {
  const finished = [...patches].flatMap(([id, patch]) => {
    const task = records.get(id)?.task;
    return patch.status === 'finished' && task && (task.recurrence || task.recurrenceSeriesId || task.recurrenceRules)
      ? [task] : [];
  });
  if (!finished.length) return [];
  const seriesIds = [...new Set(finished.map(getTaskSeriesId))];
  const roots = await Promise.all(seriesIds.map(reader.read));
  const currentSeries = new Set(roots.flatMap((root) => root ? [root.id] : []));
  const current = new Map(reader.cached.map((task) => [task.id, task]));
  for (const root of roots) if (root) current.set(root.id, root);
  for (const [id, patch] of patches) current.set(id, applyPatch(records.get(id)!.task, patch));
  const fresh = [...current.values()];
  const next = new Map<string, SegmentTask>();
  for (const task of finished) {
    const seriesId = getTaskSeriesId(task);
    if (!currentSeries.has(seriesId)) continue;
    const fromDate = shiftTaskDate(getOccurrenceDate(task), 1);
    if (!fromDate) continue;
    const candidate = getNextRecurringOccurrence(fresh, seriesId,
      fromDate > context.todayId ? fromDate : context.todayId, context.todayId);
    if (candidate && !current.has(candidate.id)) next.set(candidate.id, candidate);
  }
  const existing = await Promise.all([...next.keys()].map(reader.read));
  for (const task of existing) if (task) next.delete(task.id);
  return [...next.values()];
}

export async function commitTaskChanges(
  context: TaskCommandContext,
  ids: readonly string[],
  label: string,
  prepare: (tasks: SegmentTask[], now: string, transaction: ApplicationTransaction) => Map<string, TaskPatch> | Promise<Map<string, TaskPatch>>,
  options: TaskCommandOptions = {},
): Promise<TaskUndoAction> {
  const action: TaskUndoAction = { uid: context.workspaceUid, label, changes: [] };
  const taskIds = [...new Set(ids)];
  if (!taskIds.length && !options.writeRelated) return action;
  assertWorkspace(context);
  if (!options.skipUnavailable) assertTaskWriteLimit(taskIds.length);
  const now = new Date().toISOString();

  return taskTransaction(context, async (transaction) => {
    const reader = createTaskReader(context, transaction);
    const found = await Promise.all(taskIds.map(reader.resolve));
    const records = new Map<string, TaskRecord>();
    found.forEach((record, index) => {
      if (record && (!options.requireSaved || record.saved) && (!record.task.deletedAt || options.allowTrashed)) records.set(taskIds[index], record);
      else if (!options.skipUnavailable) {
        throw new Error(record?.task.deletedAt
          ? 'Restore this task from Trash first.'
          : 'A selected task is no longer available. Refresh this view and try again.');
      }
    });
    const desired = await prepare([...records.values()].map(({ task }) => task), now, transaction);
    const patches = new Map<string, TaskPatch>();
    const prepared = await Promise.all([...desired].map(async ([id, patch]) => {
      const record = records.get(id);
      if (!record) throw new Error('A selected task is no longer available.');
      const changed = changedFields(record.task, patch);
      const seriesId = getTaskSeriesId(record.task);
      if (options.captureOccurrenceEdits && isRepeating(record.task)
        && occurrenceEditFields.some((field) => field in changed)) {
        Object.assign(changed, captureOccurrenceEdits(record.task, await reader.read(seriesId), changed));
      }
      return [id, changed] as const;
    }));
    for (const [id, patch] of prepared) if (Object.keys(patch).length) patches.set(id, patch);
    const next = options.spawnNext ? await findNextTasks(context, reader, records, patches) : [];
    assertTaskWriteLimit(patches.size + next.length);
    assertWorkspace(context);
    const changes = saveTaskChanges(context, transaction, records, patches, now);
    options.writeRelated?.(transaction);
    for (const task of next) transaction.set(taskRef(context, task.id), { ...taskData(task), createdAt: now });
    return { ...action, changes };
  });
}

export function commitTaskStatuses(
  context: TaskCommandContext,
  ids: readonly string[],
  status: TaskStatus,
  label: string,
): Promise<TaskUndoAction> {
  let queuePatch: TaskPatch | undefined;
  if (status !== 'finished' && cloudOffline(context)) {
    const known = new Map(context.getStoredTasks().map((task) => [task.id, task]));
    if (ids.every((id) => {
      const task = known.get(id);
      return task && !isRepeating(task);
    })) queuePatch = { status, completedAt: null };
  }
  // Recording a completion must read the latest history and checklist. A blind
  // queue write would lose newer completions or record the same intent twice.
  return commitTaskChanges(context, ids, label, (tasks, now) =>
    new Map(tasks.map((task) => [task.id, taskStatusFields(task, status, now)])),
  { queuePatch, spawnNext: status === 'finished' });
}

const isRepeating = (task: SegmentTask) => Boolean(task.recurrence || task.recurrenceSeriesId || task.recurrenceRules);

async function assertRecurringMovesAllowed(
  context: TaskCommandContext,
  transaction: ApplicationTransaction,
  tasks: SegmentTask[],
  dateId: string,
) {
  const moving = tasks.filter((task) => task.dateId !== dateId && task.status === 'pending' && isRepeating(task));
  if (!moving.length) return;
  const seriesIds = new Set(moving.map(getTaskSeriesId));
  if (seriesIds.size !== moving.length) {
    throw new Error('Move only one pending occurrence per series to the same day.');
  }
  const occupied = [...new Set([...context.getStoredTasks(), ...tasks].filter((task) =>
    task.dateId === dateId && getOccurrenceDate(task) !== dateId && seriesIds.has(getTaskSeriesId(task)))
    .map((task) => task.id))];
  const saved = await Promise.all(occupied.map((id) => transaction.get(taskRef(context, id))));
  if (saved.some((snapshot) => {
    const task = snapshot.data() as SegmentTask | undefined;
    return task?.dateId === dateId && task.status === 'pending' && !task.deletedAt;
  })) throw new Error('A moved occurrence from this series already uses that day.');
}

export async function getTaskMoveFields(
  context: TaskCommandContext,
  transaction: ApplicationTransaction,
  tasks: SegmentTask[],
  dateId: string,
  explicitSegment: boolean,
): Promise<Map<string, TaskPatch>> {
  const hasTemplateLink = !explicitSegment && tasks.some((task) => task.dateId !== dateId && task.linkedTemplateId);
  const { database, workspaceUid } = context;
  const [[day, templates]] = await Promise.all([
    hasTemplateLink ? Promise.all([
      transaction.get(doc(database, 'users', workspaceUid, 'dailyHabits', dateId)),
      transaction.get(doc(database, 'users', workspaceUid, 'habitTemplates', 'main')),
    ]) : [undefined, undefined],
    assertRecurringMovesAllowed(context, transaction, tasks, dateId),
  ]);
  const rawSegments = day?.data()?.segments;
  const segments: TimeSegment[] = Array.isArray(rawSegments)
    ? rawSegments.filter((item) => typeof item?.id === 'string' && typeof item?.name === 'string') : [];
  const data = templates?.data() as HabitTemplates | undefined;
  const allTemplates = [...(data?.segmentTemplates ?? []), ...(data?.dayTemplates ?? []).flatMap((day) => day.segments)];
  return new Map(tasks.map((task) => [task.id, taskMoveFields(task, dateId, segments, allTemplates, explicitSegment, dateId <= context.todayId)]));
}

export async function persistProjectedTask(context: TaskCommandContext, taskId: string): Promise<SegmentTask> {
  return taskTransaction(context, async (transaction) => {
    const record = await createTaskReader(context, transaction).resolve(taskId);
    if (!record || record.task.deletedAt) throw new Error('This occurrence is no longer available.');
    assertWorkspace(context);
    if (record.saved) return record.task;
    const task = { ...record.task, createdAt: new Date().toISOString() };
    transaction.set(taskRef(context, taskId), taskData(task));
    return task;
  });
}

export async function commitRecurringSeriesChange(
  context: TaskCommandContext,
  seriesId: string,
  rule: TaskRecurrence | null,
  effectiveDate: string | 'series',
  occurrence?: { taskId: string; scope: RecurrenceEditScope },
): Promise<TaskUndoAction> {
  const normalized = normalizeRecurrenceRule(rule);
  if (effectiveDate !== 'series') assertTaskDate(effectiveDate, 'effective date');
  const now = new Date().toISOString();
  return taskTransaction(context, async (transaction) => {
    const reader = createTaskReader(context, transaction);
    const { records, patches } = await planRecurringSeriesChange(reader, context.todayId, seriesId, normalized, effectiveDate, occurrence);
    for (const [id, patch] of patches) {
      const changed = changedFields(records.get(id)!.task, patch);
      if (Object.keys(changed).length) patches.set(id, changed);
      else patches.delete(id);
    }
    assertWorkspace(context);
    return {
      uid: context.workspaceUid, label: 'Repeat schedule updated',
      changes: saveTaskChanges(context, transaction, records, patches, now),
    };
  });
}

async function planRecurringSeriesChange(
  reader: ReturnType<typeof createTaskReader>,
  todayId: string,
  seriesId: string,
  normalized: TaskRecurrence | null,
  effectiveDate: string | 'series',
  occurrence?: { taskId: string; scope: RecurrenceEditScope },
) {
  const root = await reader.read(seriesId);
  if (!root || getTaskSeriesId(root) !== seriesId) throw new Error('This recurring series is no longer available.');
  if (!isRepeating(root) && !normalized) {
    return { records: new Map<string, TaskRecord>(), patches: new Map<string, TaskPatch>() };
  }
  const selected = occurrence?.taskId === seriesId ? { task: root, saved: true }
    : occurrence ? await reader.resolve(occurrence.taskId) : undefined;
  if (occurrence && (!selected || selected.task.deletedAt || getTaskSeriesId(selected.task) !== seriesId)) {
    throw new Error('This occurrence is no longer available.');
  }

  const anchor = getOccurrenceDate(root);
  assertTaskDate(anchor, 'series start date');
  const rootPatch: TaskPatch = { recurrenceSeriesId: seriesId };
  const records = new Map<string, TaskRecord>([[seriesId, { task: root, saved: true }]]);
  const patches = new Map<string, TaskPatch>([[seriesId, rootPatch]]);
  if (selected && occurrence?.scope === 'occurrence') {
    // Snapshot the canonical rule before changing a root occurrence's rule.
    rootPatch.recurrenceRules = root.recurrenceRules ?? (root.recurrence ? [{ fromDate: anchor, rule: root.recurrence }] : []);
    const selectedPatch: TaskPatch = {
      recurrenceSeriesId: seriesId, recurrenceException: true,
      recurrence: normalized ? { ...normalized, parentSeriesId: seriesId } : undefined,
    };
    records.set(selected.task.id, selected);
    patches.set(selected.task.id, { ...patches.get(selected.task.id), ...selectedPatch });
  } else {
    const date = selected && occurrence?.scope === 'future' ? getOccurrenceDate(selected.task) : effectiveDate;
    if (date !== 'series' && normalized && date < anchor) throw new Error('Choose an effective date on or after the series start.');
    rootPatch.recurrenceRules = replaceRecurringSeriesRules(root, normalized, date, todayId);
  }
  return { records, patches };
}

const occurrenceEditFields: readonly (keyof SegmentTask)[] = [
  'title', 'notes', 'estimatedMinutes', 'scheduledTime', 'dueDate', 'reminderEnabled',
  'reminderMinutesBefore', 'alertPolicy', 'priority', 'categoryId', 'goalId',
];

function occurrenceFieldOverrides(
  task: SegmentTask,
  root: SegmentTask | undefined,
  keys: readonly (keyof SegmentTask)[],
): (keyof SegmentTask)[] {
  if (task.recurrenceFieldOverrides) return task.recurrenceFieldOverrides;
  if (!task.recurrenceException || !root) return [];

  // Older records used a single flag for field overrides, moves, and schedule exceptions.
  const date = getOccurrenceDate(task);
  const template = applyRecurrenceFieldChanges(root, date);
  return [...new Set([...occurrenceEditFields, ...keys])].filter((key) => {
    const baseline = task.id !== root.id && key === 'dueDate' ? getRecurringDeadline(root, date, template) : template[key];
    return !taskValuesEqual(task[key], baseline);
  });
}

function captureOccurrenceEdits(task: SegmentTask, root: SegmentTask | undefined, patch: TaskPatch): TaskPatch {
  const fields = occurrenceEditFields.filter((key) => key in patch);
  if (!fields.length) return {};
  return {
    recurrenceFieldOverrides: [...new Set([...occurrenceFieldOverrides(task, root, fields), ...fields])],
    ...(task.id === root?.id ? { recurrenceFieldChanges: captureBaselineFieldChanges(root, getOccurrenceDate(root), fields) } : {}),
  };
}

export async function commitRecurringTaskEdits(
  context: TaskCommandContext,
  taskId: string,
  patch: TaskPatch,
  scope: TaskEditScope,
  expected?: Partial<SegmentTask>,
  label = 'Task updated',
): Promise<TaskUndoAction> {
  if (!Object.keys(patch).length) return { uid: context.workspaceUid, label, changes: [] };
  const now = new Date().toISOString();
  return taskTransaction(context, async (transaction) => {
    const reader = createTaskReader(context, transaction);
    const { records, patches } = await planRecurringTaskEdits(reader, context.todayId, taskId, patch, scope, expected);
    for (const [id, itemPatch] of patches) {
      const record = records.get(id)!;
      const changed = changedFields(record.task, itemPatch);
      if (Object.keys(changed).length) patches.set(id, changed);
      else if (record.saved) patches.delete(id);
      else if (scope === 'others' && id === taskId) patches.set(id, itemPatch);
      else patches.delete(id);
    }

    assertTaskWriteLimit(patches.size);
    assertWorkspace(context);
    return {
      uid: context.workspaceUid,
      label,
      changes: saveTaskChanges(context, transaction, records, patches, now),
    };
  });
}

async function planRecurringTaskEdits(
  reader: ReturnType<typeof createTaskReader>,
  todayId: string,
  taskId: string,
  patch: TaskPatch,
  scope: TaskEditScope,
  expected?: Partial<SegmentTask>,
  overwriteFuture = false,
) {
  const selected = await reader.resolve(taskId);
  if (!selected || selected.task.deletedAt) throw new Error('This occurrence is no longer available.');
  assertExpectedTaskFields(selected.task, expected);

  const seriesId = getTaskSeriesId(selected.task);
  const rootSaved = await reader.read(seriesId);
  const root = rootSaved && getTaskSeriesId(rootSaved) === seriesId ? rootSaved : undefined;
  if (!root && scope !== 'occurrence') throw new Error('The original repeat is unavailable. You can still edit this occurrence.');
  const keys = Object.keys(patch) as (keyof SegmentTask)[];
  const affectedFields = new Set(keys);
  const replaceInheritedFields = (series: SegmentTask, fromDate?: string) => {
    const changes = stripRecurrenceFieldChanges(series.recurrenceFieldChanges, keys, fromDate);
    return patch.dueDate
      ? mergeRecurrenceFieldChanges(changes, getOccurrenceDate(series), { dueDate: patch.dueDate })
      : changes;
  };

  const records = new Map<string, TaskRecord>([[selected.task.id, selected]]);
  if (root) records.set(seriesId, { task: root, saved: true });
  const patches = new Map<string, TaskPatch>();
  const updateOccurrence = (task: SegmentTask, preserveOverrides = false): TaskPatch => {
    const overrides = occurrenceFieldOverrides(task, root, keys);
    const fields = preserveOverrides
      ? Object.fromEntries(Object.entries(patch).filter(([key]) => !overrides.includes(key as keyof SegmentTask)))
      : patch;
    return {
      ...fields,
      recurrenceSeriesId: seriesId,
      ...(task.recurrenceException || task.recurrenceFieldOverrides
        ? { recurrenceFieldOverrides: preserveOverrides ? overrides : overrides.filter((key) => !affectedFields.has(key)) }
        : {}),
    };
  };

  if (scope === 'occurrence') {
    const localKeys = Object.keys(changedFields(selected.task, patch)) as (keyof SegmentTask)[];
    if (!localKeys.length) return { records, patches };
    const recurrenceFieldOverrides = [...new Set([...occurrenceFieldOverrides(selected.task, root, keys), ...localKeys])];
    if (root && selected.task.id === seriesId) {
      const anchor = getOccurrenceDate(root);
      patches.set(seriesId, {
        ...patch,
        recurrenceSeriesId: seriesId,
        recurrenceException: true,
        recurrenceFieldOverrides,
        recurrenceFieldChanges: captureBaselineFieldChanges(root, anchor, localKeys),
      });
    } else {
      patches.set(selected.task.id, {
        ...patch,
        recurrenceSeriesId: seriesId,
        recurrenceException: true,
        recurrenceFieldOverrides,
      });
    }
  } else {
    const candidateIds = new Set<string>(
      reader.cached
        .filter((item) => !item.deletedAt && getTaskSeriesId(item) === seriesId)
        .map((item) => item.id),
    );
    if (todayId) {
      try {
        candidateIds.add(getRecurrenceOccurrenceId(seriesId, todayId));
      } catch {
        // Ignore malformed date IDs.
      }
    }
    candidateIds.delete(selected.task.id);
    candidateIds.delete(seriesId);
    const loaded = await Promise.all([...candidateIds].map(async (id) => ({ id, task: await reader.read(id) })));
    for (const { id, task: member } of loaded) {
      if (member && !member.deletedAt && getTaskSeriesId(member) === seriesId) {
        records.set(id, { task: member, saved: true });
      }
    }

    if (scope === 'series') {
      if (root) {
        patches.set(seriesId, {
          ...updateOccurrence(root),
          recurrenceFieldChanges: replaceInheritedFields(root),
        });
      }
      for (const [id, record] of records) {
        if (id === seriesId) continue;
        if (id === selected.task.id && !record.saved && root) continue;
        patches.set(id, updateOccurrence(record.task));
      }
    } else if (scope === 'future') {
      const cutoff = getOccurrenceDate(selected.task);
      if (root && selected.task.id === seriesId) {
        const anchor = getOccurrenceDate(root);
        patches.set(seriesId, {
          ...updateOccurrence(root),
          recurrenceFieldChanges: replaceInheritedFields(root, anchor),
        });
      } else if (root) {
        patches.set(seriesId, {
          recurrenceSeriesId: seriesId,
          recurrenceFieldChanges: mergeRecurrenceFieldChanges(root.recurrenceFieldChanges, cutoff, patch as Record<string, unknown>),
        });
      }
      patches.set(selected.task.id, {
        ...(patches.get(selected.task.id) ?? {}),
        ...updateOccurrence(selected.task),
      });
      for (const [id, record] of records) {
        if (id === seriesId || id === selected.task.id) continue;
        const member = record.task;
        if (getOccurrenceDate(member) >= cutoff) {
          patches.set(id, updateOccurrence(member, !overwriteFuture));
        }
      }
    } else if (scope === 'others') {
      if (root && selected.task.id === seriesId) {
        const anchor = getOccurrenceDate(root);
        patches.set(seriesId, {
          recurrenceSeriesId: seriesId,
          recurrenceFieldChanges: mergeRecurrenceFieldChanges(root.recurrenceFieldChanges, anchor, patch as Record<string, unknown>),
        });
      } else {
        patches.set(selected.task.id, {
          recurrenceSeriesId: seriesId,
          recurrenceException: true,
          recurrenceFieldOverrides: [...new Set([...occurrenceFieldOverrides(selected.task, root, keys), ...keys])],
        });
        if (root) {
          patches.set(seriesId, {
            ...updateOccurrence(root),
            recurrenceFieldChanges: replaceInheritedFields(root),
          });
        }
      }
      for (const [id, record] of records) {
        if (id === seriesId || id === selected.task.id) continue;
        patches.set(id, updateOccurrence(record.task));
      }
    }
  }

  return { records, patches };
}

export async function commitBulkTaskEdits(
  context: TaskCommandContext,
  ids: readonly string[],
  edits: BulkTaskEdits,
  scope?: RecurrenceEditScope,
): Promise<TaskUndoAction> {
  const taskIds = [...new Set(ids)];
  const { dateId, recurrence, ...fields } = edits;
  const patch = taskEditFields(fields, false);
  const rule = recurrence === undefined ? undefined : normalizeRecurrenceRule(recurrence);
  const action: TaskUndoAction = { uid: context.workspaceUid, label: 'Bulk task edit', changes: [] };
  if (!taskIds.length) return action;
  if (dateId !== undefined) assertTaskDate(dateId);
  if (!dateId && rule === undefined && !Object.keys(patch).length) return action;
  if (edits.estimatedMinutes != null && (!Number.isSafeInteger(edits.estimatedMinutes) || edits.estimatedMinutes < 1)) {
    throw new Error('Enter a whole number of minutes greater than zero.');
  }
  assertTaskWriteLimit(taskIds.length);
  const now = new Date().toISOString();

  return taskTransaction(context, async (transaction) => {
    const reader = createTaskReader(context, transaction);
    const selected = await Promise.all(taskIds.map(async (id) => {
      const record = await reader.resolve(id);
      if (!record || record.task.deletedAt) throw new Error('A selected task is no longer available. Refresh this view and try again.');
      return record;
    }));
    const records = new Map(selected.map((record) => [record.task.id, record]));
    const patches = new Map<string, TaskPatch>();
    function merge(id: string, changes: TaskPatch) {
      patches.set(id, { ...patches.get(id), ...changes });
    }
    function include(plan: { records: Map<string, TaskRecord>; patches: Map<string, TaskPatch> }) {
      for (const [id, record] of plan.records) records.set(id, record);
      for (const [id, changes] of plan.patches) merge(id, changes);
    }

    const moving = dateId ? await getTaskMoveFields(context, transaction, selected.map(({ task }) => task), dateId, false) : undefined;
    const groups = new Map<string, SegmentTask[]>();
    for (const { task } of selected) {
      if (isRepeating(task)) {
        const seriesId = getTaskSeriesId(task);
        const group = groups.get(seriesId);
        if (group) group.push(task);
        else groups.set(seriesId, [task]);
      } else {
        const changes: TaskPatch = { ...patch };
        if (rule) {
          const anchor = applyPatch(task, moving?.get(task.id) ?? {});
          assertTaskDate(getOccurrenceDate(anchor), 'series start date');
          changes.recurrenceSeriesId = task.id;
          changes.recurrenceRules = replaceRecurringSeriesRules(anchor, rule, 'series', context.todayId);
        }
        merge(task.id, changes);
      }
    }
    if (groups.size && !scope && (rule !== undefined || Object.keys(patch).length)) {
      throw new Error('Choose which repeat occurrences to update.');
    }

    const recurringPlans = !scope ? [] : [...groups].flatMap(([seriesId, group]) => {
      const ordered = group.sort((a, b) => getOccurrenceDate(a).localeCompare(getOccurrenceDate(b)));
      const targets = scope === 'occurrence' ? ordered : ordered.slice(0, 1);
      return targets.map(async (task) => ({
        fields: Object.keys(patch).length
          ? await planRecurringTaskEdits(reader, context.todayId, task.id, patch, scope, undefined, true) : undefined,
        rule: rule === undefined ? undefined : await planRecurringSeriesChange(
          reader, context.todayId, seriesId, rule, 'series', { taskId: task.id, scope },
        ),
      }));
    });
    for (const plan of await Promise.all(recurringPlans)) {
      if (plan.fields) include(plan.fields);
      if (plan.rule) include(plan.rule);
    }

    // A planned-day change moves the selected tasks. Repeat policy still uses
    // the original occurrence dates even when the same Apply moves a task.
    for (const [id, changes] of moving ?? []) merge(id, changes);
    for (const [id, changes] of patches) {
      const changed = changedFields(records.get(id)!.task, changes);
      if (Object.keys(changed).length) patches.set(id, changed);
      else patches.delete(id);
    }
    assertTaskWriteLimit(patches.size);
    assertWorkspace(context);
    return { ...action, changes: saveTaskChanges(context, transaction, records, patches, now) };
  });
}

export async function replayTaskChanges(context: TaskCommandContext, action: TaskUndoAction): Promise<TaskUndoAction> {
  if (context.workspaceUid !== action.uid) throw new Error('Return to the original workspace to undo this action.');
  return taskTransaction(context, async (transaction) => {
    const refs = action.changes.map((change) => taskRef(context, change.id));
    const saved = await Promise.all(refs.map((ref) => transaction.get(ref)));
    assertWorkspace(context);
    saved.forEach((snapshot, index) => assertTaskUndoAllowed(snapshot.data(), action.changes[index]));
    const changes = action.changes.map((change, index) => {
      const patch = taskUndoPatch(change);
      // Restore the prior token so consecutive actions on one task can be undone.
      const token = change.previousMutationId ?? crypto.randomUUID();
      const current = { ...saved[index].data(), id: change.id } as SegmentTask;
      const after = applyPatch(current, Object.fromEntries(change.fields.map((key) => [key, change.before[key]])));
      transaction.update(refs[index], { ...patch, updatedAt: new Date().toISOString(), lastTaskMutationId: token });
      return makeTaskUndo(current, patch, token, after);
    });
    return { ...action, changes };
  });
}
