// Cross-module inheritance, visibility, Inbox recurrence, analysis/block-tracking,
// and Day Closure/Purge contract tests for linked and repeating subtasks.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import type { SegmentTask } from '../src/types/tasks';
import type { TimeSegment } from '../src/types/habits';
import { buildAnalysisItemDetails } from '../src/utils/analysisItemDetails';
import { resolveAnalysisWindow } from '../src/utils/analysisTelemetry';
import { blockTrackingTasks } from '../src/utils/blockTrackingTasks';
import {
  buildActiveChildrenMap,
  computeEffectiveEstimateMinutes,
  isChildVisibleOnParentDay,
} from '../src/utils/taskHierarchy';
import {
  getRecurrenceOccurrenceId,
  getRecurrenceSubtaskId,
  projectRecurringTasks,
} from '../src/utils/taskRecurrence';
import { makeTaskListSections, parseTaskListRoute } from '../src/utils/taskLists';

const todayId = '2026-12-30';
const tomorrowId = '2026-12-31';

function makeTask(id: string, overrides: Partial<SegmentTask> = {}): SegmentTask {
  return {
    id,
    title: id,
    dateId: todayId,
    status: 'pending',
    segmentId: '',
    segmentName: '',
    createdAt: '2026-12-28T08:00:00Z',
    order: 0,
    ...overrides,
  };
}

test('buildAnalysisItemDetails uses live parent category, priority, and summed estimates for subtasks', () => {
  const parent = makeTask('parent-an', {
    title: 'Deep study',
    categoryId: 'cat-physics',
    priority: 1,
    estimateMode: 'sum_with_subtasks',
    estimatedMinutes: 10,
  });
  const child = makeTask('child-an', {
    title: 'Solve problems',
    parentTaskId: parent.id,
    estimatedMinutes: 25,
  });
  const detail = buildAnalysisItemDetails({
    window: resolveAnalysisWindow({ preset: 'custom', todayId, customStart: '2026-12-28', customEnd: '2026-12-31' }),
    todayId,
    dayBoundaryHour: 4,
    tasks: [parent, child],
    habits: [],
    habitHistory: {},
    goals: [],
    categories: [{ id: 'cat-physics', name: 'Physics', color: '#3b82f6', isSubject: true, order: 0, createdAt: '2026-12-01T00:00:00Z' }],
    includeGoalLinks: false,
    includeNotes: false,
  });

  const joined = detail.tasks.join('\n');
  assert.match(joined, /"Deep study".*35 min/i);
  assert.match(joined, /"Solve problems"/);
  assert.match(joined, /Physics/);
});

test('blockTrackingTasks uses computeEffectiveEstimateMinutes for overlap duration and groups unlinked same-day subtasks', () => {
  const segment: TimeSegment = {
    id: 'morning',
    name: 'Morning Block',
    startTime: '09:00',
    endTime: '10:00',
    habits: [],
    createdAt: '2026-12-01T00:00:00Z',
  };
  const overlappingParent = makeTask('overlap-parent', {
    scheduledTime: '08:45',
    estimatedMinutes: 10, // alone ends at 08:55 (0 min overlap!)
    estimateMode: 'sum_with_subtasks',
  });
  const overlappingChild = makeTask('overlap-child', {
    parentTaskId: overlappingParent.id,
    estimatedMinutes: 30, // effective = 40 min -> ends at 09:25 (25 min overlap!)
  });
  const linkedParent = makeTask('linked-parent', {
    segmentId: segment.id,
    segmentName: segment.name,
  });
  const unlinkedChild = makeTask('unlinked-child', {
    parentTaskId: linkedParent.id,
    estimatedMinutes: 15,
  });
  const droppedChild = makeTask('dropped-child', {
    parentTaskId: linkedParent.id,
    status: 'dropped',
  });

  const result = blockTrackingTasks(segment, todayId, tomorrowId, [
    overlappingParent,
    overlappingChild,
    linkedParent,
    unlinkedChild,
    droppedChild,
  ]);

  const overlapEntry = result.find((item) => item.task.id === overlappingParent.id);
  assert.ok(overlapEntry, 'parent whose summed child estimate overlaps the block must appear as overlap');
  assert.equal(overlapEntry.reason, 'overlap');
  assert.equal(overlapEntry.overlapMinutes, 25);

  assert.equal(result.some((item) => item.task.id === unlinkedChild.id && item.reason === 'linked'), true);
  assert.equal(result.some((item) => item.task.id === droppedChild.id), false, 'dropped subtasks stay excluded from block tracking');
});

