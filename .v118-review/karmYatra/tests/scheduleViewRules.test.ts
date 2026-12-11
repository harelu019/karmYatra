import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareScheduleTasksUnscheduledFirst,
  resolveRecordedCapsuleLayout,
  resolveScheduleLayerVisibility,
} from '../src/utils/scheduleViewRules';
import type { SegmentTask } from '../src/types/tasks';

const makeTask = (id: string, overrides: Partial<SegmentTask> = {}): SegmentTask => ({
  id,
  title: id,
  status: 'pending',
  dateId: '2026-12-05',
  segmentId: '',
  segmentName: '',
  createdAt: '2026-12-05T08:00:00.000Z',
  ...overrides,
});

test('quick schedule omits logged focus/break sessions and forecast while showing planned items', () => {
  const vis = resolveScheduleLayerVisibility({
    viewMode: 'day',
    quick: true,
    showRecorded: true,
    hasSidePanel: false,
    weekTimelineFilter: 'both',
  });
  assert.deepEqual(vis, {
    showPlan: true,
    showLogged: false,
    showMonthRecorded: false,
    showForecast: false,
  });
});

test('weekly calendar hides logged sessions by default and exposes planned/both/logged modes exclusively in week view', () => {
  assert.deepEqual(
    resolveScheduleLayerVisibility({
      viewMode: 'week',
      quick: false,
      showRecorded: true,
      hasSidePanel: false,
      weekTimelineFilter: 'planned',
    }),
    { showPlan: true, showLogged: false, showMonthRecorded: false, showForecast: false },
  );

  assert.deepEqual(
    resolveScheduleLayerVisibility({
      viewMode: 'week',
      quick: false,
      showRecorded: false,
      hasSidePanel: false,
      weekTimelineFilter: 'both',
    }),
    { showPlan: true, showLogged: true, showMonthRecorded: false, showForecast: false },
  );

  assert.deepEqual(
    resolveScheduleLayerVisibility({
      viewMode: 'week',
      quick: false,
      showRecorded: true,
      hasSidePanel: false,
      weekTimelineFilter: 'logged',
    }),
    { showPlan: false, showLogged: true, showMonthRecorded: false, showForecast: false },
  );
});

test('monthly calendar never shows logged focus or break sessions regardless of recorded/week toggles', () => {
  for (const showRecorded of [true, false]) {
    for (const weekTimelineFilter of ['planned', 'both', 'logged'] as const) {
      assert.deepEqual(
        resolveScheduleLayerVisibility({
          viewMode: 'month',
          quick: false,
          showRecorded,
          hasSidePanel: false,
          weekTimelineFilter,
        }),
        { showPlan: true, showLogged: false, showMonthRecorded: false, showForecast: false },
      );
    }
  }
});

test('full day schedule shows logged sessions and forecast only when showRecorded is true and side panel is closed', () => {
  assert.deepEqual(
    resolveScheduleLayerVisibility({
      viewMode: 'day',
      quick: false,
      showRecorded: true,
      hasSidePanel: false,
      weekTimelineFilter: 'planned',
    }),
    { showPlan: true, showLogged: true, showMonthRecorded: false, showForecast: true },
  );
  assert.deepEqual(
    resolveScheduleLayerVisibility({
      viewMode: 'day',
      quick: false,
      showRecorded: true,
      hasSidePanel: true,
      weekTimelineFilter: 'planned',
    }),
    { showPlan: true, showLogged: false, showMonthRecorded: false, showForecast: false },
  );
});

test('compareScheduleTasksUnscheduledFirst places unscheduled tasks ahead of timed tasks, then orders by time, priority, and title', () => {
  const input = [
    makeTask('Late Low', { scheduledTime: '17:00', priority: 3 }),
    makeTask('Early High', { scheduledTime: '08:30', priority: 1 }),
    makeTask('Unscheduled Low', { priority: 3 }),
    makeTask('Unscheduled High', { priority: 1 }),
    makeTask('Same Time B', { scheduledTime: '08:30', priority: 2 }),
    makeTask('Same Time A', { scheduledTime: '08:30', priority: 2 }),
  ];

  const sorted = [...input].sort(compareScheduleTasksUnscheduledFirst).map((t) => t.id);
  assert.deepEqual(sorted, [
    'Unscheduled High',
    'Unscheduled Low',
    'Early High',
    'Same Time A',
    'Same Time B',
    'Late Low',
  ]);
});

test('resolveRecordedCapsuleLayout uses split or full-width continuous capsule in week view and preserves day/month rules', () => {
  // Week 'planned': no capsule
  assert.deepEqual(
    resolveRecordedCapsuleLayout({
      viewMode: 'week',
      quick: false,
      showPlan: true,
      showLogged: false,
      hasSidePanel: false,
      scheduleTimelineLayout: 'split',
    }),
    { split: false, useCapsule: false, capsuleFullWidth: false },
  );

  // Week 'both': split lane with continuous capsule (even if day setting is single or sidePanel flag set)
  for (const scheduleTimelineLayout of ['split', 'single'] as const) {
    assert.deepEqual(
      resolveRecordedCapsuleLayout({
        viewMode: 'week',
        quick: false,
        showPlan: true,
        showLogged: true,
        hasSidePanel: false,
        scheduleTimelineLayout,
      }),
      { split: true, useCapsule: true, capsuleFullWidth: false },
    );
  }

  // Week 'logged': full-width continuous capsule across the day column
  assert.deepEqual(
    resolveRecordedCapsuleLayout({
      viewMode: 'week',
      quick: false,
      showPlan: false,
      showLogged: true,
      hasSidePanel: false,
      scheduleTimelineLayout: 'split',
    }),
    { split: false, useCapsule: true, capsuleFullWidth: true },
  );

  // Day view respects split vs single setting
  assert.deepEqual(
    resolveRecordedCapsuleLayout({
      viewMode: 'day',
      quick: false,
      showPlan: true,
      showLogged: true,
      hasSidePanel: false,
      scheduleTimelineLayout: 'split',
    }),
    { split: true, useCapsule: true, capsuleFullWidth: false },
  );
  assert.deepEqual(
    resolveRecordedCapsuleLayout({
      viewMode: 'day',
      quick: false,
      showPlan: true,
      showLogged: true,
      hasSidePanel: false,
      scheduleTimelineLayout: 'single',
    }),
    { split: false, useCapsule: false, capsuleFullWidth: false },
  );

  // Quick and month views never show capsule
  assert.deepEqual(
    resolveRecordedCapsuleLayout({
      viewMode: 'month',
      quick: false,
      showPlan: true,
      showLogged: true,
      hasSidePanel: false,
      scheduleTimelineLayout: 'split',
    }),
    { split: false, useCapsule: false, capsuleFullWidth: false },
  );
  assert.deepEqual(
    resolveRecordedCapsuleLayout({
      viewMode: 'week',
      quick: true,
      showPlan: true,
      showLogged: true,
      hasSidePanel: false,
      scheduleTimelineLayout: 'split',
    }),
    { split: false, useCapsule: false, capsuleFullWidth: false },
  );
});
