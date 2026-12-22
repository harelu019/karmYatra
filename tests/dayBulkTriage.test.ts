import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBulkTaskTriage } from '../src/lib/dayClosureIntent';
import type { SegmentTask } from '../src/types/tasks';

function makeTask(id: string, extra: Partial<SegmentTask> = {}): SegmentTask {
  return {
    id,
    title: `Task ${id}`,
    dateId: '2026-12-22',
    segmentId: '',
    segmentName: '',
    order: 0,
    status: 'pending',
    createdAt: '2026-12-22T00:00:00.000Z',
    ...extra,
  } as SegmentTask;
}

test('buildBulkTaskTriage sets all pending tasks to keep on Keep All on Today', () => {
  const tasks = [makeTask('a'), makeTask('b', { recurrenceSeriesId: 'series-1' })];
  assert.deepEqual(buildBulkTaskTriage(tasks, 'keep', new Set(['series-1'])), {
    a: 'keep',
    b: 'keep',
  });
});

test('buildBulkTaskTriage carries all pending tasks while preserving carry-both recurring conflict resolutions', () => {
  const tasks = [
    makeTask('a'),
    makeTask('b', { recurrenceSeriesId: 'series-1' }),
    makeTask('c', { recurrenceSeriesId: 'series-2' }),
  ];
  assert.deepEqual(buildBulkTaskTriage(tasks, 'carry', new Set(['series-1'])), {
    a: 'carry',
    b: 'carry-both',
    c: 'carry',
  });
});