test('isChildVisibleOnParentDay and buildActiveChildrenMap enforce effective windows and suppression lists', () => {
  const parent = makeTask('vis-parent', {
    dateId: todayId,
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'vis-parent',
    recurrenceSuppressedSubtaskIds: ['vis-suppressed'],
  });
  const visible = makeTask('vis-ok', {
    parentTaskId: parent.id,
    dateId: todayId,
    isTemplateSubtask: true,
    effectiveFromDate: '2026-12-28',
    endedFromDate: tomorrowId,
  });
  const suppressed = makeTask('vis-suppressed', {
    parentTaskId: parent.id,
    dateId: todayId,
    isTemplateSubtask: true,
    effectiveFromDate: '2026-12-28',
  });
  const futureOnly = makeTask('vis-future', {
    parentTaskId: parent.id,
    dateId: todayId,
    isTemplateSubtask: true,
    effectiveFromDate: tomorrowId,
  });
  const alreadyEnded = makeTask('vis-ended', {
    parentTaskId: parent.id,
    dateId: todayId,
    isTemplateSubtask: true,
    effectiveFromDate: '2026-12-20',
    endedFromDate: todayId,
  });

  assert.equal(isChildVisibleOnParentDay(visible, parent), true);
  assert.equal(isChildVisibleOnParentDay(suppressed, parent), false);
  assert.equal(isChildVisibleOnParentDay(futureOnly, parent), false);
  assert.equal(isChildVisibleOnParentDay(alreadyEnded, parent), false);

  const activeMap = buildActiveChildrenMap([parent, visible, suppressed, futureOnly, alreadyEnded]);
  assert.deepEqual((activeMap.get(parent.id) ?? []).map((t) => t.id), [visible.id]);
});

test('computeEffectiveEstimateMinutes handles sum_with_subtasks and manual modes accurately', () => {
  const parentSum = makeTask('est-sum', { estimateMode: 'sum_with_subtasks', estimatedMinutes: 15 });
  const parentManual = makeTask('est-manual', { estimateMode: 'manual', estimatedMinutes: 15 });
  const children = [
    makeTask('c1', { parentTaskId: 'est-sum', estimatedMinutes: 20 }),
    makeTask('c2', { parentTaskId: 'est-sum', estimatedMinutes: 10 }),
    makeTask('c3', { parentTaskId: 'est-sum', status: 'dropped', estimatedMinutes: 99 }),
  ];

  assert.equal(computeEffectiveEstimateMinutes(parentSum, children).effectiveEstimatedMinutes, 45);
  assert.equal(computeEffectiveEstimateMinutes(parentManual, children).effectiveEstimatedMinutes, 15);
});

