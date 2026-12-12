import test from 'node:test';
import assert from 'node:assert/strict';
import { getGoalFocusSeconds } from '../src/utils/goalFocusTotals';
import type { FocusSession } from '../src/types/focus';

function session(id: string, goalId: string | null | undefined, phase: FocusSession['phase'], durationSeconds: number): FocusSession {
  return { schemaVersion: 1, id, uid: 'user', mode: 'flow', phase, startedAt: '', endedAt: '', durationSeconds, targetDurationSeconds: durationSeconds, completed: true, goalId, createdAt: '', updatedAt: '' };
}

test('goal totals include only focus sessions explicitly linked to that goal', () => {
  const records = [
    session('a', 'goal-1', 'focus', 600),
    session('b', 'goal-1', 'shortBreak', 300),
    session('c', 'goal-2', 'focus', 120),
    session('d', null, 'focus', 90),
  ];
  assert.equal(getGoalFocusSeconds(records, 'goal-1'), 600);
  assert.equal(getGoalFocusSeconds(records, 'missing'), 0);
});
