import 'fake-indexeddb/auto';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { doc, getDoc, setDoc, Timestamp } from '../src/lib/dataStore';
import { LOCAL_WORKSPACE_UID } from '../src/lib/storage/localDatabase';
import { commitDayClosure, getPendingDayClosures, persistDayClosure } from '../src/lib/dayClosure';
import { closureData, closureRecord, planTaskTriage, restoreTaskTriage, taskTriagePatch, validateClosureReplay, validateClosureTaskCount, type PendingDayClosure } from '../src/lib/dayClosureIntent';
import { buildDayReviewSummary, focusSecondsWithin, getReviewDayBounds } from '../src/utils/dayReviewSummary';
import type { SegmentTask } from '../src/types/tasks';
import type { FocusSession } from '../src/types/focus';
import { hasGoalCalendarCross } from '../src/utils/goalCalendar';
import type { DayRecord } from '../src/types/dayCycle';
import { projectRecurringTasks } from '../src/utils/taskRecurrence';

Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true });
const app = initializeApp({ projectId: 'day-review-tests', apiKey: 'local-test', appId: 'local-test' }, 'day-review-tests');
const database = getFirestore(app);
after(() => deleteApp(app));
const ref = (collection: string, id: string) => doc(database, 'users', LOCAL_WORKSPACE_UID, collection, id);
const task: SegmentTask = { id: 'rec_study_2026-11-02', title: 'Study', dateId: '2026-11-02', status: 'pending', segmentId: 'old-block', segmentName: 'Morning', scheduledTime: '08:00', recurrence: { type: 'daily', parentSeriesId: 'study' }, createdAt: '2026-11-01T10:00:00Z' };
const makeIntent = (dateId: string): PendingDayClosure => ({
  version: 1, id: `closure-${dateId}`, uid: LOCAL_WORKSPACE_UID, dateId, createdAt: '2026-11-02T20:00:00Z', state: 'pending',
  writes: [
    { collection: 'segmentTasks', id: task.id + dateId, before: null, create: closureRecord(task), patch: taskTriagePatch(task, 'carry', '2026-11-03', '2026-11-02T20:00:00Z') },
    { collection: 'reflections', id: dateId, before: null, patch: { good: 'Kept going', date: dateId } },
    { collection: 'dayRecords', id: dateId, before: null, patch: { status: 'closed', lastClosureId: `closure-${dateId}` } },
  ],
});

test('closure creates projected occurrences, reflection and day in one atomic transaction', async () => {
  const intent = makeIntent('2026-11-02');
  await commitDayClosure(intent, database, () => true);
  const saved = (await getDoc(ref('segmentTasks', intent.writes[0].id))).data()!;
  assert.equal(saved.dateId, '2026-11-03');
  assert.equal(saved.recurrenceDateId, '2026-11-02');
  assert.equal(saved.status, 'pending');
  assert.equal(saved.segmentId, '');
  assert.equal('scheduledTime' in saved, false);
  assert.equal((await getDoc(ref('reflections', intent.dateId))).data()?.good, 'Kept going');
  assert.equal((await getDoc(ref('dayRecords', intent.dateId))).data()?.status, 'closed');
  assert.equal(hasGoalCalendarCross((await getDoc(ref('dayRecords', intent.dateId))).data() as DayRecord), false);
});

test('a reopened review saved without the ritual clears the earlier cross on replay', async () => {
  const intent = makeIntent('2029-01-14');
  const before = { status: 'open', closureRitual: { kind: 'kaalchakra', acknowledgedAt: '2029-01-14T19:00:00Z' } };
  await setDoc(ref('dayRecords', intent.dateId), before);
  const dayWrite = intent.writes.find(write => write.collection === 'dayRecords')!;
  dayWrite.before = before;
  dayWrite.patch.closureRitual = null;
  await persistDayClosure(intent);
  const restored = (await getPendingDayClosures(LOCAL_WORKSPACE_UID)).find(review => review.id === intent.id)!;
  await commitDayClosure(restored, database, () => true);
  const day = (await getDoc(ref('dayRecords', intent.dateId))).data() as DayRecord;
  assert.equal(day.status, 'closed');
  assert.equal(day.closureRitual, null);
  assert.equal(hasGoalCalendarCross(day), false);
});