test('Inbox repeating parent with template subtasks stays unscheduled without spawning fake overdue dates', () => {
  const inboxRoot = makeTask('inbox-rep', {
    title: 'Monthly taxes',
    dateId: 'inbox',
    isInbox: true,
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'inbox-rep',
  });
  const inboxSub = makeTask('inbox-sub', {
    title: 'Collect receipts',
    dateId: 'inbox',
    isInbox: true,
    parentTaskId: inboxRoot.id,
    isTemplateSubtask: true,
    recurrenceSeriesId: inboxRoot.id,
    estimatedMinutes: 20,
  });

  const projected = projectRecurringTasks([inboxRoot, inboxSub], [todayId, tomorrowId], todayId, true);
  assert.equal(projected.some((t) => t.id.startsWith('rec_') && t.recurrenceSeriesId === inboxRoot.id), false);

  const sections = makeTaskListSections({
    route: parseTaskListRoute('?view=all'),
    todayId,
    savedTasks: [inboxRoot, inboxSub],
    savedIds: new Set([inboxRoot.id, inboxSub.id]),
    dayTasks: [inboxRoot, inboxSub],
    dateWindow: [todayId, tomorrowId],
    searchIndex: new Map([
      [inboxRoot.id, 'monthly taxes'],
      [inboxSub.id, 'collect receipts'],
    ]),
  });
  const allRows = sections.flatMap((section) => section.entries.map((entry) => entry.task));
  assert.equal(allRows.some((t) => t.id === inboxRoot.id && t.isInbox), true);
});

test('explicit isTemplateSubtask still mirrors onto saved rec_* occurrences even when a legacy child exists alongside a custom saved child', () => {
  const root = makeTask('mix-root', {
    dateId: '2026-12-28',
    recurrence: { type: 'daily' },
    recurrenceSeriesId: 'mix-root',
  });
  const legacyChild = makeTask('mix-legacy', {
    dateId: '2026-12-28',
    parentTaskId: root.id,
    // no isTemplateSubtask flag
  });
  const explicitTemplate = makeTask('mix-explicit', {
    dateId: '2026-12-28',
    parentTaskId: root.id,
    isTemplateSubtask: true,
    recurrenceSeriesId: root.id,
    effectiveFromDate: '2026-12-28',
  });
  const savedOcc = makeTask(getRecurrenceOccurrenceId(root.id, todayId), {
    dateId: todayId,
    recurrenceSeriesId: root.id,
    recurrenceDateId: todayId,
    recurrence: { type: 'daily', parentSeriesId: root.id },
  });
  const customChild = makeTask('mix-custom-today', {
    dateId: todayId,
    parentTaskId: savedOcc.id,
  });

  const projected = projectRecurringTasks([root, legacyChild, explicitTemplate, savedOcc, customChild], [todayId], todayId, true);
  assert.equal(
    projected.some((t) => t.id === getRecurrenceSubtaskId(savedOcc.id, legacyChild.id)),
    false,
    'legacy non-template child must yield to saved occurrence custom children',
  );
  assert.equal(
    projected.some((t) => t.id === getRecurrenceSubtaskId(savedOcc.id, explicitTemplate.id)),
    true,
    'explicit isTemplateSubtask must still mirror onto saved pending occurrence',
  );
});

test('purgeTrashedTask and dayClosure preserve subtask detach and recsub_* guard contracts', () => {
  const purgeSrc = readFileSync('src/utils/purgeTrashedTask.ts', 'utf8');
  assert.match(purgeSrc, /where\('parentTaskId',\s*'==',\s*id\)/);
  assert.match(purgeSrc, /parentTaskId:\s*deleteField\(\)/);
  assert.match(purgeSrc, /isTemplateSubtask:\s*deleteField\(\)/);
  assert.match(purgeSrc, /if \(!child\.categoryId && task\.categoryId\) detachPatch\.categoryId = task\.categoryId;/);
  assert.match(purgeSrc, /if \(child\.priority === undefined && task\.priority !== undefined\) detachPatch\.priority = task\.priority;/);

  const closureSrc = readFileSync('src/lib/dayClosure.ts', 'utf8');
  assert.match(closureSrc, /!task\.id\.startsWith\('rec_'\)\s*&&\s*!task\.id\.startsWith\('recsub_'\)/);
  assert.match(closureSrc, /if \(task\.parentTaskId && !guarded\.has\(task\.parentTaskId\)\)/);
});
