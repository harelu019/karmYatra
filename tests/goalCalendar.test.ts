import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertTodayRitual, countdownLabel, deadlineDistance, getGoalCalendarSelection, goalDeadlineId, hasGoalCalendarCross, hasPendingGoalCalendarCross, monthOffset, moveMonth, normalizeEventInput, normalizeGoalCalendarFields, primaryGoalCalendarGoal } from '../src/utils/goalCalendar';
import type { Goal } from '../src/types/goals';
import type { PendingDayClosure } from '../src/lib/dayClosureIntent';

const goal = (changes: Partial<Goal> = {}): Goal => ({ id: 'goal', userId: 'owner', title: 'A meaningful outcome', horizon: 'ultimate', term: 'long', type: 'committed', status: 'active', health: 'on-track', order: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01', ...changes });

test('saved reviews only receive a cross when the user explicitly chose the ritual', () => {
  const closureRitual = { kind: 'kaalchakra' as const, acknowledgedAt: '2026-11-04T20:00:00Z' };
  assert.equal(hasGoalCalendarCross(undefined), false);
  assert.equal(hasGoalCalendarCross({ status: 'closed' }), false);
  assert.equal(hasGoalCalendarCross({ status: 'closed', closureRitual: null }), false);
  assert.equal(hasGoalCalendarCross({ status: 'closed', closureRitual }), true);
  assert.equal(hasGoalCalendarCross({ status: 'open', closureRitual }), false);
});

test('queued reviews without a chosen ritual never draw a pending cross', () => {
  const review: PendingDayClosure = { version: 1, id: 'review', uid: 'owner', dateId: '2026-11-04', createdAt: '2026-11-04T20:00:00Z', state: 'pending', writes: [
    { collection: 'dayRecords', id: '2026-11-04', before: null, patch: { status: 'closed' } },
  ] };
  assert.equal(hasPendingGoalCalendarCross(undefined), false);
  assert.equal(hasPendingGoalCalendarCross(review), false);
  review.writes[0].patch.closureRitual = { kind: 'kaalchakra', acknowledgedAt: review.createdAt };
  assert.equal(hasPendingGoalCalendarCross(review), true);
  review.state = 'failed';
  assert.equal(hasPendingGoalCalendarCross(review), true);
  review.writes[0].patch.closureRitual = null;
  assert.equal(hasPendingGoalCalendarCross(review), false);
});

test('countdowns use calendar months, including leap days and clamped month ends', () => {
  assert.deepEqual(deadlineDistance('2028-02-29', '2028-01-31'), { dateId: '2028-02-29', days: 29, months: 1, remainder: 0 });
  assert.deepEqual(deadlineDistance('2028-03-02', '2028-02-28'), { dateId: '2028-03-02', days: 3, months: 0, remainder: 3 });
  assert.equal(countdownLabel(goal({ deadline: '2026-11-03' }), '2026-11-03'), 'Due today');
  assert.equal(countdownLabel(goal({ deadline: '2026-11-01' }), '2026-11-03'), '2 days overdue');
  assert.equal(countdownLabel(goal({ status: 'completed', deadline: '2026-11-01' }), '2026-11-03'), 'Completed');
  assert.equal(goalDeadlineId('2026-02-30'), null);
});
test('only the actual current local date accepts a new ritual', () => {
  const now = new Date(2026, 10, 3, 23, 59);
  assert.doesNotThrow(() => assertTodayRitual('2026-11-03', now));
  assert.throws(() => assertTodayRitual('2026-11-02', now));
  assert.throws(() => assertTodayRitual('2026-11-04', now));
  assert.throws(() => assertTodayRitual('2026-11-03', new Date(2026, 10, 4, 0, 0)));
});
test('main countdown prefers an explicit active pin and falls back to the next deadline', () => {
  const past = goal({ id: 'past', deadline: '2026-01-01' });
  const next = goal({ id: 'next', deadline: '2026-12-01' });
  const pinned = goal({ id: 'pin', deadline: '2028-01-01', goalCalendarPinnedAt: '2026-11-03T12:00:00Z' });
  assert.equal(primaryGoalCalendarGoal([past, next], '2026-11-03')?.id, 'next');
  assert.equal(primaryGoalCalendarGoal([past, next, pinned], '2026-11-03')?.id, 'pin');
  assert.equal(primaryGoalCalendarGoal([next, { ...pinned, status: 'completed' }], '2026-11-03')?.id, 'next');
});

test('Day Closure falls back to the available goal calendar when an archived link is selected', () => {
  const archived = goal({ id: 'archive', status: 'archived', showInGoalCalendar: true });
  const legacy = goal({ id: 'legacy', archivedAt: '2026-11-01', showInGoalCalendar: true,
    deadline: '2026-12-01', goalCalendarPinnedAt: '2026-10-01' });
  const overdue = goal({ id: 'overdue', deadline: '2026-11-01', showInGoalCalendar: true });
  const goals = [archived, legacy, overdue];
  assert.equal(getGoalCalendarSelection(goals, 'archive', '2026-11-03').primary, archived);
  for (const id of ['archive', 'legacy']) {
    const review = getGoalCalendarSelection(goals, id, '2026-11-03', { excludeArchived: true });
    assert.equal(review.selectedId, 'all');
    assert.deepEqual(review.goals, [overdue]);
    assert.deepEqual(review.linkedGoals, [overdue]);
    assert.deepEqual(review.selectedGoals, [overdue]);
    assert.equal(review.primary, overdue);
  }
});
test('legacy goal calendar metadata normalizes into the new model without overriding explicit new values', () => {
  assert.deepEqual(normalizeGoalCalendarFields({
    showInKaalchakra: true,
    kaalchakraPinnedAt: '2026-11-03T12:00:00Z',
  }), {
    showInGoalCalendar: true,
    goalCalendarPinnedAt: '2026-11-03T12:00:00Z',
  });
  assert.deepEqual(normalizeGoalCalendarFields({
    showInGoalCalendar: false,
    showInKaalchakra: true,
    goalCalendarPinnedAt: '2026-11-03T13:00:00Z',
    kaalchakraPinnedAt: '2026-11-03T12:00:00Z',
  }), {
    showInGoalCalendar: false,
    goalCalendarPinnedAt: '2026-11-03T13:00:00Z',
  });
});
test('distant month navigation crosses year boundaries without fixed day estimates', () => {
  assert.equal(moveMonth('2026-12-01', 1), '2027-01-01');
  assert.equal(monthOffset('2026-11-01', '2036-11-01'), 120);
  assert.equal(moveMonth('2026-11-01', 120), '2036-11-01');
});
test('event input validates dates and times, supports all-day events, and retains source metadata', () => {
  const input = { title: '  A milestone  ', dateId: '2026-11-03', startTime: '09:00', endTime: '09:30', source: 'ics' as const, sourceEventUid: 'original', goalIds: ['a', 'a', 'b'] };
  const value = normalizeEventInput(input);
  assert.equal(value.title, 'A milestone');
  assert.deepEqual(value.goalIds, ['a', 'b']);
  assert.equal(value.sourceEventUid, 'original');
  assert.equal(value.source, 'ics');
  assert.throws(() => normalizeEventInput({ ...input, endTime: '08:00' }));
  assert.throws(() => normalizeEventInput({ ...input, dateId: '2026-02-30' }));
  assert.equal(normalizeEventInput({ ...input, isAllDay: true, endTime: '08:00' }).endTime, '23:59');
});
