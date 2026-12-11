import test from 'node:test';
import assert from 'node:assert/strict';
import { blockTrackingTasks, compareBlockTaskTime } from '../src/utils/blockTrackingTasks';
import type { SegmentTask } from '../src/types/tasks';
import type { TimeSegment } from '../src/types/habits';
const date = '2026-11-23';
const next = '2026-11-24';
const block: TimeSegment = { id: 'morning', name: 'Morning', startTime: '12:00', endTime: '15:30', createdAt: '', habits: [] };
const task = (id: string, scheduledTime?: string, edits: Partial<SegmentTask> = {}): SegmentTask =>
  ({ id, scheduledTime, title: id, dateId: date, segmentId: '', segmentName: '', status: 'pending', createdAt: '', ...edits });

test('card and checklist order tasks by scheduled time before unscheduled tasks', () => {
  const items = [task('maths', '12:35'), task('chemistry', '12:15'), task('reading', undefined), task('physics', '14:30')];
  assert.deepEqual([...items].sort(compareBlockTaskTime).map(t => t.id), ['chemistry', 'maths', 'physics', 'reading']);
});

test('includes overlaps and linked tasks once, excluding adjacent slots, inbox and Trash', () => {
  const linked = task('linked', undefined, { segmentId: block.id });
  const overlaps = task('before', '11:40', { estimatedMinutes: 45 });
  const both = task('during', '12:45', { segmentId: block.id });
  const items = [linked, overlaps, both, both, task('ends-at-start', '11:30', { estimatedMinutes: 30 }),
    task('starts-at-end', '15:30'), task('trashed', '12:00', { deletedAt: date }), task('inbox', '12:00', { isInbox: true })];
  assert.deepEqual(blockTrackingTasks(block, date, next, items).map(({ task, reason, overlapMinutes }) => [task.id, reason, overlapMinutes]),
    [['before', 'overlap', 25], ['during', 'linked', undefined], ['linked', 'linked', undefined]]);
});

test('overnight block includes only next-day tasks scheduled before its end', () => {
  const overnight = { ...block, startTime: '23:00', endTime: '01:00', endsNextDay: true };
  const items = [task('first', '23:50'), task('second', '00:45', { dateId: next }), task('too-late', '01:00', { dateId: next })];
  assert.deepEqual(blockTrackingTasks(overnight, date, next, items).map(({ task }) => task.id), ['first', 'second']);
});
