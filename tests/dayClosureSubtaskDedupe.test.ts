import assert from 'node:assert/strict';
import test from 'node:test';
import { planTaskTriage } from '../src/lib/dayClosureIntent';
import type { SegmentTask } from '../src/types/tasks';

function makeTask(overrides: Partial<SegmentTask> & { id: string; title: string; dateId: string }): SegmentTask {
  return {
    segmentId: '',
    segmentName: '',
    status: 'pending',
    order: 0,
    estimatedMinutes: 25,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

const DAILY = { type: 'daily' as const, interval: 1 };

test('replacing a recurring parent suppresses tomorrow recurring children including completed-today siblings', () => {
  const parentToday = makeTask({
    id: 'parent_series',
    title: 'Revision work',
    dateId: '2026-12-30',
    recurrence: DAILY,
  });
  const pendingChildToday = makeTask({
    id: 'child_1',
    title: 'Math drill',
    dateId: '2026-12-30',
    parentTaskId: 'parent_series',
    recurrence: DAILY,
  });
  const finishedChildToday = makeTask({
    id: 'child_2',
    title: 'Science notes',
    dateId: '2026-12-30',
    parentTaskId: 'parent_series',
    status: 'finished',
    recurrence: DAILY,
  });

  const parentTomorrow = makeTask({
    id: 'rec_parent_series_2026-12-31',
    title: 'Revision work',
    dateId: '2026-12-31',
    recurrenceSeriesId: 'parent_series',
    recurrence: { ...DAILY, parentSeriesId: 'parent_series' },
  });
  const pendingChildTomorrow = makeTask({
    id: 'rec_child_1_2026-12-31',
    title: 'Math drill',
    dateId: '2026-12-31',
    parentTaskId: 'rec_parent_series_2026-12-31',
    recurrenceSeriesId: 'child_1',
    recurrence: { ...DAILY, parentSeriesId: 'child_1' },
  });
  const finishedChildTomorrow = makeTask({
    id: 'rec_child_2_2026-12-31',
    title: 'Science notes',
    dateId: '2026-12-31',
    parentTaskId: 'rec_parent_series_2026-12-31',
    recurrenceSeriesId: 'child_2',
    recurrence: { ...DAILY, parentSeriesId: 'child_2' },
  });

  const result = planTaskTriage(
    [parentToday, pendingChildToday],
    [parentTomorrow, pendingChildTomorrow, finishedChildTomorrow],
    { parent_series: 'carry', child_1: 'carry' },
    [parentToday, pendingChildToday, finishedChildToday],
  );

  // Only carried parent + carried child remain; tomorrow's parent and BOTH recurring children are suppressed.
  assert.deepEqual(
    result.carried.map((t) => t.id),
    ['parent_series', 'child_1'],
  );
  assert.deepEqual(result.planned.map((t) => t.id), []);
});

test('keep both preserves tomorrow recurring parent and its fresh children intact', () => {
  const parentToday = makeTask({
    id: 'parent_series',
    title: 'Revision work',
    dateId: '2026-12-30',
    recurrence: DAILY,
  });
  const pendingChildToday = makeTask({
    id: 'child_1',
    title: 'Math drill',
    dateId: '2026-12-30',
    parentTaskId: 'parent_series',
    recurrence: DAILY,
  });
  const parentTomorrow = makeTask({
    id: 'rec_parent_series_2026-12-31',
    title: 'Revision work',
    dateId: '2026-12-31',
    recurrenceSeriesId: 'parent_series',
    recurrence: { ...DAILY, parentSeriesId: 'parent_series' },
  });
  const pendingChildTomorrow = makeTask({
    id: 'rec_child_1_2026-12-31',
    title: 'Math drill',
    dateId: '2026-12-31',
    parentTaskId: 'rec_parent_series_2026-12-31',
    recurrenceSeriesId: 'child_1',
    recurrence: { ...DAILY, parentSeriesId: 'child_1' },
  });

  const result = planTaskTriage(
    [parentToday, pendingChildToday],
    [parentTomorrow, pendingChildTomorrow],
    { parent_series: 'carry-both', child_1: 'carry-both' },
    [parentToday, pendingChildToday],
  );

  assert.deepEqual(
    result.carried.map((t) => t.id),
    ['parent_series', 'child_1'],
  );
  assert.deepEqual(
    result.planned.map((t) => t.id),
    ['rec_parent_series_2026-12-31', 'rec_child_1_2026-12-31'],
  );
});

test('standalone single-child carry keeps tomorrow parent and unrelated siblings visible', () => {
  const parentToday = makeTask({
    id: 'parent_series',
    title: 'Revision work',
    dateId: '2026-12-30',
    recurrence: DAILY,
  });
  const childToday = makeTask({
    id: 'child_1',
    title: 'Math drill',
    dateId: '2026-12-30',
    parentTaskId: 'parent_series',
    recurrence: DAILY,
  });
  const parentTomorrow = makeTask({
    id: 'rec_parent_series_2026-12-31',
    title: 'Revision work',
    dateId: '2026-12-31',
    recurrenceSeriesId: 'parent_series',
    recurrence: { ...DAILY, parentSeriesId: 'parent_series' },
  });
  const childTomorrow = makeTask({
    id: 'rec_child_1_2026-12-31',
    title: 'Math drill',
    dateId: '2026-12-31',
    parentTaskId: 'rec_parent_series_2026-12-31',
    recurrenceSeriesId: 'child_1',
    recurrence: { ...DAILY, parentSeriesId: 'child_1' },
  });

  // Only the child is carried while the parent stays dropped/kept.
  const result = planTaskTriage(
    [parentToday, childToday],
    [parentTomorrow, childTomorrow],
    { parent_series: 'keep', child_1: 'carry' },
    [parentToday, childToday],
  );

  assert.deepEqual(result.carried.map((t) => t.id), ['child_1']);
  assert.deepEqual(result.planned.map((t) => t.id), ['rec_parent_series_2026-12-31']);
});