test('paused focus commits with day closure, remains idempotent, and rejects later edits', async () => {
  const intent = makeIntent('2026-12-15');
  intent.writes.push({ collection: 'focusSessions', id: 'paused-at-closure', before: null, patch: { durationSeconds: 420, phase: 'focus', completed: false } });
  await commitDayClosure(intent, database, () => true);
  assert.equal((await getDoc(ref('focusSessions', 'paused-at-closure'))).data()?.durationSeconds, 420);
  await commitDayClosure(intent, database, () => true);
  assert.equal((await getDoc(ref('focusSessions', 'paused-at-closure'))).data()?.durationSeconds, 420);

  const conflict = makeIntent('2026-12-16');
  conflict.writes.push({ collection: 'focusSessions', id: 'paused-focus-conflict', before: null, patch: { durationSeconds: 420 } });
  await setDoc(ref('focusSessions', 'paused-focus-conflict'), { durationSeconds: 600 });
  await assert.rejects(commitDayClosure(conflict, database, () => true), /changed after your review/);
  assert.equal((await getDoc(ref('dayRecords', conflict.dateId))).exists(), false);
  assert.equal((await getDoc(ref('focusSessions', 'paused-focus-conflict'))).data()?.durationSeconds, 600);
});

test('a saved completion or later reflection aborts every closure write', async () => {
  const intent = makeIntent('2026-11-04');
  await setDoc(ref('segmentTasks', intent.writes[0].id), { ...closureRecord(task), status: 'finished' });
  await assert.rejects(commitDayClosure(intent, database, () => true), /changed after your review/);
  assert.equal((await getDoc(ref('segmentTasks', intent.writes[0].id))).data()?.status, 'finished');
  assert.equal((await getDoc(ref('reflections', intent.dateId))).exists(), false);
  assert.equal((await getDoc(ref('dayRecords', intent.dateId))).exists(), false);
  const other = makeIntent('2026-11-05');
  await setDoc(ref('reflections', other.dateId), { good: 'Newer journal edit' });
  await assert.rejects(commitDayClosure(other, database, () => true), /changed after your review/);
  assert.equal((await getDoc(ref('segmentTasks', other.writes[0].id))).exists(), false);
  assert.equal((await getDoc(ref('reflections', other.dateId))).data()?.good, 'Newer journal edit');
});

test('a changed repeat rule prevents a queued projected occurrence from being created', async () => {
  const intent = makeIntent('2026-12-01');
  const root = { title: 'Study', recurrenceRules: [{ fromDate: '2026-12-01', rule: { type: 'daily' } }] };
  intent.writes.push({ collection: 'segmentTasks', id: 'policy-root', before: root, patch: {}, guard: true });
  await setDoc(ref('segmentTasks', 'policy-root'), { ...root, recurrenceRules: [{ fromDate: '2026-12-01', rule: null }] });
  await assert.rejects(commitDayClosure(intent, database, () => true), /changed after your review/);
  assert.equal((await getDoc(ref('segmentTasks', intent.writes[0].id))).exists(), false);
  assert.equal((await getDoc(ref('dayRecords', intent.dateId))).exists(), false);
});

test('restart replay after a successful commit never repeats triage or recloses a reopened day', async () => {
  const intent = makeIntent('2026-11-06');
  await commitDayClosure(intent, database, () => true);
  await setDoc(ref('segmentTasks', intent.writes[0].id), { status: 'finished', dateId: '2026-11-09' }, { merge: true });
  await setDoc(ref('dayRecords', intent.dateId), { status: 'open' }, { merge: true });
  await commitDayClosure(intent, database, () => true);
  assert.equal((await getDoc(ref('segmentTasks', intent.writes[0].id))).data()?.dateId, '2026-11-09');
  assert.equal((await getDoc(ref('dayRecords', intent.dateId))).data()?.status, 'open');
});

test('account switches abort before writes and pending reviews stay scoped to their owner', async () => {
  const intent = makeIntent('2026-11-07');
  await persistDayClosure(intent);
  await persistDayClosure({ ...intent, uid: 'other-account', dateId: '2026-11-08' });
  assert.equal((await getPendingDayClosures(LOCAL_WORKSPACE_UID)).some(saved => saved.id === intent.id), true);
  assert.equal((await getPendingDayClosures('other-account')).every(saved => saved.uid === 'other-account'), true);
  assert.deepEqual(await getPendingDayClosures('signed-out-account'), []);
  await assert.rejects(commitDayClosure(intent, database, () => false), /workspace changed/);
  assert.equal((await getDoc(ref('dayRecords', intent.dateId))).exists(), false);
});

