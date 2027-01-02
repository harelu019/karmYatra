import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getEffectiveTaskRecurrence,
  getRecurrenceOccurrenceId,
  getRecurrenceSubtaskId,
  getSeriesTemplateSubtasks,
  isActivelyRepeatingTask,
  isTemplateSubtaskActiveOnDate,
  parseRecurrenceSubtaskId,
  projectRecurringTasks,
} from '../src/utils/taskRecurrence';
import { buildActiveChildrenMap } from '../src/utils/taskHierarchy';
import { shouldPromptParentCompletion, subtaskCompletionKey } from '../src/utils/subtaskCollapse';
import { buildTaskDataPayload } from '../src/utils/taskPayload';
import { matchesTaskListFilters, makeTaskListSections, parseTaskListRoute } from '../src/utils/taskLists';
import type { SegmentTask } from '../src/types/tasks';

function makeTask(id: string, overrides: Partial<SegmentTask> = {}): SegmentTask {
  return {
    id,
    title: id,
    dateId: '2026-12-30',
    status: 'pending',
    segmentId: '',
    segmentName: '',
    createdAt: '2026-12-28T08:00:00Z',
    order: 0,
    ...overrides,
  };
}

test('parseRecurrenceSubtaskId handles underscores inside series IDs', () => {
  const parentOccId = getRecurrenceOccurrenceId('series_with_underscores', '2026-12-31');
  const projectedId = getRecurrenceSubtaskId(parentOccId, 'child_a_1');
  const parsed = parseRecurrenceSubtaskId(projectedId);
  assert.deepEqual(parsed, {
    parentOccurrenceId: parentOccId,
    templateChildId: 'child_a_1',
  });
  assert.equal(parseRecurrenceSubtaskId('plain-task-id'), undefined);
});

test('template subtasks mirror onto BOTH unsaved previews and already-saved non-root rec_* occurrences', () => {
  const root = makeTask('parent_root', {
    title: 'Morning routine',
    dateId: '2026-12-28',
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'parent_root',
    categoryId: 'cat-health',
    priority: 1,
  });
  const templateChild = makeTask('sub_stretch', {
    title: 'Stretch',
    dateId: '2026-12-28',
    parentTaskId: 'parent_root',
    isTemplateSubtask: true,
    recurrenceSeriesId: 'parent_root',
    effectiveFromDate: '2026-12-28',
    templateOrder: 0,
    estimatedMinutes: 10,
  });
  const savedOccId = getRecurrenceOccurrenceId('parent_root', '2026-12-30');
  const savedOccurrence = makeTask(savedOccId, {
    title: 'Morning routine (edited title)',
    dateId: '2026-12-30',
    recurrenceSeriesId: 'parent_root',
    recurrenceDateId: '2026-12-30',
    recurrence: { type: 'daily', parentSeriesId: 'parent_root' },
  });

  const projected = projectRecurringTasks(
    [root, templateChild, savedOccurrence],
    ['2026-12-30', '2026-12-31'],
    '2026-12-30',
    true,
  );

  // Saved occurrence on 2026-12-30 receives mirrored subtask preview.
  const expectedSavedSubId = getRecurrenceSubtaskId(savedOccId, 'sub_stretch');
  const mirroredOnSaved = projected.find((task) => task.id === expectedSavedSubId);
  assert.ok(mirroredOnSaved, 'mirrored subtask must appear on already-saved non-root occurrence');
  assert.equal(mirroredOnSaved.parentTaskId, savedOccId);
  assert.equal(mirroredOnSaved.recurrenceSourceSubtaskId, 'sub_stretch');
  assert.equal(mirroredOnSaved.isTemplateSubtask, undefined);

  // Unsaved preview on 2026-12-31 also receives mirrored subtask preview.
  const previewParentId = getRecurrenceOccurrenceId('parent_root', '2026-12-31');
  const mirroredOnPreview = projected.find((task) => task.id === getRecurrenceSubtaskId(previewParentId, 'sub_stretch'));
  assert.ok(mirroredOnPreview, 'mirrored subtask must appear on unsaved future preview');
  assert.equal(mirroredOnPreview.parentTaskId, previewParentId);
});

test('template subtask effective windows and suppression lists gate projection and active children map', () => {
  const root = makeTask('series-1', {
    dateId: '2026-12-28',
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'series-1',
    recurrenceSuppressedSubtaskIds: ['sub-old'],
  });
  const suppressedSub = makeTask('sub-old', {
    dateId: '2026-12-28',
    parentTaskId: 'series-1',
    isTemplateSubtask: true,
    recurrenceSeriesId: 'series-1',
    effectiveFromDate: '2026-12-28',
  });
  const futureSub = makeTask('sub-future', {
    dateId: '2026-12-28',
    parentTaskId: 'series-1',
    isTemplateSubtask: true,
    recurrenceSeriesId: 'series-1',
    effectiveFromDate: '2026-12-30',
    endedFromDate: '2027-01-01',
    templateOrder: 1,
  });

  assert.equal(isTemplateSubtaskActiveOnDate(futureSub, '2026-12-29'), false);
  assert.equal(isTemplateSubtaskActiveOnDate(futureSub, '2026-12-30'), true);
  assert.equal(isTemplateSubtaskActiveOnDate(futureSub, '2027-01-01'), false);

  const childrenMap = buildActiveChildrenMap([root, suppressedSub, futureSub]);
  const rootChildren = childrenMap.get('series-1') ?? [];
  assert.equal(rootChildren.length, 0, 'suppressed and not-yet-effective children stay hidden on root date');

  const templates = getSeriesTemplateSubtasks([root, suppressedSub, futureSub], 'series-1');
  assert.deepEqual(templates.map((item) => item.id), ['sub-old', 'sub-future']);
});

