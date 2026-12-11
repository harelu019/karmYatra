import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFocusQueueRange, completeFocusQueueTarget, finalizeTaskWork, focusTaskFields, mergeFocusQueueDraft, nextFocusTarget,
  normalizeFocusQueue, orderFocusQueue, previousFocusTarget, rebaseTaskSwitch, recordTaskSwitch, toggleSelectAllFocusTargets } from '../src/utils/focusQueue';
import { getElapsedSeconds, readActiveSession } from '../src/utils/activeFocusSession';
import type { ActiveFocusSession } from '../src/types/focus';
import type { SegmentTask } from '../src/types/tasks';

const session = { schemaVersion: 1, sessionId: 'focus', mode: 'pomodoro', phase: 'focus', status: 'running', startedAt: 0, elapsedSeconds: 0, lastTickAt: 0, targetDurationSeconds: 1500, round: 1, deviceId: 'device', deviceLabel: 'Device', lastHeartbeat: 0, taskId: 'a', taskTitle: 'Algebra', notes: '', distractions: [] } as ActiveFocusSession;
test('queue preserves chosen order, removes duplicates, and stops at the end', () => {
  const queue = normalizeFocusQueue([{ taskId: 'b', taskTitle: 'Biology' }, { taskId: 'a', taskTitle: 'Algebra' }, { taskId: 'b', taskTitle: 'Duplicate' }, { taskId: null }]);
  assert.deepEqual(queue.map(task => task.taskId), ['b', 'a']);
  assert.equal(nextFocusTarget(queue, 'b')?.taskId, 'a');
  assert.equal(nextFocusTarget(queue, 'a'), undefined);
  assert.equal(nextFocusTarget(queue, null)?.taskId, 'b');
  assert.deepEqual(normalizeFocusQueue(null), []);
});
test('switching tasks conserves all focus seconds, including unlinked focus, without resetting the phase clock', () => {
  const first = recordTaskSwitch(session, 120);
  const second = { ...session, ...first, taskId: 'b', taskTitle: 'Biology' };
  const switchedAgain = { ...second, ...recordTaskSwitch(second, 300), taskId: null, taskTitle: null };
  const parts = finalizeTaskWork(switchedAgain, 450)!;
  assert.deepEqual(parts.map(part => [part.taskId, part.durationSeconds]), [['a', 120], ['b', 180], [null, 150]]);
  assert.equal(parts.reduce((sum, part) => sum + part.durationSeconds, 0), 450);
  assert.equal(switchedAgain.targetDurationSeconds, session.targetDurationSeconds);
  assert.equal(switchedAgain.startedAt, session.startedAt);
});
test('task allocation groups repeat visits and clamps late completion to actual phase duration', () => {
  const work = { ...session, taskWork: [{ taskId: 'a', taskTitle: 'Algebra', durationSeconds: 60.8 }, { taskId: 'b', taskTitle: 'Biology', durationSeconds: 40.8 }], taskElapsedAtLink: 101.6 };
  const parts = finalizeTaskWork(work, 150)!;
  assert.deepEqual(parts.map(part => [part.taskId, part.durationSeconds]), [['a', 110], ['b', 40]]);
  assert.equal(finalizeTaskWork(work, 90)!.reduce((sum, part) => sum + part.durationSeconds, 0), 90);
  assert.equal(finalizeTaskWork(session, 30), undefined);
  assert.deepEqual(recordTaskSwitch({ ...session, phase: 'shortBreak' }, 90), { taskWork: [], taskElapsedAtLink: 0 });
});

test('editing a queued session duration preserves proportions and total seconds', async () => {
  const { scaleTaskWork } = await import('../src/utils/focusQueue');
  const scaled = scaleTaskWork([{ taskId: 'a', taskTitle: 'A', durationSeconds: 60 }, { taskId: 'b', taskTitle: 'B', durationSeconds: 120 }], 100);
  assert.deepEqual(scaled.map(part => part.durationSeconds), [33, 67]);
  assert.equal(scaled.reduce((sum, part) => sum + part.durationSeconds, 0), 100);
  assert.deepEqual(scaleTaskWork([], 100), []);
});

test('habit and goal focus remains separately attributed through queue normalization and switches', () => {
  const queue = normalizeFocusQueue([{ taskId: 'same', taskTitle: 'Task' }, { taskId: 'habit:same', taskTitle: 'Habit' }, { taskId: 'goal:same', taskTitle: 'Goal' }]);
  assert.deepEqual(queue.map(item => item.taskId), ['same', 'habit:same', 'goal:same']);
  const first = { ...session, taskId: queue[0].taskId, taskTitle: queue[0].taskTitle };
  const habit = { ...first, ...recordTaskSwitch(first, 30), taskId: queue[1].taskId, taskTitle: queue[1].taskTitle };
  const goal = { ...habit, ...recordTaskSwitch(habit, 70), taskId: queue[2].taskId, taskTitle: queue[2].taskTitle };
  assert.deepEqual(finalizeTaskWork(goal, 120)!.map(item => [item.taskId, item.durationSeconds]), [['same', 30], ['habit:same', 40], ['goal:same', 50]]);
});