test('preconditions normalize timestamps and a carried recurrence retains its original date', () => {
  const original = { ...task, recurrenceDateId: '2026-10-30' };
  assert.equal(taskTriagePatch(original, 'carry', '2026-11-03', 'now').recurrenceDateId, '2026-10-30');
  const intent = makeIntent('2026-11-10');
  intent.writes = [{ collection: 'dayRecords', id: intent.dateId, before: { updatedAt: '1970-01-01T00:00:01.000Z' }, patch: {} }];
  assert.equal(validateClosureReplay(intent, [{ updatedAt: Timestamp.fromMillis(1000) }]), 'apply');
  assert.throws(() => validateClosureTaskCount(499), /up to 498/);
  assert.doesNotThrow(() => validateClosureTaskCount(498));
});

test('review triage preserves the scheduled date when kept, and carries both only when requested', () => {
  const tomorrow = '2026-11-03';
  const repeat = { ...task, dateId: tomorrow, id: 'rec_study_2026-11-03' };
  const alreadyCarried = { ...task, dateId: tomorrow, id: 'rec_study_2026-11-01' };
  assert.deepEqual(taskTriagePatch(task, 'keep', tomorrow, 'now'), {});
  assert.deepEqual(planTaskTriage([task], [repeat, alreadyCarried], { [task.id]: 'keep' }), { planned: [repeat, alreadyCarried], carried: [] });
  assert.deepEqual(planTaskTriage([task], [repeat, alreadyCarried], {}), { planned: [alreadyCarried], carried: [task] });
  assert.deepEqual(planTaskTriage([task], [repeat, alreadyCarried], { [task.id]: 'carry-both' }), { planned: [repeat, alreadyCarried], carried: [task] });
  assert.equal(taskTriagePatch(task, 'carry-both', tomorrow, 'now').recurrenceCarry, 'keep');
});

test('queued reviews preserve explicit keep and collision decisions and recover legacy intents', async () => {
  const intent = makeIntent('2032-01-04');
  const decisions = { morning: 'keep', evening: 'carry-both' } as const;
  await persistDayClosure({ ...intent, triage: decisions });
  const saved = (await getPendingDayClosures(LOCAL_WORKSPACE_UID)).find(review => review.id === intent.id);
  assert.deepEqual(restoreTaskTriage(saved), decisions);
  assert.deepEqual(restoreTaskTriage(intent), { [intent.writes[0].id]: 'carry' });
});

test('carrying the root clears only its own scheduled time', () => {
  const root: SegmentTask = { ...task, id: 'study', recurrence: { type: 'daily' } };
  const tomorrow = '2026-11-03';
  const saved = { ...root, ...taskTriagePatch(root, 'carry-both', tomorrow, 'now'), scheduledTime: undefined };
  const [carried, regular] = projectRecurringTasks([saved], [tomorrow], tomorrow);
  assert.equal(carried.id, root.id);
  assert.equal(carried.scheduledTime, undefined);
  assert.equal(regular.scheduledTime, '08:00');
});

const localIso = (day: number, hour: number, minute: number) => new Date(2026, 10, day, hour, minute).toISOString();
const session = (changes: Partial<FocusSession> = {}): FocusSession => ({
  schemaVersion: 1, id: 'focus', uid: 'test', mode: 'flow', phase: 'focus', startedAt: localIso(2, 3, 30), endedAt: localIso(2, 4, 30), durationSeconds: 1800, targetDurationSeconds: 1800, completed: true, createdAt: '', updatedAt: '', categoryId: 'study', attributedDayId: '1999-01-01', ...changes,
});
test('focus attribution splits at local study-day boundaries, conserves paused duration and excludes breaks', () => {
  const [start, end] = getReviewDayBounds('2026-11-02', 4);
  assert.equal(focusSecondsWithin(session(), start, end), 900);
  const [previousStart, previousEnd] = getReviewDayBounds('2026-11-01', 4);
  assert.equal(focusSecondsWithin(session(), previousStart, previousEnd), 900);
  assert.equal(focusSecondsWithin(session({ phase: 'shortBreak' }), start, end), 0);
  assert.equal(focusSecondsWithin(session({ durationSeconds: -5 }), start, end), 0);
});

