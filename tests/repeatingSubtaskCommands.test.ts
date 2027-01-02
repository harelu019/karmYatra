// Strict transactional regression tests for repeating subtask add, edit, delete, reorder,
// series conversion promotion, and bulk-edit metadata invariants against real dataStore/IndexedDB.

import 'fake-indexeddb/auto';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { deleteApp, initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { doc, getDoc, writeBatch } from '../src/lib/dataStore';
import { LOCAL_WORKSPACE_UID } from '../src/lib/storage/localDatabase';
import type { SegmentTask } from '../src/types/tasks';
import {
  commitBulkTaskEdits,
  commitRecurringSeriesChange,
  commitRepeatingSubtaskAdd,
  commitRepeatingSubtaskDelete,
  commitRepeatingSubtaskEdit,
  commitRepeatingSubtaskReorder,
  type TaskCommandContext,
} from '../src/utils/taskCommands';
import {
  getRecurrenceOccurrenceId,
  getRecurrenceSubtaskId,
  projectRecurringTasks,
} from '../src/utils/taskRecurrence';

Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });

const app = initializeApp({ projectId: 'repeating-subtask-cmd-tests', apiKey: 'test', appId: 'test' }, 'repeating-subtask-cmd-tests');
const database = getFirestore(app);
const day0 = '2026-12-28';
const day1 = '2026-12-29';
const todayId = '2026-12-30';
const tomorrowId = '2026-12-31';
const dayAfter = '2027-01-01';

const ref = (id: string) => doc(database, 'users', LOCAL_WORKSPACE_UID, 'segmentTasks', id);
const readTask = async (id: string) => {
  const snap = await getDoc(ref(id));
  return snap.exists() ? ({ ...snap.data(), id } as SegmentTask) : undefined;
};
const ctx = (stored: SegmentTask[]): TaskCommandContext => ({
  database,
  workspaceUid: LOCAL_WORKSPACE_UID,
  todayId,
  getStoredTasks: () => stored,
  isCurrentWorkspace: () => true,
});
const makeTask = (id: string, overrides: Partial<SegmentTask> = {}): SegmentTask => ({
  id,
  title: id,
  dateId: todayId,
  status: 'pending',
  segmentId: '',
  segmentName: '',
  createdAt: `${day0}T08:00:00Z`,
  order: 0,
  ...overrides,
});
const seed = async (items: SegmentTask[]) => {
  const batch = writeBatch(database);
  for (const { id, ...data } of items) batch.set(ref(id), data);
  await batch.commit();
};

after(() => deleteApp(app));

test('commitRepeatingSubtaskAdd occurrence scope materializes projected parent, strips forbidden fields, and never leaks to tomorrow', async () => {
  const root = makeTask('add-occ-root', {
    dateId: day0,
    categoryId: 'cat-health',
    priority: 1,
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'add-occ-root',
  });
  await seed([root]);

  const occId = getRecurrenceOccurrenceId(root.id, tomorrowId);
  const res = await commitRepeatingSubtaskAdd(
    ctx([root]),
    occId,
    {
      title: 'One-off stretch',
      estimatedMinutes: 10,
      categoryId: 'cat-should-strip',
      priority: 3,
      estimateMode: 'sum_with_subtasks',
      recurrence: { type: 'daily' },
    },
    'occurrence',
    'add-occ-child',
  );

  const savedParent = await readTask(occId);
  const savedChild = await readTask('add-occ-child');
  assert.ok(savedParent, 'projected parent occurrence must be materialized before attaching child');
  assert.ok(savedChild);
  assert.equal(savedChild.parentTaskId, occId);
  assert.equal(savedChild.dateId, tomorrowId);
  assert.equal(savedChild.recurrenceException, true);
  assert.equal(savedChild.isTemplateSubtask, undefined);
  assert.equal(savedChild.categoryId, undefined);
  assert.equal(savedChild.priority, undefined);
  assert.equal(savedChild.estimateMode, undefined);
  assert.equal(savedChild.recurrence, undefined);
  assert.equal(res.undo.changes.length, 0);

  const projected = projectRecurringTasks([root, savedParent, savedChild], [tomorrowId, dayAfter], todayId, true);
  assert.equal(projected.some((t) => t.id === 'add-occ-child' && t.parentTaskId === occId), true);
  const dayAfterParentId = getRecurrenceOccurrenceId(root.id, dayAfter);
  assert.equal(projected.some((t) => t.parentTaskId === dayAfterParentId), false, 'one-off subtask must not leak to later days');
});

