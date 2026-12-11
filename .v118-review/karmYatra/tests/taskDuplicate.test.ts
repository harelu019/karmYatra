import assert from 'node:assert/strict';
import { test } from 'node:test';
import { taskDuplicateInput } from '../src/utils/taskDuplicate';
import type { SegmentTask } from '../src/types/tasks';

test('duplicating an occurrence copies its details without sharing its progress or series', () => {
  const source: SegmentTask = {
    id: 'original', title: 'Practice', dateId: '2026-11-12', segmentId: '', segmentName: '',
    status: 'finished', createdAt: '2026-11-12T10:00:00Z', actualMinutes: 45,
    estimatedMinutes: 60, notes: 'Review mistakes', categoryId: 'math', goalId: 'goal',
    scheduledTime: '10:30', reminderEnabled: true, reminderMinutesBefore: 15,
    recurrence: { type: 'daily' }, recurrenceSeriesId: 'series', completionDates: ['2026-11-12'],
    subtasks: [{ id: 'first', title: 'Solve', completed: true }], tags: ['jee'],
  };
  const copy = taskDuplicateInput(source);
  assert.equal(copy.title, source.title);
  assert.equal(copy.dateId, source.dateId);
  assert.equal(copy.notes, source.notes);
  assert.equal(copy.goalId, source.goalId);
  assert.equal(copy.scheduledTime, source.scheduledTime);
  assert.equal(copy.reminderEnabled, true);
  assert.deepEqual(copy.tags, ['jee']);
  assert.notEqual(copy.tags, source.tags);
  assert.equal(copy.subtasks?.[0].completed, false);
  assert.notEqual(copy.subtasks?.[0].id, 'first');
  for (const field of ['id', 'status', 'actualMinutes', 'completionDates', 'recurrence', 'recurrenceSeriesId', 'createdAt']) assert.equal(field in copy, false);
});