test('historical summaries use target-day habits and priorities without duplicated habits or break minutes', () => {
  const habit = { id: 'read', name: 'Read', type: 'checkmark' as const, schedule: { type: 'daily' as const } };
  const summary = buildDayReviewSummary({ dateId: '2026-11-02', dayBoundaryHour: 4,
    sessions: [session(), session({ id: 'break', phase: 'longBreak' }), session({ id: 'later', startedAt: localIso(3, 4, 0), endedAt: localIso(3, 4, 30), durationSeconds: 1800 })],
    tasks: [{ ...task, status: 'finished' }], habits: [habit, habit, { ...habit, id: 'unscheduled', schedule: { type: 'specific_days', daysOfWeek: [0] } }],
    history: { read: { '2026-11-02': { status: 'finished' }, '2026-11-03': { status: 'pending' } } },
    priorities: [task.id, task.id], rating: 4,
  });
  assert.equal(summary.totalFocusSeconds, 900);
  assert.equal(summary.sessionsCount, 1);
  assert.equal(summary.longestSessionSeconds, 900);
  assert.equal(summary.focusTimePerCategory.study, 900);
  assert.equal(summary.bestFocusHour, 4);
  assert.equal(summary.habitsTotal, 1);
  assert.equal(summary.habitsCompleted, 1);
  assert.equal(summary.topPrioritiesCompleted, 1);
  assert.equal(summary.topPrioritiesTotal, 1);
});

test('historical summary preserves the uncategorized sentinel used by focus sessions', () => {
  const summary = buildDayReviewSummary({
    dateId: '2026-11-02', dayBoundaryHour: 4, sessions: [session({ categoryId: null })],
    tasks: [], habits: [], history: {}, priorities: [], rating: 0,
  });
  assert.equal(summary.focusTimePerCategory.__uncategorized__, 900);
});

test('Goal Calendar closure metadata and reflection survive queue persistence and replay together', async () => {
  const intent = makeIntent('2029-01-13');
  const day = intent.writes.find(write => write.collection === 'dayRecords')!;
  day.patch.closureRitual = { kind: 'kaalchakra', acknowledgedAt: '2029-01-13T20:00:00Z' };
  await persistDayClosure(intent);
  const kept = (await getPendingDayClosures(LOCAL_WORKSPACE_UID)).find(saved => saved.id === intent.id)!;
  await commitDayClosure(kept, database, () => true);
  await commitDayClosure(kept, database, () => true);
  assert.deepEqual((await getDoc(ref('dayRecords', intent.dateId))).data()?.closureRitual, day.patch.closureRitual);
  assert.equal((await getDoc(ref('reflections', intent.dateId))).data()?.good, 'Kept going');
});

test('account day closure commits locally offline with guarded journal data and remains idempotent', async () => {
  const { activateAccountSync } = await import('../src/lib/dataStore');
  const { readAccountOutbox } = await import('../src/lib/storage/localDatabase');
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
  const uid = 'offline-day-owner';
  activateAccountSync(database, uid);
  const intent = { ...makeIntent('2037-02-14'), uid };
  const root = { title: 'Guard series', recurrence: { type: 'daily' } };
  const rootRef = doc(database, 'users', uid, 'segmentTasks', 'guarded-root');
  try {
    await setDoc(rootRef, root);
    intent.writes.push({ collection: 'segmentTasks', id: rootRef.id, before: root, patch: {}, guard: true });
    await commitDayClosure(intent, database, () => true);
    const localDay = await getDoc(doc(database, 'users', uid, 'dayRecords', intent.dateId));
    assert.equal(localDay.data()?.status, 'closed');
    const queued = await readAccountOutbox(uid);
    const closure = queued.find(record => record.ops.some(op => op.path === localDay.ref.path));
    assert.ok(closure);
    // Includes task, reflection, dayRecord, and the atomic closureRevert manifest chunk.
    assert.equal(closure.ops.length, 4);
    assert.ok(closure.ops.some(op => typeof op.path === 'string' && op.path.includes(`/dayRecords/${intent.dateId}/closureRevert/`)));
    assert.ok(closure.guards?.some(guard => guard.path === rootRef.path));
    assert.ok(closure.guards?.some(guard => guard.path === localDay.ref.path));
    await commitDayClosure(intent, database, () => true);
    assert.equal((await readAccountOutbox(uid)).length, queued.length);
  } finally { activateAccountSync(database, null); }
});