test('commitRepeatingSubtaskAdd future and series scopes stamp template metadata and mirror onto saved pending occurrences', async () => {
  const root = makeTask('add-tpl-root', {
    dateId: day0,
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'add-tpl-root',
  });
  const savedPast = makeTask(getRecurrenceOccurrenceId(root.id, day1), {
    dateId: day1,
    recurrenceSeriesId: root.id,
    recurrenceDateId: day1,
    recurrence: { type: 'daily', parentSeriesId: root.id },
  });
  const savedToday = makeTask(getRecurrenceOccurrenceId(root.id, todayId), {
    dateId: todayId,
    recurrenceSeriesId: root.id,
    recurrenceDateId: todayId,
    recurrence: { type: 'daily', parentSeriesId: root.id },
  });
  await seed([root, savedPast, savedToday]);

  await commitRepeatingSubtaskAdd(
    ctx([root, savedPast, savedToday]),
    savedToday.id,
    { title: 'Warm up', estimatedMinutes: 8, categoryId: 'bad-cat', priority: 2 },
    'future',
    'add-tpl-future',
  );

  const tpl = await readTask('add-tpl-future');
  assert.ok(tpl);
  assert.equal(tpl.isTemplateSubtask, true);
  assert.equal(tpl.parentTaskId, root.id);
  assert.equal(tpl.recurrenceSeriesId, root.id);
  assert.equal(tpl.effectiveFromDate, todayId);
  assert.equal(tpl.categoryId, undefined);
  assert.equal(tpl.priority, undefined);

  assert.equal(await readTask(getRecurrenceSubtaskId(savedPast.id, tpl.id)), undefined, 'past pending occurrence must remain untouched for future scope');
  const mirroredToday = await readTask(getRecurrenceSubtaskId(savedToday.id, tpl.id));
  assert.ok(mirroredToday, 'saved pending occurrence at/after effectiveFromDate must receive mirrored subtask');
  assert.equal(mirroredToday.recurrenceSourceSubtaskId, tpl.id);
  assert.equal(mirroredToday.isTemplateSubtask, undefined);

  await commitRepeatingSubtaskAdd(
    ctx([root, savedPast, savedToday, tpl, mirroredToday]),
    savedToday.id,
    { title: 'Full series step' },
    'series',
    'add-tpl-series',
  );

  const seriesTpl = await readTask('add-tpl-series');
  assert.equal(seriesTpl?.effectiveFromDate, day0);
  assert.ok(await readTask(getRecurrenceSubtaskId(savedPast.id, 'add-tpl-series')), 'series scope must mirror onto earlier pending occurrence too');
});

