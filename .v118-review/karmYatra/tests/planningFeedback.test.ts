import test from 'node:test';
import assert from 'node:assert/strict';
import { availablePlanningMinutes, getPlanningFeedback } from '../src/utils/planningFeedback';
import type { SegmentTask } from '../src/types/tasks';
import type { FocusSession } from '../src/types/focus';
const settings = { dailyFocusGoalMinutes: 120, dayBoundaryHour: 4, sleepBlockEnabled: true, sleepBlockStart: '22:00', sleepBlockEnd: '06:00' };
const task = { id: 'study', dateId: '2026-11-02', title: 'Study', status: 'pending', segmentId: '', segmentName: '', createdAt: '2026-11-02', estimatedMinutes: 90 } satisfies SegmentTask;
const session = { id: 'focus', taskId: task.id, phase: 'focus', startedAt: new Date(2026, 10, 2, 20).toISOString(), endedAt: new Date(2026, 10, 2, 20, 30).toISOString(), durationSeconds: 1800 } as FocusSession;
test('remaining waking time handles overnight sleep and past dates', () => {
  assert.equal(availablePlanningMinutes(task.dateId, settings, new Date(2026, 10, 2, 21).getTime()), 60);
  assert.equal(availablePlanningMinutes(task.dateId, settings, new Date(2026, 10, 2, 23).getTime()), 0);
  assert.equal(availablePlanningMinutes(task.dateId, settings, new Date(2026, 10, 3, 7).getTime()), 0);
});
test('remaining work uses actual focus, excludes breaks, deduplicates sessions and counts missing estimates', () => {
  const result = getPlanningFeedback([task, { ...task, id: 'unknown', estimatedMinutes: undefined }], [session, session, { ...session, id: 'break', phase: 'shortBreak' }], task.dateId, settings, new Date(2026, 10, 2, 21, 30).getTime());
  assert.equal(result.focusedMinutes, 30);
  assert.equal(result.remainingMinutes, 60);
  assert.equal(result.capacityMinutes, 30);
  assert.equal(result.overbookedMinutes, 30);
  assert.equal(result.unestimatedCount, 1);
});
test('estimate comparison ignores untracked completions and excludes trashed work', () => {
  const result = getPlanningFeedback([{ ...task, status: 'finished' }, { ...task, id: 'untracked', status: 'finished' }, { ...task, id: 'trashed', deletedAt: 'now' }], [session], task.dateId, settings, new Date(2026, 10, 2, 21).getTime());
  assert.equal(result.comparisons, 1);
  assert.equal(result.actualMinutes, 30);
  assert.equal(result.estimatedMinutes, 90);
  assert.equal(result.remainingMinutes, 0);
});
