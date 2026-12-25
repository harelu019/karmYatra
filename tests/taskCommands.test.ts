import 'fake-indexeddb/auto';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { deleteApp, initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { activateAccountSync, doc, getDoc, setDoc, updateDoc, writeBatch } from '../src/lib/dataStore';
import { LOCAL_WORKSPACE_UID, readAccountOutbox } from '../src/lib/storage/localDatabase';
import type { SegmentTask } from '../src/types/tasks';
import {
  assertExpectedTaskFields,
  commitBulkTaskEdits,
  commitRecurringSeriesChange,
  commitRecurringTaskEdits,
  commitTaskChanges,
  commitTaskStatuses,
  getProjectedTaskKey,
  getTaskMoveFields,
  persistProjectedTask,
  replayTaskChanges,
  type TaskCommandContext,
} from '../src/utils/taskCommands';
import { reconcileTaskOrder, taskEditFields } from '../src/utils/taskCommandRules';
import { getRecurrenceOccurrenceId, projectRecurringTasks } from '../src/utils/taskRecurrence';

Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
const app = initializeApp({ projectId: 'task-command-tests', apiKey: 'test', appId: 'test' }, 'task-command-tests');
const database = getFirestore(app);
const todayId = '2026-11-11';
const nextDay = '2026-11-12';
const followingDay = '2026-11-13';
const ref = (id: string) => doc(database, 'users', LOCAL_WORKSPACE_UID, 'segmentTasks', id);
const snapshot = async (id: string) => (await getDoc(ref(id))).data();
const context = (stored: SegmentTask[], workspaceUid = LOCAL_WORKSPACE_UID): TaskCommandContext => ({
  database, workspaceUid, todayId, getStoredTasks: () => stored, isCurrentWorkspace: () => true,
});
const task = (id: string, overrides: Partial<SegmentTask> = {}): SegmentTask => ({
  id, title: id, dateId: todayId, status: 'pending', segmentId: '', segmentName: '',
  createdAt: todayId + 'T10:00:00Z', ...overrides,
});
const create = async (items: SegmentTask[]) => {
  const batch = writeBatch(database);
  for (const { id, ...data } of items) batch.set(ref(id), data);
  await batch.commit();
};

after(() => deleteApp(app));

test('bulk fields overwrite mixed values and replay together as one task action', async () => {
  const first = task('bulk-fields-first', { categoryId: 'physics', priority: 1, dueDate: nextDay, estimatedMinutes: 15 });
  const second = task('bulk-fields-second', { categoryId: 'maths', priority: 3, scheduledTime: '09:30', reminderEnabled: false });
  await create([first, second]);
  const commands = context([first, second]);
  const ids = [first.id, second.id];
  const edits = { categoryId: null, goalId: 'revision', priority: 2 as const, reminderMinutesBefore: 15 as const, estimatedMinutes: 30 };
  await assert.rejects(commitBulkTaskEdits(commands, [...ids, 'bulk-fields-missing'], edits), /no longer available/);
  assert.equal((await snapshot(first.id))?.categoryId, 'physics');
  await assert.rejects(commitBulkTaskEdits(commands, ids, { dateId: '2026-11-31' }), /valid planned date/);
  await assert.rejects(commitBulkTaskEdits(commands, ids, { estimatedMinutes: 3.5 }), /whole number/);
  const action = await commitBulkTaskEdits(commands, ids, edits);
  assert.equal(action.changes.length, 2);
  for (const id of ids) {
    const saved = await snapshot(id);
    assert.equal(saved?.categoryId, undefined);
    assert.equal(saved?.goalId, 'revision');
    assert.equal(saved?.priority, 2);
    assert.equal(saved?.estimatedMinutes, 30);
    assert.equal(saved?.reminderMinutesBefore, 15);
  }
  assert.equal((await snapshot(first.id))?.dueDate, nextDay);
  assert.equal((await snapshot(second.id))?.scheduledTime, '09:30');
  assert.equal((await snapshot(second.id))?.reminderEnabled, false);
  assert.equal((await commitBulkTaskEdits(commands, ids, edits)).changes.length, 0);
  const redo = await replayTaskChanges(commands, action);
  assert.equal((await snapshot(first.id))?.priority, 1);
  assert.equal((await snapshot(first.id))?.categoryId, 'physics');
  assert.equal((await snapshot(second.id))?.estimatedMinutes, undefined);
  assert.equal((await snapshot(second.id))?.categoryId, 'maths');
  await replayTaskChanges(commands, redo);
  assert.equal((await snapshot(first.id))?.categoryId, undefined);
  assert.equal((await snapshot(second.id))?.estimatedMinutes, 30);
});

test('bulk repeat scopes retain earlier occurrences and overwrite the chosen future from the earliest selected date', async () => {
  const root = task('bulk-future-root', { categoryId: 'original', recurrence: { type: 'daily' } });
  const later = task(getRecurrenceOccurrenceId(root.id, followingDay), {
    dateId: followingDay, recurrenceSeriesId: root.id, recurrenceFieldOverrides: ['categoryId'], categoryId: 'customized',
  });
  const oneTime = task('bulk-future-one-time', { categoryId: 'old' });
  await create([root, later, oneTime]);
  const commands = context([root, later, oneTime]);
  const projected = getRecurrenceOccurrenceId(root.id, nextDay);
  const ids = [later.id, projected, oneTime.id];
  const edits = { categoryId: 'combined', recurrence: { type: 'weekdays' } } as const;
  await assert.rejects(commitBulkTaskEdits(commands, ids, edits), /which repeat occurrences/);
  assert.equal((await snapshot(oneTime.id))?.categoryId, 'old');
  const action = await commitBulkTaskEdits(commands, ids, edits, 'future');
  assert.equal(action.changes.length, 4);
  const savedRoot = await snapshot(root.id);
  assert.equal(savedRoot?.categoryId, 'original');
  assert.equal(savedRoot?.recurrenceRules.at(-1).fromDate, nextDay);
  assert.equal(savedRoot?.recurrenceRules.at(-1).rule.type, 'weekdays');
  assert.equal(savedRoot?.recurrenceFieldChanges.at(-1).fields.categoryId, 'combined');
  assert.equal((await snapshot(later.id))?.categoryId, 'combined');
  assert.deepEqual((await snapshot(later.id))?.recurrenceFieldOverrides, []);
  assert.equal((await snapshot(projected))?.categoryId, 'combined');
  assert.equal((await snapshot(oneTime.id))?.recurrenceRules.at(-1).rule.type, 'weekdays');
  const redo = await replayTaskChanges(commands, action);
  assert.equal((await snapshot(root.id))?.recurrenceRules, undefined);
  assert.equal((await snapshot(later.id))?.categoryId, 'customized');
  assert.deepEqual((await snapshot(later.id))?.recurrenceFieldOverrides, ['categoryId']);
  await replayTaskChanges(commands, redo);
  assert.equal((await snapshot(later.id))?.categoryId, 'combined');
});

test('selected-occurrence bulk changes keep the series baseline when editing its root and a projected task', async () => {
  const root = task('bulk-occurrence-root', { priority: 1, recurrence: { type: 'daily' } });
  await create([root]);
  const projected = getRecurrenceOccurrenceId(root.id, nextDay);
  const commands = context([root]);
  const action = await commitBulkTaskEdits(commands, [root.id, projected], { priority: 3, recurrence: null }, 'occurrence');
  assert.equal(action.changes.length, 2);
  const records = await Promise.all([root.id, projected].map(async (id) => ({ ...await snapshot(id), id } as SegmentTask)));
  assert.ok(records.every((item) => item.priority === 3 && item.recurrenceException && !item.recurrence));
  const upcoming = projectRecurringTasks(records, [followingDay], todayId);
  assert.equal(upcoming[0]?.priority, 1);
  assert.equal(upcoming[0]?.recurrence?.type, 'daily');
});

test('single and bulk completion share persisted checklist, history, and repeat behavior while offline', async () => {
  const subtasks = [{ id: 'check', title: 'Review', completed: false }];
  const one = task('single-series', { subtasks, recurrence: { type: 'daily' } });
  const two = task('bulk-series', { subtasks, recurrence: { type: 'daily' } });
  const plain = task('bulk-plain', { subtasks });
  await create([one, two, plain]);
  const commands = context([one, two, plain]);
  const single = await commitTaskStatuses(commands, [one.id], 'finished', 'Complete');
  const bulk = await commitTaskStatuses(commands, [two.id, plain.id, plain.id], 'finished', 'Complete');
  assert.equal(single.changes.length, 1);
  assert.equal(bulk.changes.length, 2);
  for (const item of [one, two, plain]) {
    const record = await snapshot(item.id);
    assert.equal(record?.status, 'finished');
    assert.deepEqual(record?.subtasks, [{ ...subtasks[0], completed: true }]);
    assert.deepEqual(record?.completionDates, [record?.completedAt]);
  }
  for (const item of [one, two]) {
    const next = await snapshot(getRecurrenceOccurrenceId(item.id, nextDay));
    assert.equal(next?.status, 'pending');
    assert.deepEqual(next?.subtasks, subtasks);
  }
  const retry = await commitTaskStatuses(commands, [two.id, plain.id], 'finished', 'Complete');
  assert.equal(retry.changes.length, 0);
  assert.equal((await snapshot(two.id))?.completionDates.length, 1);
});

test('projected writes are atomic, re-read the current rule, and retry without a second completion', async () => {
  const root = task('projected-series', { recurrence: { type: 'daily' } });
  await create([root]);
  const id = getRecurrenceOccurrenceId(root.id, nextDay);
  const commands = context([root]);
  assert.deepEqual(getProjectedTaskKey(id), { seriesId: root.id, dateId: nextDay });
  assert.equal(getProjectedTaskKey('rec_projected-series_2026-02-29'), undefined);
  assert.equal(await snapshot(id), undefined);
  await assert.rejects(commitTaskStatuses(commands, [id, 'missing-task'], 'finished', 'Complete'), /no longer available/);
  assert.equal(await snapshot(id), undefined);

  await updateDoc(ref(root.id), { recurrenceRules: [{ fromDate: todayId, rule: null }] });
  await assert.rejects(commitTaskStatuses(commands, [id], 'finished', 'Complete'), /no longer available/);
  assert.equal(await snapshot(id), undefined);

  await updateDoc(ref(root.id), { recurrenceRules: [{ fromDate: todayId, rule: { type: 'daily' } }] });
  const results = await Promise.all(Array.from({ length: 4 }, () =>
    commitTaskStatuses(commands, [id], 'finished', 'Complete')));
  assert.equal(results.filter((result) => result.changes.length).length, 1);
  assert.equal((await snapshot(id))?.completionDates.length, 1);
  assert.equal((await snapshot(getRecurrenceOccurrenceId(root.id, followingDay)))?.status, 'pending');
});

test('explicit focus creates the canonical occurrence once and series edits preserve the chosen scope', async () => {
  const root = task('focus-series', { recurrence: { type: 'daily' }, status: 'finished' });
  await create([root]);
  const commands = context([root]);
  const id = getRecurrenceOccurrenceId(root.id, nextDay);
  const [first, second] = await Promise.all([persistProjectedTask(commands, id), persistProjectedTask(commands, id)]);
  assert.deepEqual(first, second);
  assert.equal((await snapshot(id))?.dateId, nextDay);

  const future = await commitRecurringSeriesChange(commands, root.id, { type: 'interval', intervalDays: 2 }, nextDay);
  assert.equal(future.changes.length, 1);
  assert.deepEqual((await snapshot(root.id))?.recurrenceRules, [
    { fromDate: todayId, rule: { type: 'daily' } },
    { fromDate: nextDay, rule: { type: 'interval', intervalDays: 2 }, preserveBeforeDate: todayId },
  ]);
  assert.equal((await snapshot(root.id))?.status, 'finished');
  await replayTaskChanges(commands, future);
  assert.equal((await snapshot(root.id))?.recurrenceRules, undefined);
  assert.equal((await snapshot(id))?.dateId, nextDay);
});

test('undo restores committed fields, while a later edit without a mutation token still prevents stale replay', async () => {
  const item = task('undo', { notes: 'old', subtasks: [{ id: 'subtask', title: 'Review', completed: false }] });
  await create([item]);
  const commands = context([item]);
  const action = await commitTaskStatuses(commands, [item.id], 'finished', 'Complete');
  await updateDoc(ref(item.id), { notes: 'unrelated edit' });
  const redo = await replayTaskChanges(commands, action);
  assert.equal((await snapshot(item.id))?.status, 'pending');
  assert.equal((await snapshot(item.id))?.notes, 'unrelated edit');
  assert.equal((await snapshot(item.id))?.subtasks[0].completed, false);
  const undo = await replayTaskChanges(commands, redo);
  assert.equal((await snapshot(item.id))?.status, 'finished');
  await updateDoc(ref(item.id), { subtasks: [] });
  await assert.rejects(replayTaskChanges(commands, undo), /changed again/);
  assert.deepEqual((await snapshot(item.id))?.subtasks, []);
});

test('dirty-field guards preserve unrelated data and reject conflicting writes', async () => {
  const item = task('conflict', { notes: 'saved notes' });
  await create([item]);
  const commands = context([item]);
  await updateDoc(ref(item.id), { notes: 'another window' });
  await commitTaskChanges(commands, [item.id], 'Update', ([current]) => {
    assertExpectedTaskFields(current, { title: item.title });
    return new Map([[item.id, { title: 'A new title' }]]);
  });
  await assert.rejects(commitTaskChanges(commands, [item.id], 'Update', ([current]) => {
    assertExpectedTaskFields(current, { notes: item.notes });
    return new Map([[item.id, { notes: 'stale draft' }]]);
  }), /changed elsewhere/);
  assert.equal((await snapshot(item.id))?.title, 'A new title');
  assert.equal((await snapshot(item.id))?.notes, 'another window');
  assert.throws(() => taskEditFields({ title: '  ' }, false), /title/);
  assert.throws(() => taskEditFields({ dueDate: '2026-02-29' }, false), /valid due date/);
});

test('cross-day moves preserve the repeat slot and start time, reconcile templates, and protect moved peers', async () => {
  const root = task('move-series', {
    recurrence: { type: 'daily' }, segmentId: 'previous', segmentName: 'Previous',
    linkedTemplateId: 'template', linkedTemplateName: 'Study', resolved: true,
    scheduledTime: '09:30', dueDate: '2026-11-20',
  });
  const blockDay = '2026-11-18';
  const templatesRef = doc(database, 'users', LOCAL_WORKSPACE_UID, 'habitTemplates', 'main');
  const dayRef = doc(database, 'users', LOCAL_WORKSPACE_UID, 'dailyHabits', blockDay);
  await setDoc(templatesRef, { segmentTemplates: [{ id: 'template', name: 'Study' }] });
  await setDoc(dayRef, { segments: [{ id: 'destination', name: 'Study' }] });
  await create([root]);
  const naturalId = getRecurrenceOccurrenceId(root.id, blockDay);
  const natural = projectRecurringTasks([root], [blockDay], todayId).find((item) => item.id === naturalId)!;
  await create([natural]);
  const commands = context([root, natural]);
  const move = (ctx: TaskCommandContext, ids: string[], date: string) =>
    commitTaskChanges(ctx, ids, 'Move', (items, _, tx) => getTaskMoveFields(ctx, tx, items, date, false));

  const action = await move(commands, [root.id], blockDay);
  const moved = { ...await snapshot(root.id), id: root.id } as SegmentTask;
  assert.equal(moved.dateId, blockDay);
  assert.equal(moved.recurrenceDateId, todayId);
  assert.equal(moved.segmentId, 'destination');
  assert.equal(moved.resolved, true);
  assert.equal(moved.scheduledTime, '09:30');
  assert.equal(moved.dueDate, '2026-11-20');
  assert.deepEqual(projectRecurringTasks([moved, natural], [blockDay], todayId).map((item) => item.id), [root.id]);
  const other = getRecurrenceOccurrenceId(root.id, nextDay);
  await assert.rejects(move(context([moved, natural]), [other], blockDay), /already uses that day/);
  assert.equal(await snapshot(other), undefined);
  await replayTaskChanges(commands, action);
  assert.equal((await snapshot(root.id))?.dateId, todayId);
  assert.equal((await snapshot(root.id))?.segmentId, 'previous');
});

test('reorder reconciles removed rows and leaves hidden or newly inserted slots in place', () => {
  const a = task('a', { order: 0 });
  const hidden = task('hidden', { order: 1 });
  const b = task('b', { order: 2 });
  const newTask = task('new', { order: -1 });
  assert.deepEqual([...reconcileTaskOrder([newTask, a, hidden, b], ['b', 'removed', 'a'])], [
    ['b', { order: 0 }], ['a', { order: 2 }],
  ]);
});

test('the transaction limit includes generated repeats, with no partial completion at the limit', async () => {
  const roots = Array.from({ length: 226 }, (_, index) =>
    task('limit-' + index, { recurrence: { type: 'daily' } }));
  await create(roots);
  const commands = context(roots);
  await assert.rejects(commitTaskStatuses(commands, roots.map(({ id }) => id), 'finished', 'Complete'), /450 changes/);
  assert.equal((await snapshot(roots[0].id))?.status, 'pending');
  assert.equal((await snapshot(roots.at(-1)!.id))?.status, 'pending');
  assert.equal(await snapshot(getRecurrenceOccurrenceId(roots[0].id, nextDay)), undefined);
});

test('cloud and device task mutations run offline with workspace and availability guards', async () => {
  activateAccountSync(database, 'cloud-user');
  await assert.rejects(commitTaskStatuses(context([], 'cloud-user'), ['unknown'], 'finished', 'Complete'), /no longer available/);
  const cloudItem = task('cloud-offline-item');
  activateAccountSync(database, 'cloud-user');
  const { id: cloudId, ...cloudData } = cloudItem;
  const cloudRef = doc(database, 'users', 'cloud-user', 'segmentTasks', cloudId);
  await setDoc(cloudRef, cloudData);
  const cloudCmds = context([cloudItem], 'cloud-user');
  const action = await commitTaskStatuses(cloudCmds, [cloudItem.id], 'finished', 'Complete');
  assert.equal(action.changes.length, 1);
  assert.equal(action.changes[0]?.after?.status, 'finished');
  assert.equal((await getDoc(cloudRef)).data()?.status, 'finished');
  activateAccountSync(database, null);
  const inactiveWorkspace = { ...context([]), isCurrentWorkspace: () => false };
  await assert.rejects(commitTaskStatuses(inactiveWorkspace, ['unknown'], 'finished', 'Complete'), /workspace changed/);
});

test('repeating task field edits support only this, this and future, entire series, and all except this with undo', async () => {
  const day4 = '2026-11-14';
  const root = task('scoped-edit-series', {
    title: 'Original Study',
    notes: 'Original notes',
    estimatedMinutes: 30,
    recurrence: { type: 'daily' },
  });
  const day2Id = getRecurrenceOccurrenceId(root.id, nextDay);
  const day3Id = getRecurrenceOccurrenceId(root.id, followingDay);
  const day4Id = getRecurrenceOccurrenceId(root.id, day4);
  const day2 = { ...root, id: day2Id, dateId: nextDay, recurrenceDateId: nextDay, recurrenceSeriesId: root.id, recurrence: { type: 'daily' as const, parentSeriesId: root.id } };
  const day3 = { ...root, id: day3Id, dateId: followingDay, recurrenceDateId: followingDay, recurrenceSeriesId: root.id, recurrence: { type: 'daily' as const, parentSeriesId: root.id }, status: 'finished' as const };
  await create([root, day2, day3]);

  // 1. Editing root with scope 'occurrence' updates only root and keeps future projections intact.
  const undoRootOnly = await commitRecurringTaskEdits(context([root, day2, day3]), root.id, { title: 'Root Only' }, 'occurrence');
  const rootAfterOnly = { ...await snapshot(root.id), id: root.id } as SegmentTask;
  assert.equal(rootAfterOnly.title, 'Root Only');
  assert.equal((await snapshot(day2Id))?.title, 'Original Study');
  assert.equal(projectRecurringTasks([rootAfterOnly], [day4], todayId).find((t) => t.id === day4Id)?.title, 'Original Study');
  await replayTaskChanges(context([rootAfterOnly, day2, day3]), undoRootOnly);
  assert.equal((await snapshot(root.id))?.title, 'Original Study');
  assert.equal((await snapshot(root.id))?.recurrenceFieldChanges, undefined);

  // 2. Editing root with scope 'others' keeps root untouched while renaming saved and projected future occurrences.
  const rootFresh = { ...await snapshot(root.id), id: root.id } as SegmentTask;
  const undoOthersFromRoot = await commitRecurringTaskEdits(context([rootFresh, day2, day3]), root.id, { title: 'Others From Root' }, 'others');
  const rootAfterOthers = { ...await snapshot(root.id), id: root.id } as SegmentTask;
  assert.equal(rootAfterOthers.title, 'Original Study');
  assert.equal((await snapshot(day2Id))?.title, 'Others From Root');
  assert.equal((await snapshot(day3Id))?.title, 'Others From Root');
  assert.equal(projectRecurringTasks([rootAfterOthers], [day4], todayId).find((t) => t.id === day4Id)?.title, 'Others From Root');
  await replayTaskChanges(context([rootAfterOthers, { ...day2, title: 'Others From Root' }, { ...day3, title: 'Others From Root' }]), undoOthersFromRoot);

  // 3. Editing child (day2) with scope 'others' keeps day2 untouched while updating root, day3, and future projections.
  const resetRoot = { ...await snapshot(root.id), id: root.id } as SegmentTask;
  const resetDay2 = { ...await snapshot(day2Id), id: day2Id } as SegmentTask;
  const resetDay3 = { ...await snapshot(day3Id), id: day3Id } as SegmentTask;
  await commitRecurringTaskEdits(context([resetRoot, resetDay2, resetDay3]), day2Id, { title: 'All Except Day 2', notes: undefined }, 'others');
  const r3 = { ...await snapshot(root.id), id: root.id } as SegmentTask;
  const d2After = { ...await snapshot(day2Id), id: day2Id } as SegmentTask;
  const d3After = { ...await snapshot(day3Id), id: day3Id } as SegmentTask;
  assert.equal(d2After.title, 'Original Study');
  assert.equal(d2After.notes, 'Original notes');
  assert.equal(d2After.recurrenceException, true);
  assert.equal(r3.title, 'All Except Day 2');
  assert.equal(r3.notes, undefined);
  assert.equal(d3After.title, 'All Except Day 2');
  assert.equal(projectRecurringTasks([r3], [day4], todayId).find((t) => t.id === day4Id)?.title, 'All Except Day 2');

  // 4. Editing child (day3) with scope 'future' updates day3 and future projections, leaving root and day2 as-is.
  await commitRecurringTaskEdits(context([r3, d2After, d3After]), day3Id, { title: 'Future From Day 3' }, 'future');
  const r4 = { ...await snapshot(root.id), id: root.id } as SegmentTask;
  assert.equal(r4.title, 'All Except Day 2');
  assert.equal((await snapshot(day2Id))?.title, 'Original Study');
  assert.equal((await snapshot(day3Id))?.title, 'Future From Day 3');
  assert.equal(projectRecurringTasks([r4], [day4], todayId).find((t) => t.id === day4Id)?.title, 'Future From Day 3');

  // 5. Editing with scope 'series' renames root, all saved occurrences (including exceptions), and future projections.
  const d3Series = { ...await snapshot(day3Id), id: day3Id } as SegmentTask;
  await commitRecurringTaskEdits(context([r4, d2After, d3Series]), root.id, { title: 'Unified Series Name' }, 'series');
  const r5 = { ...await snapshot(root.id), id: root.id } as SegmentTask;
  assert.equal(r5.title, 'Unified Series Name');
  assert.equal((await snapshot(day2Id))?.title, 'Unified Series Name');
  assert.equal((await snapshot(day3Id))?.title, 'Unified Series Name');
  assert.equal(r5.recurrenceFieldChanges, undefined);
  assert.equal(projectRecurringTasks([r5], [day4], todayId).find((t) => t.id === day4Id)?.title, 'Unified Series Name');
});

test('this and future protects only each occurrence’s edited fields and uses its original date', async () => {
  const anchor = '2026-11-09';
  const day4 = '2026-11-14';
  const day5 = '2026-11-15';
  const root = task('field-overrides', {
    dateId: anchor, title: 'Review Physics', notes: 'Read the chapter', recurrence: { type: 'daily' },
  });
  function occurrence(dateId: string, localEdits: Partial<SegmentTask> = {}): SegmentTask {
    return {
      ...root, id: getRecurrenceOccurrenceId(root.id, dateId), dateId, recurrenceDateId: dateId,
      recurrenceSeriesId: root.id, recurrence: { type: 'daily', parentSeriesId: root.id }, ...localEdits,
    };
  }
  const olderMoved = occurrence('2026-11-10', { dateId: day5, recurrenceException: true });
  const selected = occurrence(todayId);
  const notesOverride = occurrence(nextDay);
  const titleOverride = occurrence(followingDay);
  const legacyNotesOverride = occurrence(day4, { recurrenceException: true, notes: 'Legacy notes' });
  const all = [root, olderMoved, selected, notesOverride, titleOverride, legacyNotesOverride];
  await create(all);
  await commitRecurringTaskEdits(context(all), notesOverride.id, { notes: 'Read page 4' }, 'occurrence');
  await commitRecurringTaskEdits(context(all), titleOverride.id, { title: 'Review optics' }, 'occurrence');

  const futureEdit = await commitRecurringTaskEdits(context(all), selected.id, {
    title: 'Review mechanics', estimatedMinutes: 45, notes: 'Practice PYQs',
  }, 'future');

  const [base, moved, chosen, n, t, legacy] = await Promise.all(all.map(async ({ id }) => ({
    ...await snapshot(id), id,
  }) as SegmentTask));
  assert.equal(base.title, 'Review Physics');
  assert.equal(moved.title, 'Review Physics');
  assert.equal(chosen.title, 'Review mechanics');
  assert.equal(n.title, 'Review mechanics');
  assert.equal(n.notes, 'Read page 4');
  assert.equal(n.estimatedMinutes, 45);
  assert.deepEqual(n.recurrenceFieldOverrides, ['notes']);
  assert.equal(t.title, 'Review optics');
  assert.equal(t.notes, 'Practice PYQs');
  assert.deepEqual(t.recurrenceFieldOverrides, ['title']);
  assert.equal(legacy.title, 'Review mechanics');
  assert.equal(legacy.notes, 'Legacy notes');
  assert.deepEqual(legacy.recurrenceFieldOverrides, ['notes']);
  assert.equal(projectRecurringTasks([base], [day5], todayId)[0]?.title, 'Review mechanics');

  await replayTaskChanges(context(all), futureEdit);
  assert.equal((await snapshot(notesOverride.id))?.title, 'Review Physics');
  assert.equal((await snapshot(notesOverride.id))?.notes, 'Read page 4');
  assert.equal((await snapshot(legacyNotesOverride.id))?.recurrenceFieldOverrides, undefined);
});

test('explicit scoped deadlines match on saved and virtual repeats without changing inherited deadlines', async () => {
  const root = task('scoped-deadline', { dueDate: todayId, recurrence: { type: 'daily' } });
  const savedRepeat = projectRecurringTasks([root], [nextDay], todayId)[0]!;
  assert.equal(savedRepeat.dueDate, nextDay);
  await create([root, savedRepeat]);

  await commitRecurringTaskEdits(context([root, savedRepeat]), root.id, { dueDate: '2026-11-19' }, 'future');
  let updatedRoot = { ...await snapshot(root.id), id: root.id } as SegmentTask;
  assert.equal((await snapshot(savedRepeat.id))?.dueDate, '2026-11-19');
  assert.equal(projectRecurringTasks([updatedRoot], [followingDay], todayId)[0]?.dueDate, '2026-11-19');

  await commitRecurringTaskEdits(context([updatedRoot, savedRepeat]), savedRepeat.id, { dueDate: undefined }, 'future');
  updatedRoot = { ...await snapshot(root.id), id: root.id } as SegmentTask;
  assert.equal(updatedRoot.dueDate, '2026-11-19');
  assert.equal((await snapshot(savedRepeat.id))?.dueDate, undefined);
  assert.equal(projectRecurringTasks([updatedRoot], [followingDay], todayId)[0]?.dueDate, undefined);
});

test('edits from outside the inspector preserve their occurrence overrides with a future edit', async () => {
  const root = task('calendar-field-overrides', { scheduledTime: '09:00', recurrence: { type: 'daily' } });
  const projected = projectRecurringTasks([root], [nextDay], todayId)[0]!;
  await create([root, projected]);
  const commands = context([root, projected]);
  await commitTaskChanges(commands, [projected.id], 'Set scheduled time',
    () => new Map([[projected.id, { scheduledTime: '17:00' }]]), { captureOccurrenceEdits: true });
  await commitTaskChanges(commands, [root.id], 'Set scheduled time',
    () => new Map([[root.id, { scheduledTime: '15:00' }]]), { captureOccurrenceEdits: true });
  const changedRoot = { ...await snapshot(root.id), id: root.id } as SegmentTask;
  assert.equal(changedRoot.scheduledTime, '15:00');
  assert.equal(projectRecurringTasks([changedRoot], [followingDay], todayId)[0]?.scheduledTime, '09:00');

  await commitRecurringTaskEdits(context([changedRoot, projected]), root.id, { title: 'Updated title', scheduledTime: '10:00' }, 'future');
  const updated = await snapshot(projected.id);
  assert.equal(updated?.title, 'Updated title');
  assert.equal(updated?.scheduledTime, '17:00');
  assert.deepEqual(updated?.recurrenceFieldOverrides, ['scheduledTime']);
});

test('a legacy repeat with a missing root can edit its occurrence and rejects series updates clearly', async () => {
  const orphan = task(getRecurrenceOccurrenceId('not-available', nextDay), {
    dateId: nextDay, recurrenceSeriesId: 'not-available', recurrence: { type: 'daily', parentSeriesId: 'not-available' },
  });
  await create([orphan]);
  const commands = context([orphan]);

  await assert.rejects(commitRecurringTaskEdits(commands, orphan.id, { title: 'Cannot update' }, 'future'), /original repeat is unavailable/);
  await commitRecurringTaskEdits(commands, orphan.id, { title: 'Occurrence can update' }, 'occurrence');
  assert.equal((await snapshot(orphan.id))?.title, 'Occurrence can update');
});

test('per-task alert override persists independently of category settings', async () => {
  const item = task('task-alert-policy', { scheduledTime: '10:30' });
  await create([item]);
  const policy = { soundMode: 'alarm' as const, quietException: true };
  await commitTaskChanges(context([item]), [item.id], 'Update alert', () => new Map([[item.id, taskEditFields({ alertPolicy: policy }, false)]]));
  assert.deepEqual((await snapshot(item.id))?.alertPolicy, policy);
  await commitTaskChanges(context([item]), [item.id], 'Use default', () => new Map([[item.id, taskEditFields({ alertPolicy: {} }, false)]]));
  assert.deepEqual((await snapshot(item.id))?.alertPolicy, {});
});

test('persisted rescheduling and completion retire reminders and their snoozes without modifying task time', async () => {
  const { IDBFactory } = await import('fake-indexeddb');
  const { AlertWebStore } = await import('../src/lib/alerts/web/store');
  const { scheduledFacts, applyAlertPolicy } = await import('../src/lib/alerts/planner');
  const { DEFAULT_SETTINGS } = await import('../src/lib/settingsRegistry');
  const item = task('reminder-workflow', { scheduledTime:'10:00', reminderMinutesBefore:5 });
  await create([item]);
  const commands = context([item]);
  const journal = new AlertWebStore('task-workflow', new IDBFactory());
  const now = new Date(2026,10,11,9,55).getTime();
  const settings = {...DEFAULT_SETTINGS, taskRemindersEnabled:true};
  const reconcile = async () => {
    const saved = await snapshot(item.id);
    assert.ok(saved);
    const facts = scheduledFacts([{...item,...saved}],settings,now,LOCAL_WORKSPACE_UID,now);
    const inputs = facts.filter(fact => fact.category === 'task').map(fact => applyAlertPolicy(fact,settings)!);
    await journal.reconcile(LOCAL_WORKSPACE_UID,inputs,now);
    return inputs;
  };
  try {
    const [original] = await reconcile();
    assert.equal(original.fireAt, now);
    const delayed = await journal.snooze(LOCAL_WORKSPACE_UID,original.id,now+300_000,now);
    assert.ok(delayed);
    assert.equal((await snapshot(item.id))?.scheduledTime,'10:00');
    await commitTaskChanges(commands,[item.id],'Reschedule',() => new Map([[item.id,{scheduledTime:'11:00'}]]));
    const [moved] = await reconcile();
    assert.notEqual(moved.id,original.id);
    assert.equal(moved.fireAt-original.fireAt,3_600_000);
    assert.equal((await journal.get(LOCAL_WORKSPACE_UID,delayed.id))?.status,'cancelled');
    await commitTaskStatuses(commands,[item.id],'finished','Complete');
    assert.deepEqual(await reconcile(),[]);
    assert.equal(await journal.claim(LOCAL_WORKSPACE_UID,moved.id,'owner',1000,moved.fireAt),null);
    assert.equal((await snapshot(item.id))?.status,'finished');
  } finally { await journal.close(); }
});

test('deleting a goal unlinks stored children and tasks while preserving other calendar goals across a retry', async () => {
  const { deleteGoalAndUnlink } = await import('../src/utils/deleteGoal');
  const goalRef = (id: string) => doc(database, 'users', LOCAL_WORKSPACE_UID, 'goals', id);
  const eventRef = doc(database, 'users', LOCAL_WORKSPACE_UID, 'calendarEvents', 'linked-event');
  const parent = 'parent-for-removal';
  const child = 'offline-child';
  const other = 'unrelated-goal';
  const linked = task('goal-linked-task', {goalId:parent});
  await create([linked]);
  await Promise.all([
    setDoc(goalRef(parent),{title:'Parent'}), setDoc(goalRef(child),{parentGoalId:parent,title:'Keep child'}),
    setDoc(goalRef(other),{title:'Keep other'}), setDoc(eventRef,{goalIds:[parent,other],title:'Keep event'}),
  ]);
  for (let attempt = 0; attempt < 2; attempt++) {
    await deleteGoalAndUnlink(database,LOCAL_WORKSPACE_UID,parent);
    assert.equal((await getDoc(goalRef(parent))).exists(),false);
    const savedChild = (await getDoc(goalRef(child))).data();
    assert.equal(savedChild?.title,'Keep child');
    assert.equal(savedChild?.parentGoalId,undefined);
    const savedTask = await snapshot(linked.id);
    assert.equal(savedTask?.title,linked.title);
    assert.equal(savedTask?.goalId,undefined);
    assert.deepEqual((await getDoc(eventRef)).data(),{goalIds:[other],title:'Keep event'});
    assert.deepEqual((await getDoc(goalRef(other))).data(),{title:'Keep other'});
  }
});

test('a saved-only assignment cannot write a projected occurrence or resurrect a deleted task', async () => {
  const root = task('assign-existing-series', { recurrence: { type: 'daily' } });
  const existing = task('assign-existing-task');
  const deleted = task('assign-deleted-task', { deletedAt: todayId + 'T11:00:00Z' });
  await create([root, existing, deleted]);
  const projectedId = getRecurrenceOccurrenceId(root.id, nextDay);
  const result = await commitTaskChanges(context([root, existing, deleted]), [existing.id, projectedId, deleted.id], 'Link saved tasks',
    tasks => new Map(tasks.map(item => [item.id, { segmentId: 'block', segmentName: 'Study' }])),
    { requireSaved: true, skipUnavailable: true });
  assert.equal(result.changes.length, 1);
  assert.equal((await snapshot(existing.id))?.segmentId, 'block');
  assert.equal(await snapshot(projectedId), undefined);
  assert.equal((await snapshot(deleted.id))?.segmentId, '');
});


test('account task transactions read current IDB data and serialize concurrent checklist edits', async () => {
  const uid = 'atomic-task-account';
  activateAccountSync(database, uid);
  const item = task('concurrent-checklist', { subtasks: [] });
  const accountRef = doc(database, 'users', uid, 'segmentTasks', item.id);
  const { id, ...data } = item;
  await setDoc(accountRef, data);
  const commands = context([item], uid); // Deliberately unchanged UI snapshot.
  await Promise.all(['first', 'second'].map(subtaskId => commitTaskChanges(commands, [item.id], 'Add checklist item', ([current]) =>
    new Map([[current.id, { subtasks: [...current.subtasks ?? [], { id: subtaskId, title: subtaskId, completed: false }] }]]))));
  const saved = (await getDoc(accountRef)).data();
  assert.deepEqual(saved?.subtasks.map((subtask: any) => subtask.id).sort(), ['first', 'second']);
  const queued = await readAccountOutbox(uid);
  assert.equal(queued.length, 3);
  assert.equal((queued[2].ops[0].baseline as any).subtasks.length, 1);
  activateAccountSync(database, null);
});

test('account task and related block changes roll back together if any local write fails', async () => {
  const uid = 'atomic-task-block';
  activateAccountSync(database, uid);
  const item = task('atomic-linked-task');
  const accountRef = doc(database, 'users', uid, 'segmentTasks', item.id);
  const { id, ...data } = item;
  await setDoc(accountRef, data);
  const before = (await readAccountOutbox(uid)).length;
  await assert.rejects(commitTaskChanges(context([item], uid), [item.id], 'Link block', () => new Map([[item.id, { segmentId: 'block' }]]), {
    writeRelated(transaction) { transaction.update(doc(database, 'users', uid, 'dailyHabits', todayId), { segments: [] }); },
  }), /does not exist/);
  assert.equal((await getDoc(accountRef)).data()?.segmentId, '');
  assert.equal((await readAccountOutbox(uid)).length, before);
  activateAccountSync(database, null);
});

test('clearing repeats with series scope converts series to normal one-time task and supports undo', async () => {
  const root = task('clear-whole-series', { dateId: todayId, recurrence: { type: 'daily' }, status: 'pending' });
  const tomorrowCopy = task(getRecurrenceOccurrenceId(root.id, nextDay), {
    dateId: nextDay,
    recurrenceDateId: nextDay,
    recurrenceSeriesId: root.id,
    recurrence: { type: 'daily', parentSeriesId: root.id },
    status: 'pending',
  });
  const pastDone = task(getRecurrenceOccurrenceId(root.id, '2026-11-10'), {
    dateId: '2026-11-10',
    recurrenceDateId: '2026-11-10',
    recurrenceSeriesId: root.id,
    recurrence: { type: 'daily', parentSeriesId: root.id },
    status: 'finished',
    completedAt: '2026-11-10T12:00:00Z',
  });
  await create([root, tomorrowCopy, pastDone]);

  const commands = context([root, tomorrowCopy, pastDone]);
  const action = await commitRecurringSeriesChange(commands, root.id, null, 'series', { taskId: root.id, scope: 'series' });

  const rootAfter = await snapshot(root.id);
  const tomorrowAfter = await snapshot(tomorrowCopy.id);
  const pastAfter = await snapshot(pastDone.id);

  assert.equal(rootAfter?.recurrence, undefined);
  assert.equal(rootAfter?.recurrenceSeriesId, undefined);
  assert.equal(rootAfter?.recurrenceRules, undefined);
  assert.equal(rootAfter?.deletedAt, undefined);
  assert.ok(tomorrowAfter?.deletedAt);
  assert.equal(tomorrowAfter?.recurrence, undefined);
  assert.equal(pastAfter?.status, 'finished');
  assert.equal(pastAfter?.deletedAt, undefined);
  assert.equal(pastAfter?.recurrence, undefined);

  const projected = projectRecurringTasks([
    { ...rootAfter, id: root.id } as SegmentTask,
    { ...tomorrowAfter, id: tomorrowCopy.id } as SegmentTask,
    { ...pastAfter, id: pastDone.id } as SegmentTask,
  ], [todayId, nextDay, followingDay], todayId);
  assert.deepEqual(projected.map((t) => t.id), [root.id]);

  await replayTaskChanges(commands, action);
  assert.equal((await snapshot(root.id))?.recurrence?.type, 'daily');
  assert.equal((await snapshot(tomorrowCopy.id))?.deletedAt, undefined);
});