test('linked subtasks live-inherit parent repeat rule via lookup', () => {
  const parent = makeTask('p1', {
    dateId: '2026-12-30',
    recurrence: { type: 'weekdays' },
    recurrenceSeriesId: 'p1',
  });
  const child = makeTask('c1', {
    dateId: '2026-12-30',
    parentTaskId: 'p1',
  });
  const lookup = new Map([
    [parent.id, parent],
    [child.id, child],
  ]);

  assert.equal(isActivelyRepeatingTask(child), false);
  assert.equal(isActivelyRepeatingTask(child, lookup), true);
  assert.deepEqual(getEffectiveTaskRecurrence(child, lookup), { type: 'weekdays' });
});

test('buildTaskDataPayload preserves template subtask fields while stripping forbidden inherited fields', () => {
  const payload = buildTaskDataPayload({
    title: 'Template step',
    dateId: '2026-12-30',
    segmentId: '',
    segmentName: '',
    parentTaskId: 'series-1',
    categoryId: 'cat-should-strip',
    priority: 1,
    estimateMode: 'sum_with_subtasks',
    isTemplateSubtask: true,
    recurrenceSeriesId: 'series-1',
    effectiveFromDate: '2026-12-30',
    endedFromDate: '2027-01-10',
    templateOrder: 2,
  }, { todayId: '2026-12-30', autoCapitalizeTasks: false });

  assert.equal(payload.parentTaskId, 'series-1');
  assert.equal(payload.isTemplateSubtask, true);
  assert.equal(payload.recurrenceSeriesId, 'series-1');
  assert.equal(payload.effectiveFromDate, '2026-12-30');
  assert.equal(payload.endedFromDate, '2027-01-10');
  assert.equal(payload.templateOrder, 2);
  assert.equal('categoryId' in payload, false);
  assert.equal('priority' in payload, false);
  assert.equal('estimateMode' in payload, false);
});

test('shouldPromptParentCompletion ignores dropped linked children and triggers only for pending parents', () => {
  const activeChild = makeTask('c-active', { parentTaskId: 'p1', status: 'finished' });
  const droppedChild = makeTask('c-dropped', { parentTaskId: 'p1', status: 'dropped' });
  const snapshot = { linkedChildren: [activeChild, droppedChild], checklistItems: [] };
  const target = { kind: 'linked' as const, id: 'c-active' };
  const completed = new Set([subtaskCompletionKey(target)]);

  assert.equal(
    shouldPromptParentCompletion('pending', snapshot, { type: 'complete', target }, completed, new Set()),
    true,
  );
  assert.equal(
    shouldPromptParentCompletion('finished', snapshot, { type: 'complete', target }, completed, new Set()),
    false,
  );
  assert.equal(
    shouldPromptParentCompletion('pending', snapshot, { type: 'reopen' }, completed, new Set()),
    false,
  );
});

test('taskLists filters and sorts subtasks using live parent-inherited category, priority, and repeat status', () => {
  const parent = makeTask('parent', {
    title: 'Weekly review',
    dateId: '2026-12-30',
    categoryId: 'cat-work',
    priority: 1,
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'parent',
    estimateMode: 'sum_with_subtasks',
    estimatedMinutes: 5,
  });
  const child = makeTask('child', {
    title: 'Review calendar',
    dateId: '2026-12-30',
    parentTaskId: 'parent',
    estimatedMinutes: 20,
  });
  const lookup = new Map([
    [parent.id, parent],
    [child.id, child],
  ]);

  const repeatingRoute = parseTaskListRoute('?view=all&categoryId=cat-work&priority=1&repeat=repeating');
  const oneTimeRoute = parseTaskListRoute('?view=all&categoryId=cat-work&priority=1&repeat=non_repeating');
  const searchIndex = new Map([
    [parent.id, 'weekly review'],
    [child.id, 'review calendar'],
  ]);

  assert.equal(
    matchesTaskListFilters(child, repeatingRoute, searchIndex, [], '2026-12-30', undefined, undefined, lookup),
    true,
  );
  assert.equal(
    matchesTaskListFilters(child, oneTimeRoute, searchIndex, [], '2026-12-30', undefined, undefined, lookup),
    false,
  );

  const sections = makeTaskListSections({
    route: parseTaskListRoute('?view=all&sort=estimate'),
    todayId: '2026-12-30',
    savedTasks: [parent, child],
    savedIds: new Set([parent.id, child.id]),
    dayTasks: [parent, child],
    dateWindow: ['2026-12-30'],
    searchIndex,
  });
  assert.ok(sections.length > 0);
});
