import type { Firestore } from '@/lib/dataStore';
import { deleteField, doc, runLocalAccountTransaction, type ApplicationTransaction } from '../lib/dataStore';
import type { HabitTemplates, TimeSegment } from '../types/habits';
import type { RecurrenceEditScope, SegmentTask, TaskEditScope, TaskRecurrence, TaskStatus } from '../types/tasks';
import { shiftTaskDate } from './taskLists';
import { assertTaskDate, assertTaskWriteLimit, normalizeRecurrenceRule, taskEditFields, taskMoveFields, taskStatusFields, type BulkTaskEdits, type TaskPatch } from './taskCommandRules';
import {
  applyRecurrenceFieldChanges,
  captureBaselineFieldChanges,
  getNextRecurringOccurrence,
  getOccurrenceDate,
  getRecurringDeadline,
  getRecurrenceOccurrenceId,
  getRecurrenceSubtaskId,
  getTaskSeriesId,
  getTemplateSubtaskOrder,
  isActivelyRepeatingTask,
  isPartOfRecurrenceSeries,
  isTemplateSubtaskActiveOnDate,
  mergeRecurrenceFieldChanges,
  parseRecurrenceOccurrenceId,
  parseRecurrenceSubtaskId,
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

async function taskTransaction<T>(
  context: TaskCommandContext,
  operation: (transaction: ApplicationTransaction) => Promise<T>,
): Promise<T> {
  assertWorkspace(context);
  return runLocalAccountTransaction(context.database, async transaction => {
    assertWorkspace(context);
    const result = await operation(transaction);
    assertWorkspace(context);
    return result;
  }, { workspaceUid: context.workspaceUid, guardedReads: 'read-only' });
}

export function getProjectedTaskKey(taskId: string): { seriesId: string; dateId: string } | undefined {
  return parseRecurrenceOccurrenceId(taskId);
}

export function getProjectedSubtaskKey(taskId: string): { parentOccurrenceId: string; templateChildId: string; seriesId: string; dateId: string } | undefined {
  const parsed = parseRecurrenceSubtaskId(taskId);
  if (!parsed || parsed.templateChildId.includes('/')) return;
  const parentKey = getProjectedTaskKey(parsed.parentOccurrenceId);
  if (!parentKey) return;
  return { ...parsed, ...parentKey };
}

function createTaskReader(context: TaskCommandContext, transaction: ApplicationTransaction) {
  const cached = context.getStoredTasks();
  const known = new Set(cached.map((task) => task.id));
  const series = new Map<string, SegmentTask[]>();
  for (const task of cached) {
    if (!isPartOfRecurrenceSeries(task)) continue;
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
    const subKey = getProjectedSubtaskKey(taskId);
    if (subKey) {
      const root = await read(subKey.seriesId);
      const childTemplate = await read(subKey.templateChildId);
      if (!root || !childTemplate || childTemplate.deletedAt || childTemplate.purged) return saved && { task: saved, saved: true };
      const candidates = (series.get(subKey.seriesId) ?? []).filter((item) => item.id !== subKey.seriesId && item.id !== subKey.parentOccurrenceId);
      candidates.push(root, childTemplate);
      if (saved) candidates.push(saved);
      const canonical = projectRecurringTasks(candidates, [subKey.dateId], context.todayId)
        .find((item) => item.id === taskId);
      if (!canonical) return;
      return { task: saved ?? canonical, saved: Boolean(saved) };
    }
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
  const { id: _id, ...data } = task;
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
    return patch.status === 'finished' && task && isPartOfRecurrenceSeries(task)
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
      if (options.captureOccurrenceEdits && isPartOfRecurrenceSeries(record.task)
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
  return commitTaskChanges(context, ids, label, (tasks, now) =>
    new Map(tasks.map((task) => [task.id, taskStatusFields(task, status, now)])),
  { spawnNext: status === 'finished' });
}

async function assertRecurringMovesAllowed(
  context: TaskCommandContext,
  transaction: ApplicationTransaction,
  tasks: SegmentTask[],
  dateId: string,
) {
  if (dateId === 'inbox') return;
  const moving = tasks.filter((task) => task.dateId !== dateId && task.status === 'pending' && isPartOfRecurrenceSeries(task));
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
  const hasTemplateLink = dateId !== 'inbox' && !explicitSegment && tasks.some((task) => task.dateId !== dateId && task.linkedTemplateId);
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
  const nowIso = new Date().toISOString();
  const reason = tasks.length > 1 ? 'bulk' : 'manual';
  return new Map(tasks.map((task) => [task.id, taskMoveFields(task, dateId, segments, allTemplates, explicitSegment, dateId <= context.todayId, nowIso, reason)]));
}

export async function persistProjectedTask(context: TaskCommandContext, taskId: string): Promise<SegmentTask> {
  return taskTransaction(context, async (transaction) => {
    const reader = createTaskReader(context, transaction);
    const subKey = getProjectedSubtaskKey(taskId);
    const parentIdToMaterialize = subKey?.parentOccurrenceId ?? taskId;
    const parentRecord = await reader.resolve(parentIdToMaterialize);
    if (!parentRecord || parentRecord.task.deletedAt) throw new Error('This occurrence is no longer available.');
    assertWorkspace(context);

    const nowIso = new Date().toISOString();
    let materializedTarget: SegmentTask | undefined;
    if (!parentRecord.saved) {
      const parentTask = { ...parentRecord.task, createdAt: nowIso };
      transaction.set(taskRef(context, parentTask.id), taskData(parentTask));
      if (parentTask.id === taskId) materializedTarget = parentTask;
    } else if (parentRecord.task.id === taskId) {
      materializedTarget = parentRecord.task;
    }

    const parentKey = getProjectedTaskKey(parentRecord.task.id);
    if (parentKey) {
      // Materialize active template subtasks using transaction reads so edits/completions never race stale caches.
      const candidateTemplateIds = [...new Set(
        reader.cached
          .filter(
            (item) =>
              item.parentTaskId === parentKey.seriesId
              && !item.id.startsWith('recsub_')
              && !item.deletedAt
              && !item.purged,
          )
          .map((item) => item.id),
      )];
      if (subKey?.templateChildId && !candidateTemplateIds.includes(subKey.templateChildId)) {
        candidateTemplateIds.push(subKey.templateChildId);
      }
      const freshSeriesRoot = await reader.read(parentKey.seriesId);
      const freshTemplates = (await Promise.all(candidateTemplateIds.map((id) => reader.read(id))))
        .filter((item): item is SegmentTask => Boolean(item && isTemplateSubtaskActiveOnDate(item, parentKey.dateId)));
      const suppressed = new Set(parentRecord.task.recurrenceSuppressedSubtaskIds ?? []);
      const projectionBase = [parentRecord.task, ...(freshSeriesRoot ? [freshSeriesRoot] : []), ...freshTemplates];
      const projectedForDay = projectRecurringTasks(projectionBase, [parentKey.dateId], context.todayId);
      for (const childTemplate of freshTemplates) {
        if (suppressed.has(childTemplate.id)) continue;
        const mirroredId = getRecurrenceSubtaskId(parentRecord.task.id, childTemplate.id);
        const savedChild = await reader.read(mirroredId);
        if (savedChild) {
          if (mirroredId === taskId) materializedTarget = savedChild;
          continue;
        }
        const projectedChild = projectedForDay.find((item) => item.id === mirroredId);
        if (!projectedChild) continue;
        const childDoc = { ...projectedChild, createdAt: nowIso };
        transaction.set(taskRef(context, childDoc.id), taskData(childDoc));
        if (childDoc.id === taskId) materializedTarget = childDoc;
      }
    }

    if (!materializedTarget) {
      const fallback = await reader.resolve(taskId);
      if (!fallback || fallback.task.deletedAt) throw new Error('This occurrence is no longer available.');
      if (!fallback.saved) {
        const created = { ...fallback.task, createdAt: nowIso };
        transaction.set(taskRef(context, created.id), taskData(created));
        return created;
      }
      return fallback.task;
    }
    return materializedTarget;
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
    const { records, patches } = await planRecurringSeriesChange(reader, context.todayId, now, seriesId, normalized, effectiveDate, occurrence);
    for (const [id, patch] of patches) {
      const changed = changedFields(records.get(id)!.task, patch);
      if (Object.keys(changed).length) patches.set(id, changed);
      else patches.delete(id);
    }
    assertTaskWriteLimit(patches.size);
    assertWorkspace(context);
    return {
      uid: context.workspaceUid, label: 'Repeat schedule updated',
      changes: saveTaskChanges(context, transaction, records, patches, now),
    };
  });
}

const clearRecurrenceMetadataPatch: TaskPatch = {
  recurrence: undefined,
  recurrenceSeriesId: undefined,
  recurrenceRules: undefined,
  recurrenceFieldChanges: undefined,
  recurrenceFieldOverrides: undefined,
  recurrenceException: undefined,
  recurrenceDateId: undefined,
  recurrenceCarry: undefined,
  recurrencePurgedDates: undefined,
  recurrenceSuppressedSubtaskIds: undefined,
};

const clearTemplateSubtaskPatch: TaskPatch = {
  isTemplateSubtask: undefined,
  recurrenceSeriesId: undefined,
  effectiveFromDate: undefined,
  endedFromDate: undefined,
  templateOrder: undefined,
};

/** Fields that linked 1-level subtasks must live-inherit from their parent instead of storing locally. */
const forbiddenSubtaskInheritedFields: readonly (keyof TaskPatch)[] = [
  'categoryId',
  'priority',
  'estimateMode',
  'recurrence',
  'recurrenceRules',
  'recurrenceSeriesId',
  'recurrenceDateId',
  'recurrenceException',
  'recurrenceFieldChanges',
  'recurrenceFieldOverrides',
  'recurrenceCarry',
  'recurrencePurgedDates',
  'recurrenceSuppressedSubtaskIds',
];

function stripSubtaskInheritedFields(patch: TaskPatch): TaskPatch {
  const next = { ...patch };
  for (const field of forbiddenSubtaskInheritedFields) {
    delete next[field];
  }
  return next;
}

/** Stamps active linked child subtasks so they repeat durably with their parent series. */
function buildTemplateSubtaskPromotionPatch(
  seriesId: string,
  anchorDate: string,
  order: number,
): TaskPatch {
  return {
    isTemplateSubtask: true,
    recurrenceSeriesId: seriesId,
    effectiveFromDate: anchorDate,
    endedFromDate: undefined,
    templateOrder: order,
    categoryId: undefined,
    priority: undefined,
    estimateMode: undefined,
    recurrence: undefined,
  };
}

async function planRecurringSeriesChange(
  reader: ReturnType<typeof createTaskReader>,
  todayId: string,
  now: string,
  seriesId: string,
  normalized: TaskRecurrence | null,
  effectiveDate: string | 'series',
  occurrence?: { taskId: string; scope: RecurrenceEditScope },
) {
  const root = await reader.read(seriesId);
  if (!root || getTaskSeriesId(root) !== seriesId) throw new Error('This recurring series is no longer available.');
  if (!isPartOfRecurrenceSeries(root) && !normalized) {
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

  const wasRepeating = isPartOfRecurrenceSeries(root);

  // Converting an entire series back into a normal one-time task strips every repeat marker
  // and safely cleans up uncustomized future pending copies (and their recsub_* children).
  if (!normalized && (occurrence?.scope === 'series' || (!occurrence && effectiveDate === 'series'))) {
    const memberIds = new Set<string>(
      reader.cached
        .filter((item) => !item.deletedAt && getTaskSeriesId(item) === seriesId)
        .map((item) => item.id),
    );
    if (todayId) {
      try { memberIds.add(getRecurrenceOccurrenceId(seriesId, todayId)); } catch { /* ignore invalid date */ }
    }
    memberIds.delete(seriesId);
    if (selected) records.set(selected.task.id, selected);
    const loaded = await Promise.all([...memberIds].map(async (id) => ({ id, task: await reader.read(id) })));
    for (const { id, task: member } of loaded) {
      if (member && !member.deletedAt && getTaskSeriesId(member) === seriesId) {
        records.set(id, { task: member, saved: true });
      }
    }

    const keepId = selected?.task.id
      ?? (root.status === 'pending' && !root.deletedAt ? root.id : undefined)
      ?? [...records.values()].find((r) => r.saved && r.task.status === 'pending' && !r.task.deletedAt)?.task.id
      ?? seriesId;

    const deletedParentIds = new Set<string>();
    patches.set(seriesId, { ...clearRecurrenceMetadataPatch });
    for (const [id, record] of records) {
      if (id === seriesId) continue;
      if (!record.saved && id !== keepId) continue;
      const member = record.task;
      const isDuplicatePendingCopy =
        id !== keepId
        && member.status === 'pending'
        && !member.deletedAt
        && member.dateId >= todayId
        && member.dateId === getOccurrenceDate(member)
        && !member.recurrenceException;
      if (isDuplicatePendingCopy) deletedParentIds.add(id);
      patches.set(id, {
        ...clearRecurrenceMetadataPatch,
        ...(isDuplicatePendingCopy ? { deletedAt: now } : {}),
      });
    }

    // Clear template flags on direct children and soft-delete pending `recsub_*` copies of removed duplicates.
    const childCandidates = reader.cached.filter(
      (item) => !item.deletedAt && !item.purged && item.parentTaskId && (item.parentTaskId === seriesId || deletedParentIds.has(item.parentTaskId)),
    );
    const loadedChildren = await Promise.all(childCandidates.map(async (item) => ({ id: item.id, task: await reader.read(item.id) })));
    for (const { id, task: child } of loadedChildren) {
      if (!child || child.deletedAt || child.purged) continue;
      if (child.parentTaskId === seriesId && !child.id.startsWith('recsub_')) {
        records.set(id, { task: child, saved: true });
        patches.set(id, { ...patches.get(id), ...clearTemplateSubtaskPatch });
      } else if (child.parentTaskId && deletedParentIds.has(child.parentTaskId) && child.id.startsWith('recsub_') && child.status === 'pending' && !child.recurrenceException) {
        records.set(id, { task: child, saved: true });
        patches.set(id, { ...patches.get(id), deletedAt: now });
      }
    }
    return { records, patches };
  }

  if (selected && occurrence?.scope === 'occurrence') {
    // Snapshot the canonical rule before changing a root occurrence's rule.
    rootPatch.recurrenceRules = root.recurrenceRules ?? (root.recurrence ? [{ fromDate: anchor, rule: root.recurrence }] : []);
    const selectedPatch: TaskPatch = {
      recurrenceSeriesId: seriesId, recurrenceException: true,
      recurrence: normalized ? { ...normalized, parentSeriesId: seriesId } : undefined,
    };
    records.set(selected.task.id, selected);
    patches.set(selected.task.id, { ...patches.get(selected.task.id), ...selectedPatch });
    // Soft-delete uncustomized pending `recsub_*` children when turning a single occurrence non-repeating is harmless;
    // keep the user's steps on that single day since the task itself still exists for that day.
  } else {
    const date = selected && occurrence?.scope === 'future' ? getOccurrenceDate(selected.task) : effectiveDate;
    if (date !== 'series' && normalized && date < anchor) throw new Error('Choose an effective date on or after the series start.');
    const nextRules = replaceRecurringSeriesRules(root, normalized, date, todayId);
    rootPatch.recurrenceRules = nextRules;
    if (!normalized) {
      const cutover = date === 'series' ? todayId : date;
      if (selected && selected.task.id !== seriesId) {
        records.set(selected.task.id, selected);
        patches.set(selected.task.id, { ...patches.get(selected.task.id), recurrence: undefined });
      }
      if (!isActivelyRepeatingTask({ ...root, recurrenceRules: nextRules })) {
        rootPatch.recurrence = undefined;
      }
      // Clean up future uncustomized pending `rec_*` children (`recsub_*`) after the stop cutover.
      const futurePendingParentIds = new Set(
        reader.cached
          .filter((item) => !item.deletedAt && item.id !== seriesId && getTaskSeriesId(item) === seriesId && item.status === 'pending' && !item.recurrenceException && getOccurrenceDate(item) >= cutover)
          .map((item) => item.id),
      );
      if (futurePendingParentIds.size > 0) {
        const subCandidates = reader.cached.filter(
          (item) => !item.deletedAt && !item.purged && item.id.startsWith('recsub_') && item.parentTaskId && futurePendingParentIds.has(item.parentTaskId) && item.status === 'pending' && !item.recurrenceException,
        );
        const loadedSubs = await Promise.all(subCandidates.map(async (item) => ({ id: item.id, task: await reader.read(item.id) })));
        for (const { id, task: sub } of loadedSubs) {
          if (!sub || sub.deletedAt || sub.status !== 'pending' || sub.recurrenceException) continue;
          records.set(id, { task: sub, saved: true });
          patches.set(id, { ...patches.get(id), deletedAt: now });
        }
      }
    } else if (date === 'series' || date <= anchor) {
      rootPatch.recurrence = normalized;
    }

    // Converting a one-time parent with active subtasks into a repeating series promotes all active subtasks.
    if (!wasRepeating && normalized) {
      const childCandidates = reader.cached.filter(
        (item) => !item.deletedAt && !item.purged && item.status !== 'dropped' && item.parentTaskId === seriesId && !item.id.startsWith('recsub_'),
      );
      const loadedChildren = (await Promise.all(childCandidates.map((item) => reader.read(item.id))))
        .filter((item): item is SegmentTask => Boolean(item && !item.deletedAt && !item.purged && item.status !== 'dropped' && item.parentTaskId === seriesId))
        .sort((a, b) => getTemplateSubtaskOrder(a) - getTemplateSubtaskOrder(b) || a.id.localeCompare(b.id));
      loadedChildren.forEach((child, index) => {
        records.set(child.id, { task: child, saved: true });
        patches.set(child.id, {
          ...patches.get(child.id),
          ...buildTemplateSubtaskPromotionPatch(seriesId, anchor, index),
        });
      });
    }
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
  if (dateId !== undefined && dateId !== 'inbox') assertTaskDate(dateId);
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
    const newlyRepeatingRoots: Array<{ task: SegmentTask; anchorDate: string }> = [];
    for (const { task } of selected) {
      const isSubtask = Boolean(task.parentTaskId);
      const isUnscheduled = Boolean(task.isInbox || !task.dateId || task.dateId === 'inbox');
      if (!isSubtask && !isUnscheduled && (isActivelyRepeatingTask(task) || (scope !== undefined && isPartOfRecurrenceSeries(task)))) {
        const seriesId = getTaskSeriesId(task);
        const group = groups.get(seriesId);
        if (group) group.push(task);
        else groups.set(seriesId, [task]);
      } else {
        // Linked subtasks must live-inherit category, priority, estimateMode, and recurrence from their parent.
        const changes: TaskPatch = isSubtask ? stripSubtaskInheritedFields(patch) : { ...patch };
        if (!isSubtask && rule !== undefined) {
          const anchor = applyPatch(task, moving?.get(task.id) ?? {});
          const anchorIsUnscheduled = Boolean(anchor.isInbox || !anchor.dateId || anchor.dateId === 'inbox');
          if (anchorIsUnscheduled) {
            // Standing Inbox repeats keep their rule until anchored to a calendar start date.
            changes.recurrence = rule ?? undefined;
          } else if (rule) {
            const anchorDate = getOccurrenceDate(anchor);
            assertTaskDate(anchorDate, 'series start date');
            changes.recurrenceSeriesId = task.id;
            changes.recurrence = rule;
            changes.recurrenceRules = replaceRecurringSeriesRules(anchor, rule, 'series', context.todayId);
            if (!isPartOfRecurrenceSeries(task)) {
              newlyRepeatingRoots.push({ task, anchorDate });
            }
          }
        }
        merge(task.id, changes);
      }
    }
    if (groups.size && !scope && (rule !== undefined || Object.keys(patch).length)) {
      throw new Error('Choose which repeat occurrences to update.');
    }

    // Promote active direct children when a bulk edit turns a one-time root task into a repeating series.
    for (const { task: rootTask, anchorDate } of newlyRepeatingRoots) {
      const childCandidates = reader.cached.filter(
        (item) => !item.deletedAt && !item.purged && item.status !== 'dropped' && item.parentTaskId === rootTask.id && !item.id.startsWith('recsub_'),
      );
      const loadedChildren = (await Promise.all(childCandidates.map((item) => reader.read(item.id))))
        .filter((item): item is SegmentTask => Boolean(item && !item.deletedAt && !item.purged && item.status !== 'dropped' && item.parentTaskId === rootTask.id))
        .sort((a, b) => getTemplateSubtaskOrder(a) - getTemplateSubtaskOrder(b) || a.id.localeCompare(b.id));
      loadedChildren.forEach((child, index) => {
        records.set(child.id, { task: child, saved: true });
        merge(child.id, buildTemplateSubtaskPromotionPatch(rootTask.id, anchorDate, index));
      });
    }

    const recurringPlans = !scope ? [] : [...groups].flatMap(([seriesId, group]) => {
      const ordered = group.sort((a, b) => getOccurrenceDate(a).localeCompare(getOccurrenceDate(b)));
      const targets = scope === 'occurrence' ? ordered : ordered.slice(0, 1);
      return targets.map(async (task) => ({
        fields: Object.keys(patch).length
          ? await planRecurringTaskEdits(reader, context.todayId, task.id, patch, scope, undefined, true) : undefined,
        rule: rule === undefined ? undefined : await planRecurringSeriesChange(
          reader, context.todayId, now, seriesId, rule, 'series', { taskId: task.id, scope },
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

/**
 * Adds a subtask to a repeating parent occurrence with explicit scope:
 * - 'occurrence': attaches only to this occurrence (never repeats on other days).
 * - 'future': creates a template child active from this occurrence's date forward.
 * - 'series': creates a template child active from the series anchor across all occurrences.
 */
export async function commitRepeatingSubtaskAdd(
  context: TaskCommandContext,
  parentTaskId: string,
  childInput: Record<string, unknown>,
  scope: RecurrenceEditScope,
  newChildId: string = crypto.randomUUID(),
): Promise<{ child: SegmentTask; undo: TaskUndoAction }> {
  const now = new Date().toISOString();
  return taskTransaction(context, async (transaction) => {
    const reader = createTaskReader(context, transaction);
    const parentRecord = await reader.resolve(parentTaskId);
    if (!parentRecord || parentRecord.task.deletedAt || parentRecord.task.parentTaskId) {
      throw new Error('This repeating task is no longer available.');
    }
    const parent = parentRecord.task;
    const seriesId = getTaskSeriesId(parent);
    const slotDate = getOccurrenceDate(parent);
    const seriesRoot = seriesId === parent.id ? parent : await reader.read(seriesId);
    if (scope !== 'occurrence' && !seriesRoot) {
      throw new Error('The original repeat is unavailable. Try adding for this day only.');
    }
    const anchor = seriesRoot ? getOccurrenceDate(seriesRoot) : slotDate;

    const existingSiblings = reader.cached.filter(
      (item) => !item.deletedAt && !item.purged && item.parentTaskId === (scope === 'occurrence' ? parent.id : seriesId) && !item.id.startsWith('recsub_'),
    );
    const nextOrder = existingSiblings.reduce(
      (max, item) => Math.max(max, getTemplateSubtaskOrder(item) + 1),
      0,
    );

    const sanitized = stripSubtaskInheritedFields(childInput as TaskPatch);
    const records = new Map<string, TaskRecord>();
    const patches = new Map<string, TaskPatch>();

    if (scope === 'occurrence') {
      // Ensure projected parent occurrence is saved before attaching a day-only child.
      if (!parentRecord.saved) {
        transaction.set(taskRef(context, parent.id), { ...taskData(parent), createdAt: now });
      }
      const childDoc: SegmentTask = {
        ...(sanitized as Omit<SegmentTask, 'id'>),
        id: newChildId,
        parentTaskId: parent.id,
        dateId: parent.dateId,
        isInbox: Boolean(parent.isInbox || parent.dateId === 'inbox'),
        segmentId: parent.segmentId || '',
        segmentName: parent.segmentName || '',
        status: 'pending',
        order: nextOrder,
        recurrenceException: true,
        createdAt: now,
        updatedAt: now,
      };
      transaction.set(taskRef(context, childDoc.id), taskData(childDoc));
      return {
        child: childDoc,
        undo: { uid: context.workspaceUid, label: 'Subtask added', changes: [] },
      };
    }

    const targetParentId = seriesId;
    const targetDateId = seriesRoot?.dateId ?? anchor;
    const isInboxSeries = Boolean(seriesRoot?.isInbox || targetDateId === 'inbox');
    const effectiveFromDate = scope === 'series' ? anchor : (slotDate > anchor ? slotDate : anchor);
    const childDoc: SegmentTask = {
      ...(sanitized as Omit<SegmentTask, 'id'>),
      id: newChildId,
      parentTaskId: targetParentId,
      dateId: targetDateId,
      isInbox: isInboxSeries,
      segmentId: isInboxSeries ? '' : (seriesRoot?.segmentId || ''),
      segmentName: isInboxSeries ? '' : (seriesRoot?.segmentName || ''),
      status: 'pending',
      order: nextOrder,
      templateOrder: nextOrder,
      isTemplateSubtask: true,
      recurrenceSeriesId: seriesId,
      effectiveFromDate,
      createdAt: now,
      updatedAt: now,
    };
    // Read every candidate mirrored occurrence copy BEFORE any transaction writes.
    const pendingParents = reader.cached.filter(
      (item) =>
        !item.deletedAt
        && !item.purged
        && item.id !== seriesId
        && getTaskSeriesId(item) === seriesId
        && item.status === 'pending'
        && (scope === 'series' || getOccurrenceDate(item) >= effectiveFromDate),
    );
    const existingMirrors = await Promise.all(
      pendingParents.map(async (occ) => {
        const mirroredId = getRecurrenceSubtaskId(occ.id, childDoc.id);
        return { occ, mirroredId, existing: await reader.read(mirroredId) };
      }),
    );

    const childRef = taskRef(context, childDoc.id);
    assertTaskWriteLimit(1 + existingMirrors.filter((entry) => !entry.existing).length);
    assertWorkspace(context);
    transaction.set(childRef, taskData(childDoc));

    for (const { occ, mirroredId, existing } of existingMirrors) {
      if (existing) continue;
      const occSub: SegmentTask = {
        ...childDoc,
        id: mirroredId,
        parentTaskId: occ.id,
        recurrenceSourceSubtaskId: childDoc.id,
        dateId: occ.dateId,
        isInbox: false,
        segmentId: '',
        segmentName: '',
        isTemplateSubtask: undefined,
        recurrenceSeriesId: undefined,
        effectiveFromDate: undefined,
        endedFromDate: undefined,
        templateOrder: undefined,
      };
      records.set(occSub.id, { task: occSub, saved: false });
      patches.set(occSub.id, { title: occSub.title });
    }
    const changes = saveTaskChanges(context, transaction, records, patches, now);
    return {
      child: childDoc,
      undo: { uid: context.workspaceUid, label: scope === 'series' ? 'Subtask added to all occurrences' : 'Subtask added to future occurrences', changes },
    };
  });
}

/**
 * Edits a subtask belonging to a repeating parent with explicit scope.
 * Never writes inherited parent fields (`categoryId`, `priority`, `estimateMode`, `recurrence`).
 */
export async function commitRepeatingSubtaskEdit(
  context: TaskCommandContext,
  subtaskId: string,
  edits: TaskPatch,
  scope: RecurrenceEditScope,
): Promise<TaskUndoAction> {
  const sanitized = stripSubtaskInheritedFields(edits);
  if (!Object.keys(sanitized).length) {
    return { uid: context.workspaceUid, label: 'Subtask updated', changes: [] };
  }
  const now = new Date().toISOString();
  return taskTransaction(context, async (transaction) => {
    const reader = createTaskReader(context, transaction);
    const record = await reader.resolve(subtaskId);
    if (!record || record.task.deletedAt || !record.task.parentTaskId) {
      throw new Error('This subtask is no longer available.');
    }
    const subtask = record.task;
    const parentTaskId = subtask.parentTaskId;
    if (!parentTaskId) throw new Error('This subtask is no longer linked to a parent task.');
    const subKey = getProjectedSubtaskKey(subtaskId);
    const parentRecord = await reader.resolve(parentTaskId);
    const parent = parentRecord?.task;
    const seriesId = subKey?.seriesId ?? (parent ? getTaskSeriesId(parent) : subtask.recurrenceSeriesId);
    const slotDate = subKey?.dateId ?? (parent ? getOccurrenceDate(parent) : subtask.dateId);
    const templateChildId = subKey?.templateChildId ?? subtask.recurrenceSourceSubtaskId ?? (parentTaskId === seriesId ? subtask.id : undefined);

    const records = new Map<string, TaskRecord>([[subtaskId, record]]);
    const patches = new Map<string, TaskPatch>();

    if (scope === 'occurrence' || !seriesId || !templateChildId) {
      // Ensure projected parent exists before materializing a day-specific subtask override.
      if (parentRecord && !parentRecord.saved) {
        transaction.set(taskRef(context, parentRecord.task.id), { ...taskData(parentRecord.task), createdAt: now });
      }
      patches.set(subtaskId, { ...sanitized, recurrenceException: true });
      assertWorkspace(context);
      return {
        uid: context.workspaceUid,
        label: 'Subtask updated for this day',
        changes: saveTaskChanges(context, transaction, records, patches, now),
      };
    }

    const templateChild = await reader.read(templateChildId);
    if (!templateChild || templateChild.deletedAt || templateChild.purged) {
      patches.set(subtaskId, { ...sanitized, recurrenceException: true });
      return {
        uid: context.workspaceUid,
        label: 'Subtask updated',
        changes: saveTaskChanges(context, transaction, records, patches, now),
      };
    }

    records.set(templateChild.id, { task: templateChild, saved: true });
    const effectiveStart = templateChild.effectiveFromDate ?? getOccurrenceDate(templateChild);
    const shouldSplitFuture = scope === 'future' && Boolean(effectiveStart) && slotDate > effectiveStart;
    if (!shouldSplitFuture) {
      patches.set(templateChild.id, { ...sanitized });
    } else {
      // Split template version at `slotDate` so earlier history keeps its original subtask text/estimate.
      patches.set(templateChild.id, { endedFromDate: slotDate });
      const replacementId = crypto.randomUUID();
      const replacement: SegmentTask = {
        ...templateChild,
        ...sanitized,
        id: replacementId,
        effectiveFromDate: slotDate,
        endedFromDate: templateChild.endedFromDate,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      // Track replacement through saveTaskChanges so mutation metadata and undo hooks stay consistent.
      records.set(replacement.id, { task: replacement, saved: false });
      patches.set(replacement.id, { title: replacement.title });
    }

    // Reconcile un-overridden saved pending `recsub_*` copies in scope.
    const pendingSubs = reader.cached.filter(
      (item) =>
        !item.deletedAt
        && !item.purged
        && item.id.startsWith('recsub_')
        && item.status === 'pending'
        && !item.recurrenceException
        && (item.recurrenceSourceSubtaskId === templateChild.id || parseRecurrenceSubtaskId(item.id)?.templateChildId === templateChild.id)
        && (scope === 'series' || item.dateId >= slotDate),
    );
    const loadedSubs = await Promise.all(pendingSubs.map(async (item) => ({ id: item.id, task: await reader.read(item.id) })));
    for (const { id, task: sub } of loadedSubs) {
      if (!sub || sub.deletedAt || sub.status !== 'pending' || sub.recurrenceException) continue;
      records.set(id, { task: sub, saved: true });
      // Retire old saved copies when splitting so the replacement template projects once without duplicates.
      patches.set(id, shouldSplitFuture ? { deletedAt: now } : { ...sanitized });
    }
    if (subtaskId !== templateChild.id && subKey && !patches.has(subtaskId) && record.saved) {
      records.set(subtaskId, record);
      patches.set(subtaskId, shouldSplitFuture ? { deletedAt: now } : { ...sanitized });
    }

    assertTaskWriteLimit(patches.size);
    assertWorkspace(context);
    return {
      uid: context.workspaceUid,
      label: scope === 'series' ? 'Subtask updated for all occurrences' : 'Subtask updated for future occurrences',
      changes: saveTaskChanges(context, transaction, records, patches, now),
    };
  });
}

/**
 * Deletes a subtask belonging to a repeating parent with explicit scope:
 * - 'occurrence': suppresses only on this day (never affects future/past occurrences).
 * - 'future': stops repeating from this occurrence's date forward (`endedFromDate`).
 * - 'series': trashes the template child and all pending uncustomized occurrence copies.
 */
export async function commitRepeatingSubtaskDelete(
  context: TaskCommandContext,
  subtaskId: string,
  scope: RecurrenceEditScope,
): Promise<TaskUndoAction> {
  const now = new Date().toISOString();
  return taskTransaction(context, async (transaction) => {
    const reader = createTaskReader(context, transaction);
    const record = await reader.resolve(subtaskId);
    if (!record || record.task.deletedAt || !record.task.parentTaskId) {
      throw new Error('This subtask is no longer available.');
    }
    const subtask = record.task;
    const parentTaskId = subtask.parentTaskId;
    if (!parentTaskId) throw new Error('This subtask is no longer linked to a parent task.');
    const subKey = getProjectedSubtaskKey(subtaskId);
    const parentRecord = await reader.resolve(parentTaskId);
    const parent = parentRecord?.task;
    const seriesId = subKey?.seriesId ?? (parent ? getTaskSeriesId(parent) : subtask.recurrenceSeriesId);
    const slotDate = subKey?.dateId ?? (parent ? getOccurrenceDate(parent) : subtask.dateId);
    const templateChildId = subKey?.templateChildId ?? subtask.recurrenceSourceSubtaskId ?? (parentTaskId === seriesId ? subtask.id : undefined);

    const records = new Map<string, TaskRecord>();
    const patches = new Map<string, TaskPatch>();

    if (scope === 'occurrence' || !seriesId || !templateChildId) {
      if (parentRecord && subKey && templateChildId) {
        const suppressed = new Set(parentRecord.task.recurrenceSuppressedSubtaskIds ?? []);
        suppressed.add(templateChildId);
        records.set(parentRecord.task.id, parentRecord);
        patches.set(parentRecord.task.id, { recurrenceSuppressedSubtaskIds: [...suppressed] });
        if (record.saved) {
          records.set(subtaskId, record);
          patches.set(subtaskId, { deletedAt: now });
        }
      } else if (subtask.parentTaskId === seriesId && parentRecord?.task.id === seriesId && subtask.isTemplateSubtask) {
        // Deleting a template child on the root day only shifts its effective start to the next day
        // so future occurrences continue repeating normally.
        const nextDay = shiftTaskDate(slotDate, 1);
        if (nextDay) {
          records.set(subtaskId, record);
          patches.set(subtaskId, { effectiveFromDate: nextDay });
        } else {
          records.set(subtaskId, record);
          patches.set(subtaskId, { deletedAt: now });
        }
      } else {
        records.set(subtaskId, record);
        patches.set(subtaskId, { deletedAt: now });
      }
      assertWorkspace(context);
      return {
        uid: context.workspaceUid,
        label: 'Subtask removed for this day',
        changes: saveTaskChanges(context, transaction, records, patches, now),
      };
    }

    const templateChild = await reader.read(templateChildId);
    if (templateChild && !templateChild.deletedAt && !templateChild.purged) {
      records.set(templateChild.id, { task: templateChild, saved: true });
      if (scope === 'series' || (templateChild.effectiveFromDate && slotDate <= templateChild.effectiveFromDate)) {
        patches.set(templateChild.id, { deletedAt: now });
      } else {
        patches.set(templateChild.id, { endedFromDate: slotDate });
      }
    }

    const pendingSubs = reader.cached.filter(
      (item) =>
        !item.deletedAt
        && !item.purged
        && item.id.startsWith('recsub_')
        && item.status === 'pending'
        && !item.recurrenceException
        && (item.recurrenceSourceSubtaskId === templateChildId || parseRecurrenceSubtaskId(item.id)?.templateChildId === templateChildId)
        && (scope === 'series' || item.dateId >= slotDate),
    );
    const loadedSubs = await Promise.all(pendingSubs.map(async (item) => ({ id: item.id, task: await reader.read(item.id) })));
    for (const { id, task: sub } of loadedSubs) {
      if (!sub || sub.deletedAt || sub.status !== 'pending' || sub.recurrenceException) continue;
      records.set(id, { task: sub, saved: true });
      patches.set(id, { deletedAt: now });
    }
    if (record.saved && !patches.has(subtaskId)) {
      records.set(subtaskId, record);
      patches.set(subtaskId, { deletedAt: now });
    }

    assertTaskWriteLimit(patches.size);
    assertWorkspace(context);
    return {
      uid: context.workspaceUid,
      label: scope === 'series' ? 'Subtask removed from all occurrences' : 'Subtask stopped for future occurrences',
      changes: saveTaskChanges(context, transaction, records, patches, now),
    };
  });
}

/**
 * Reorders subtasks on a repeating parent with explicit scope.
 * Updates canonical `templateOrder` for 'future' / 'series' and keeps day-only customizations intact.
 */
export async function commitRepeatingSubtaskReorder(
  context: TaskCommandContext,
  parentTaskId: string,
  orderedChildIds: readonly string[],
  scope: RecurrenceEditScope,
): Promise<TaskUndoAction> {
  const now = new Date().toISOString();
  return taskTransaction(context, async (transaction) => {
    const reader = createTaskReader(context, transaction);
    const parentRecord = await reader.resolve(parentTaskId);
    if (!parentRecord || parentRecord.task.deletedAt) {
      return { uid: context.workspaceUid, label: 'Subtasks reordered', changes: [] };
    }
    const parent = parentRecord.task;
    const seriesId = getTaskSeriesId(parent);
    const slotDate = getOccurrenceDate(parent);
    const records = new Map<string, TaskRecord>();
    const patches = new Map<string, TaskPatch>();

    if (scope === 'occurrence') {
      // Complete all sibling reads before writing the projected parent occurrence.
      const siblingRecords = await Promise.all(orderedChildIds.map(async (id) => ({ id, record: await reader.resolve(id) })));
      if (!parentRecord.saved) {
        transaction.set(taskRef(context, parent.id), { ...taskData(parent), createdAt: now });
      }
      siblingRecords.forEach(({ id, record }, index) => {
        if (!record || record.task.deletedAt) return;
        records.set(id, record);
        patches.set(id, { order: index, recurrenceException: true });
      });
      assertWorkspace(context);
      return {
        uid: context.workspaceUid,
        label: 'Subtasks reordered for this day',
        changes: saveTaskChanges(context, transaction, records, patches, now),
      };
    }

    // Resolve underlying template child IDs in the requested visual order.
    const orderedTemplateIds: string[] = [];
    for (const id of orderedChildIds) {
      const subKey = parseRecurrenceSubtaskId(id);
      const cached = reader.cached.find((item) => item.id === id);
      const tplId = subKey?.templateChildId ?? cached?.recurrenceSourceSubtaskId ?? id;
      if (!orderedTemplateIds.includes(tplId)) orderedTemplateIds.push(tplId);
    }

    const templateRecords = await Promise.all(orderedTemplateIds.map(async (id) => ({ id, task: await reader.read(id) })));
    const orderByTemplateId = new Map<string, number>();
    templateRecords.forEach(({ id, task }, index) => {
      if (!task || task.deletedAt || task.purged || task.parentTaskId !== seriesId) return;
      orderByTemplateId.set(id, index);
      records.set(id, { task, saved: true });
      patches.set(id, { templateOrder: index, ...(scope === 'series' ? { order: index } : {}) });
    });

    // Reconcile un-overridden pending `recsub_*` copies in scope.
    const pendingSubs = reader.cached.filter(
      (item) =>
        !item.deletedAt
        && !item.purged
        && item.id.startsWith('recsub_')
        && item.status === 'pending'
        && !item.recurrenceException
        && (scope === 'series' || item.dateId >= slotDate),
    );
    const loadedSubs = await Promise.all(pendingSubs.map(async (item) => ({ id: item.id, task: await reader.read(item.id) })));
    for (const { id, task: sub } of loadedSubs) {
      if (!sub || sub.deletedAt || sub.status !== 'pending' || sub.recurrenceException) continue;
      const tplId = sub.recurrenceSourceSubtaskId ?? parseRecurrenceSubtaskId(id)?.templateChildId;
      if (!tplId || !orderByTemplateId.has(tplId)) continue;
      records.set(id, { task: sub, saved: true });
      patches.set(id, { order: orderByTemplateId.get(tplId)! });
    }

    assertTaskWriteLimit(patches.size);
    assertWorkspace(context);
    return {
      uid: context.workspaceUid,
      label: scope === 'series' ? 'Subtasks reordered for all occurrences' : 'Subtasks reordered for future occurrences',
      changes: saveTaskChanges(context, transaction, records, patches, now),
    };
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