test('saving the reordered queue preserves concurrent adds and explicit time limits', () => {
  const base = normalizeFocusQueue([{ taskId: 'a', taskTitle: 'A' }, { taskId: 'b', taskTitle: 'B', targetSeconds: 120 }]);
  const draft = orderFocusQueue(base, ['b', 'a']).map(item => item.taskId === 'b' ? { ...item, targetSeconds: 180 } : item);
  const latest = normalizeFocusQueue([...base, { taskId: 'c', taskTitle: 'C' }]);
  const saved = mergeFocusQueueDraft(base, draft, latest);
  assert.deepEqual(saved.map(item => [item.taskId, item.targetSeconds]), [['b', 180], ['a', undefined], ['c', undefined]]);
  assert.deepEqual(mergeFocusQueueDraft(base, base, orderFocusQueue(latest, ['c', 'b', 'a'])).map(item => item.taskId), ['c', 'b', 'a']);
});

test('completion advances to the next unfinished item and leaves skipped work reachable after reload', () => {
  const queue = normalizeFocusQueue(['skipped', 'a', 'done', 'b'].map(taskId => ({ taskId, taskTitle: taskId })));
  const finished = new Set(['a', 'done']);
  const eligible = (target: { taskId: string }) => !finished.has(target.taskId);
  const advanced = completeFocusQueueTarget(queue, 'a', eligible);
  assert.equal(advanced.next?.taskId, 'b');
  const switched = { ...session, ...rebaseTaskSwitch(session, 120, 120_000), ...focusTaskFields(advanced.next), focusQueue: advanced.queue };
  assert.equal(getElapsedSeconds(switched, 180_000), 180);
  assert.deepEqual(finalizeTaskWork(switched, 180)?.map(item => [item.taskId, item.durationSeconds]), [['a', 120], ['b', 60]]);
  finished.add('b');
  const exhausted = completeFocusQueueTarget(advanced.queue, 'b', eligible);
  assert.equal(exhausted.next, undefined);
  const restored = readActiveSession(JSON.stringify({ ...switched, ...focusTaskFields(), focusQueue: exhausted.queue, focusQueueAtEnd: true }));
  assert.ok(restored?.focusQueue);
  assert.equal(previousFocusTarget(restored.focusQueue, restored.taskId, restored.focusQueueAtEnd, eligible)?.taskId, 'skipped');
});

test('Shift+Click range addition preserves order, skips existing items, works backwards, and caps at queue limit', () => {
  const makeTask = (id: string): SegmentTask => ({
    id,
    title: `Task ${id}`,
    status: 'pending',
    dateId: '2026-12-05',
    segmentId: '',
    segmentName: '',
    createdAt: '2026-12-05T00:00:00.000Z',
  });
  const visible = ['t1', 't2', 't3', 't4', 't5'].map(makeTask);

  // Forward range t2..t4 when t3 is already queued
  const forward = appendFocusQueueRange(
    [{ taskId: 't3', taskTitle: 'Task t3', segmentId: null, segmentName: null, categoryId: null }],
    visible,
    't2',
    't4',
    5,
  );
  assert.deepEqual(forward.next.map(i => i.taskId), ['t3', 't2', 't4']);
  assert.equal(forward.addedCount, 2);
  assert.equal(forward.reachedLimit, false);

  // Backward range t5..t1 capped at limit=4
  const backward = appendFocusQueueRange(forward.next, visible, 't5', 't1', 4);
  assert.deepEqual(backward.next.map(i => i.taskId), ['t3', 't2', 't4', 't1']);
  assert.equal(backward.addedCount, 1);
  assert.equal(backward.reachedLimit, true);
});

test('toggleSelectAllFocusTargets adds missing visible tasks up to limit and deselects only visible tasks', () => {
  const makeTask = (id: string): SegmentTask => ({
    id,
    title: `Task ${id}`,
    status: 'pending',
    dateId: '2026-12-05',
    segmentId: '',
    segmentName: '',
    createdAt: '2026-12-05T00:00:00.000Z',
  });
  const visible = ['v1', 'v2', 'v3'].map(makeTask);
  const offscreenGoal = { taskId: 'goal:g1', taskTitle: 'Deep Work Goal', segmentId: null, segmentName: null, categoryId: null };

  // Partial selection -> adds missing visible tasks in order, keeping existing goal
  const selectedAll = toggleSelectAllFocusTargets([offscreenGoal, { taskId: 'v2', taskTitle: 'Task v2', segmentId: null, segmentName: null, categoryId: null }], visible, 10);
  assert.deepEqual(selectedAll.next.map(i => i.taskId), ['goal:g1', 'v2', 'v1', 'v3']);
  assert.equal(selectedAll.addedCount, 2);
  assert.equal(selectedAll.reachedLimit, false);

  // All visible already selected -> removes only visible tasks, keeping offscreen goal intact
  const deselectedVisible = toggleSelectAllFocusTargets(selectedAll.next, visible, 10);
  assert.deepEqual(deselectedVisible.next.map(i => i.taskId), ['goal:g1']);
  assert.equal(deselectedVisible.removedCount, 3);

  // Respects queue limit cleanly when adding visible tasks
  const capped = toggleSelectAllFocusTargets([offscreenGoal], visible, 2);
  assert.deepEqual(capped.next.map(i => i.taskId), ['goal:g1', 'v1']);
  assert.equal(capped.addedCount, 1);
  assert.equal(capped.reachedLimit, true);
});