test('commitRepeatingSubtaskEdit future scope splits template, preserves endedFromDate, retires old saved copy without duplicates', async () => {
  const root = makeTask('edit-split-root', {
    dateId: day0,
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'edit-split-root',
  });
  const tpl = makeTask('edit-split-tpl', {
    title: 'Old step',
    dateId: day0,
    parentTaskId: root.id,
    isTemplateSubtask: true,
    recurrenceSeriesId: root.id,
    effectiveFromDate: day0,
    endedFromDate: '2027-01-10',
    templateOrder: 0,
    estimatedMinutes: 5,
  });
  const savedTodayParent = makeTask(getRecurrenceOccurrenceId(root.id, todayId), {
    dateId: todayId,
    recurrenceSeriesId: root.id,
    recurrenceDateId: todayId,
    recurrence: { type: 'daily', parentSeriesId: root.id },
  });
  const savedTodaySub = makeTask(getRecurrenceSubtaskId(savedTodayParent.id, tpl.id), {
    title: 'Old step',
    dateId: todayId,
    parentTaskId: savedTodayParent.id,
    recurrenceSourceSubtaskId: tpl.id,
    estimatedMinutes: 5,
  });
  const savedTomorrowParent = makeTask(getRecurrenceOccurrenceId(root.id, tomorrowId), {
    dateId: tomorrowId,
    recurrenceSeriesId: root.id,
    recurrenceDateId: tomorrowId,
    recurrence: { type: 'daily', parentSeriesId: root.id },
  });
  const savedCustomTomorrowSub = makeTask(getRecurrenceSubtaskId(savedTomorrowParent.id, tpl.id), {
    title: 'Custom tomorrow override',
    dateId: tomorrowId,
    parentTaskId: savedTomorrowParent.id,
    recurrenceSourceSubtaskId: tpl.id,
    recurrenceException: true,
  });
  await seed([root, tpl, savedTodayParent, savedTodaySub, savedTomorrowParent, savedCustomTomorrowSub]);

  const undo = await commitRepeatingSubtaskEdit(
    ctx([root, tpl, savedTodayParent, savedTodaySub, savedTomorrowParent, savedCustomTomorrowSub]),
    savedTodaySub.id,
    { title: 'Updated step', estimatedMinutes: 15, categoryId: 'forbidden', priority: 1 },
    'future',
  );

  const oldTpl = await readTask(tpl.id);
  assert.equal(oldTpl?.title, 'Old step', 'original template title must stay intact for past history');
  assert.equal(oldTpl?.endedFromDate, todayId);

  const oldTodayCopy = await readTask(savedTodaySub.id);
  assert.ok(oldTodayCopy?.deletedAt, 'old saved un-overridden recsub copy must be retired so replacement projects once without duplicates');

  const customTomorrow = await readTask(savedCustomTomorrowSub.id);
  assert.equal(customTomorrow?.deletedAt, undefined, 'customized occurrence override must be preserved');
  assert.equal(customTomorrow?.title, 'Custom tomorrow override');

  const replacementChange = undo.changes.find((change) => change.id !== tpl.id && change.id !== savedTodaySub.id);
  assert.ok(replacementChange, 'replacement template creation must be tracked in undo changes');
  const replacement = await readTask(replacementChange.id);
  assert.ok(replacement);
  assert.equal(replacement.title, 'Updated step');
  assert.equal(replacement.estimatedMinutes, 15);
  assert.equal(replacement.effectiveFromDate, todayId);
  assert.equal(replacement.endedFromDate, '2027-01-10', 'existing future end date must be preserved on split');
  assert.equal(replacement.categoryId, undefined);
  assert.equal(replacement.priority, undefined);

  const allDocs = [root, oldTpl!, replacement, savedTodayParent, oldTodayCopy!];
  const projectedToday = projectRecurringTasks(allDocs, [todayId, dayAfter], todayId, true);
  const todayChildren = projectedToday.filter((t) => t.parentTaskId === savedTodayParent.id);
  assert.equal(todayChildren.length, 1, 'today must display exactly one updated subtask with zero duplicates');
  assert.equal(todayChildren[0].title, 'Updated step');

  const dayAfterChildren = projectedToday.filter((t) => t.parentTaskId === getRecurrenceOccurrenceId(root.id, dayAfter));
  assert.equal(dayAfterChildren.length, 1);
  assert.equal(dayAfterChildren[0].title, 'Updated step');

  const projectedPast = projectRecurringTasks(allDocs, [day1], todayId, true);
  const pastChildren = projectedPast.filter((t) => t.parentTaskId === getRecurrenceOccurrenceId(root.id, day1));
  assert.equal(pastChildren.length, 0, 'past days before todayId are non-projected history');
});

test('commitRepeatingSubtaskEdit future scope splits legacy template subtask lacking effectiveFromDate', async () => {
  const root = makeTask('edit-legacy-root', {
    dateId: day0,
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'edit-legacy-root',
  });
  const legacyTpl = makeTask('edit-legacy-tpl', {
    title: 'Legacy step',
    dateId: day0,
    parentTaskId: root.id,
    isTemplateSubtask: true,
    recurrenceSeriesId: root.id,
    // Intentionally omit effectiveFromDate to mirror pre-migration documents.
  });
  await seed([root, legacyTpl]);

  const projectedSubId = getRecurrenceSubtaskId(getRecurrenceOccurrenceId(root.id, tomorrowId), legacyTpl.id);
  const undo = await commitRepeatingSubtaskEdit(
    ctx([root, legacyTpl]),
    projectedSubId,
    { title: 'Renamed legacy' },
    'future',
  );

  const savedOld = await readTask(legacyTpl.id);
  assert.equal(savedOld?.title, 'Legacy step', 'legacy template must not be rewritten for earlier dates');
  assert.equal(savedOld?.endedFromDate, tomorrowId);
  assert.ok(undo.changes.some((change) => change.id !== legacyTpl.id));
});

