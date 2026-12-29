import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FocusSession } from '../src/types/focus';
import { rollbackOptimisticFocusSession } from '../src/utils/focusSessionRollback';

function makeSession(id: string, updatedAt: string, notes = ''): FocusSession {
  return {
    schemaVersion: 1,
    id,
    uid: 'u1',
    mode: 'pomodoro',
    phase: 'focus',
    startedAt: updatedAt,
    endedAt: updatedAt,
    durationSeconds: 1500,
    targetDurationSeconds: 1500,
    completed: true,
    focusCyclesCompleted: 1,
    notes,
    distractions: [],
    createdAt: updatedAt,
    updatedAt,
    isManual: false,
  };
}

test('rollback removes failed new session when unchanged', () => {
  const s1 = makeSession('s1', '2026-01-01T10:00:00.000Z');
  const s2 = makeSession('s2', '2026-01-01T11:00:00.000Z');
  const next = rollbackOptimisticFocusSession([s2, s1], 's2', '2026-01-01T11:00:00.000Z', undefined);
  assert.deepEqual(next.map((s) => s.id), ['s1']);
});

test('rollback restores replaced session when failed write is still current', () => {
  const prev = makeSession('s1', '2026-01-01T09:00:00.000Z', 'original');
  const failed = makeSession('s1', '2026-01-01T10:00:00.000Z', 'failed write');
  const next = rollbackOptimisticFocusSession([failed], 's1', '2026-01-01T10:00:00.000Z', prev);
  assert.equal(next.length, 1);
  assert.equal(next[0].notes, 'original');
});

test('rollback never clobbers a concurrent newer edit or delete', () => {
  const prev = makeSession('s1', '2026-01-01T09:00:00.000Z', 'original');
  const newerEdit = makeSession('s1', '2026-01-01T10:05:00.000Z', 'newer local edit');
  const afterEdit = rollbackOptimisticFocusSession([newerEdit], 's1', '2026-01-01T10:00:00.000Z', prev);
  assert.equal(afterEdit.length, 1);
  assert.equal(afterEdit[0].notes, 'newer local edit');

  const afterDelete = rollbackOptimisticFocusSession([], 's1', '2026-01-01T10:00:00.000Z', prev);
  assert.equal(afterDelete.length, 0);
});