test('commitRepeatingSubtaskDelete handles occurrence suppression, root shift, future stop, and series delete', async () => {
  const root = makeTask('del-root', {
    dateId: todayId,
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'del-root',
  });
  const tplA = makeTask('del-tpl-a', {
    title: 'Step A',
    dateId: todayId,
    parentTaskId: root.id,
    isTemplateSubtask: true,
    recurrenceSeriesId: root.id,
    effectiveFromDate: todayId,
    templateOrder: 0,
  });
  const tplB = makeTask('del-tpl-b', {
    title: 'Step B',
    dateId: todayId,
    parentTaskId: root.id,
    isTemplateSubtask: true,
    recurrenceSeriesId: root.id,
    effectiveFromDate: todayId,
    templateOrder: 1,
  });
  await seed([root, tplA, tplB]);

  // 1) Occurrence delete on a future projected recsub suppresses only that occurrence.
  const tomorrowParentId = getRecurrenceOccurrenceId(root.id, tomorrowId);
  const tomorrowSubAId = getRecurrenceSubtaskId(tomorrowParentId, tplA.id);
  await commitRepeatingSubtaskDelete(ctx([root, tplA, tplB]), tomorrowSubAId, 'occurrence');
  const savedTomorrowParent = await readTask(tomorrowParentId);
  assert.deepEqual(savedTomorrowParent?.recurrenceSuppressedSubtaskIds, [tplA.id]);

  const projectedAfterOccDelete = projectRecurringTasks([root, tplA, tplB, savedTomorrowParent!], [tomorrowId, dayAfter], todayId, true);
  assert.equal(projectedAfterOccDelete.some((t) => t.parentTaskId === tomorrowParentId && t.recurrenceSourceSubtaskId === tplA.id), false);
  assert.equal(projectedAfterOccDelete.some((t) => t.parentTaskId === getRecurrenceOccurrenceId(root.id, dayAfter) && t.recurrenceSourceSubtaskId === tplA.id), true);

  // 2) Occurrence delete on the root day shifts effectiveFromDate to tomorrow instead of trashing the template.
  await commitRepeatingSubtaskDelete(ctx([root, tplA, tplB]), tplB.id, 'occurrence');
  assert.equal((await readTask(tplB.id))?.effectiveFromDate, tomorrowId);
  assert.equal((await readTask(tplB.id))?.deletedAt, undefined);

  // 3) Future delete after effectiveFromDate sets endedFromDate without deleting history.
  const dayAfterSubAId = getRecurrenceSubtaskId(getRecurrenceOccurrenceId(root.id, dayAfter), tplA.id);
  await commitRepeatingSubtaskDelete(ctx([root, tplA, tplB]), dayAfterSubAId, 'future');
  assert.equal((await readTask(tplA.id))?.endedFromDate, dayAfter);
  assert.equal((await readTask(tplA.id))?.deletedAt, undefined);

  // 4) Series delete trashes the template completely.
  await commitRepeatingSubtaskDelete(ctx([root, tplA, tplB]), tplB.id, 'series');
  assert.ok((await readTask(tplB.id))?.deletedAt);
});

test('commitRepeatingSubtaskReorder materializes projected parent on occurrence scope and updates templateOrder for future/series', async () => {
  const root = makeTask('reorder-root', {
    dateId: day0,
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'reorder-root',
  });
  const first = makeTask('reorder-first', {
    dateId: day0,
    parentTaskId: root.id,
    isTemplateSubtask: true,
    recurrenceSeriesId: root.id,
    effectiveFromDate: day0,
    templateOrder: 0,
    order: 0,
  });
  const second = makeTask('reorder-second', {
    dateId: day0,
    parentTaskId: root.id,
    isTemplateSubtask: true,
    recurrenceSeriesId: root.id,
    effectiveFromDate: day0,
    templateOrder: 1,
    order: 1,
  });
  await seed([root, first, second]);

  const tomorrowParentId = getRecurrenceOccurrenceId(root.id, tomorrowId);
  const subFirst = getRecurrenceSubtaskId(tomorrowParentId, first.id);
  const subSecond = getRecurrenceSubtaskId(tomorrowParentId, second.id);

  await commitRepeatingSubtaskReorder(ctx([root, first, second]), tomorrowParentId, [subSecond, subFirst], 'occurrence');
  assert.ok(await readTask(tomorrowParentId), 'projected parent must be saved before day-only child order overrides');
  assert.equal((await readTask(subSecond))?.order, 0);
  assert.equal((await readTask(subSecond))?.recurrenceException, true);
  assert.equal((await readTask(subFirst))?.order, 1);
  assert.equal((await readTask(first.id))?.templateOrder, 0, 'occurrence reorder must not mutate templateOrder');

  await commitRepeatingSubtaskReorder(ctx([root, first, second]), root.id, [second.id, first.id], 'series');
  assert.equal((await readTask(second.id))?.templateOrder, 0);
  assert.equal((await readTask(second.id))?.order, 0);
  assert.equal((await readTask(first.id))?.templateOrder, 1);
  assert.equal((await readTask(first.id))?.order, 1);
});

test('converting parent with subtasks to repeat promotes only active children and strips forbidden fields', async () => {
  const parent = makeTask('convert-parent', {
    dateId: todayId,
    categoryId: 'cat-work',
    priority: 1,
  });
  const activeChild = makeTask('convert-active', {
    parentTaskId: parent.id,
    dateId: todayId,
    status: 'pending',
    categoryId: 'stale-child-cat',
    priority: 3,
    estimateMode: 'sum_with_subtasks',
  });
  const droppedChild = makeTask('convert-dropped', {
    parentTaskId: parent.id,
    dateId: todayId,
    status: 'dropped',
  });
  await seed([parent, activeChild, droppedChild]);

  await commitRecurringSeriesChange(ctx([parent, activeChild, droppedChild]), parent.id, { type: 'daily' }, 'series');
  const savedActive = await readTask(activeChild.id);
  const savedDropped = await readTask(droppedChild.id);
  assert.equal(savedActive?.isTemplateSubtask, true);
  assert.equal(savedActive?.recurrenceSeriesId, parent.id);
  assert.equal(savedActive?.effectiveFromDate, todayId);
  assert.equal(savedActive?.categoryId, undefined);
  assert.equal(savedActive?.priority, undefined);
  assert.equal(savedActive?.estimateMode, undefined);
  assert.equal(savedDropped?.isTemplateSubtask, undefined, 'dropped children must not be promoted to repeating templates');
});

test('commitBulkTaskEdits strips forbidden inherited and template fields from subtasks while applying them to root tasks', async () => {
  const parent = makeTask('bulk-parent', { dateId: todayId, categoryId: 'old-cat', priority: 3 });
  const child = makeTask('bulk-child', { dateId: todayId, parentTaskId: parent.id, estimatedMinutes: 10 });
  await seed([parent, child]);

  await commitBulkTaskEdits(
    ctx([parent, child]),
    [parent.id, child.id],
    {
      categoryId: 'new-cat',
      priority: 1,
      estimatedMinutes: 25,
    },
  );

  const savedParent = await readTask(parent.id);
  const savedChild = await readTask(child.id);
  assert.equal(savedParent?.categoryId, 'new-cat');
  assert.equal(savedParent?.priority, 1);
  assert.equal(savedParent?.estimatedMinutes, 25);
  assert.equal(savedChild?.estimatedMinutes, 25);
  assert.equal(savedChild?.categoryId, undefined, 'bulk edit must never write categoryId onto a subtask');
  assert.equal(savedChild?.priority, undefined, 'bulk edit must never write priority onto a subtask');
});
