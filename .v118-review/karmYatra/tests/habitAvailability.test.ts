import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DayReviewHabits } from '../src/components/day/DayReviewHabits';
import { buildDayReviewSummary } from '../src/utils/dayReviewSummary';
import { activityDateId } from '../src/utils/activityDay';
import { coerceHabitDefinition } from '../src/utils/habitNormalization';
import { collectHistoricalHabits, resolveHabitLibrary, resolveHabitsForDate, getHabitsScheduledForDate } from '../src/utils/habitLibrary';
import type { HabitDefinition, HabitHistory } from '../src/types/habits';

const daily: HabitDefinition = { id: 'daily', name: 'Read daily', type: 'checkmark', createdOnDate: '2026-11-10', schedule: { type: 'daily' } };
const today = '2026-11-14'; // Saturday
const ids = (habits: HabitDefinition[]) => habits.map(habit => habit.id);

test('recurring habits survive a fresh day with no document, without copying yesterday checks or plans', () => {
  const days = [{ date: '2026-11-10', allDayHabits: [daily] }];
  const history: HabitHistory = { daily: { '2026-11-10': { status: 'finished' } } };
  const original = JSON.stringify({ days, history });
  const library = resolveHabitLibrary(collectHistoricalHabits(days), [], {});
  for (const date of ['2026-11-11', today, '2026-12-01']) {
    const habits = resolveHabitsForDate(library, [], {}, history, date, today);
    assert.deepEqual(ids(habits), ['daily']);
    assert.equal(history.daily[date], undefined);
    const summary = buildDayReviewSummary({ dateId: date, dayBoundaryHour: 4, habits, history,
      sessions: [], tasks: [], priorities: [], rating: 4 });
    assert.equal(summary.habitsTotal, 1);
    assert.equal(summary.habitsCompleted, 0);
  }
  assert.equal(JSON.stringify({ days, history }), original);
});

test('closure cards and summaries use the same recurring availability and show loading/errors honestly', () => {
  const habits = resolveHabitsForDate([daily], [], {}, {}, today, today);
  const render = (loading = false, error: string | null = null) => renderToStaticMarkup(createElement(DayReviewHabits, {
    habits, history: {}, dateId: today, loading, error, onUpdate: async () => {}, onBusyChange: () => {},
  }));
  assert.match(render(), /Read daily/);
  assert.doesNotMatch(render(), /No habits scheduled/);
  assert.match(render(true), /Loading habits/);
  assert.doesNotMatch(render(true), /No habits scheduled/);
  assert.match(render(false, 'failed'), /Could not load habits/);
});

test('specific weekdays, weekly frequency, interval anchor, skip and rest days are respected', () => {
  const habits: HabitDefinition[] = [daily,
    { ...daily, id: 'weekday', schedule: { type: 'specific_days', daysOfWeek: [1, 3, 5] } },
    { ...daily, id: 'weekly', schedule: { type: 'weekly_frequency', targetCount: 3 } },
    { ...daily, id: 'interval', schedule: { type: 'interval', anchorDate: '2026-11-12', intervalPeriod: 2 } },
    { ...daily, id: 'future-anchor', schedule: { type: 'interval', anchorDate: '2026-11-16', intervalPeriod: 2 } },
    { ...daily, id: 'skip', allowSkipDays: true, skipDays: [6] },
    { ...daily, id: 'rest', restDays: [today] },
  ];
  assert.deepEqual(ids(getHabitsScheduledForDate(habits, {}, today)), ['daily', 'weekly', 'interval']);
  assert.deepEqual(ids(getHabitsScheduledForDate([habits[3]], {}, '2026-11-15')), []);
  assert.equal(getHabitsScheduledForDate(habits, {}, 'bad-date').length, 0);
});

test('archive/delete tombstones hide future recurrence while keeping historical saved check-ins', () => {
  const archived = { ...daily, archivedAt: '2026-11-13T01:00:00Z', archivedOnDate: '2026-11-12' };
  const deleted = { ...daily, id: 'deleted', deletedAt: '2026-11-13T01:00:00Z', deletedOnDate: '2026-11-12' };
  const definitions = { daily: archived, deleted };
  const history: HabitHistory = { daily: { '2026-11-12': { status: 'finished' } }, deleted: { '2026-11-12': { status: 'skipped' } } };
  const before = JSON.stringify({ definitions, history });
  const library = resolveHabitLibrary([daily], [], definitions);
  assert.deepEqual(ids(resolveHabitsForDate(library, [], definitions, history, '2026-11-11', today)), ['daily', 'deleted']);
  assert.deepEqual(ids(resolveHabitsForDate(library, [], definitions, history, '2026-11-12', today)), ['daily', 'deleted']);
  assert.deepEqual(ids(resolveHabitsForDate(library, [daily, { ...daily, id: 'deleted' }], definitions, history, '2026-11-13', today)), []);
  assert.deepEqual(ids(resolveHabitsForDate(library, [], definitions, history, today, today)), []);
  assert.equal(JSON.stringify({ definitions, history }), before);
});

test('changing day boundaries changes only the selected date, preserving lifecycle dates and checks', () => {
  const now = new Date(2026, 10, 14, 1, 30);
  const startDate = activityDateId(now, 4);
  const habit = { ...daily, createdOnDate: startDate, createdAt: now.toISOString() };
  const history: HabitHistory = { daily: { [startDate]: { status: 'finished' } } };
  const before = JSON.stringify({ habit, history });
  for (const boundary of [4, 1, 4]) {
    const date = activityDateId(now, boundary);
    assert.deepEqual(ids(resolveHabitsForDate([habit], [], {}, history, date, date)), ['daily']);
  }
  assert.equal(getHabitsScheduledForDate([habit], {}, '2026-11-12').length, 0);
  assert.equal(JSON.stringify({ habit, history }), before);
});

test('creating under boundary 1 then moving today backward to boundary 4 keeps active habits visible', () => {
  const now = new Date(2026, 10, 14, 1, 30);
  const createdDay = activityDateId(now, 1);
  const earlierToday = activityDateId(now, 4);
  const habit = { ...daily, createdOnDate: createdDay, createdAt: now.toISOString() };
  const history: HabitHistory = { daily: { [createdDay]: { status: 'finished' } } };
  const before = JSON.stringify({ habit, history });
  assert.equal(createdDay, '2026-11-14');
  assert.equal(earlierToday, '2026-11-13');
  const habits = resolveHabitsForDate([habit], [], {}, history, earlierToday, earlierToday);
  assert.deepEqual(ids(habits), ['daily']);
  const html = renderToStaticMarkup(createElement(DayReviewHabits, {
    habits, history, dateId: earlierToday, todayId: earlierToday, loading: false, error: null,
    onUpdate: async () => {}, onBusyChange: () => {},
  }));
  assert.match(html, /Read daily/);
  assert.doesNotMatch(html, /No habits scheduled/);
  const summary = buildDayReviewSummary({ dateId: earlierToday, todayId: earlierToday, dayBoundaryHour: 4,
    habits, history, sessions: [], tasks: [], priorities: [], rating: 4 });
  assert.equal(summary.habitsTotal, 1);
  assert.equal(summary.habitsCompleted, 0, 'the later date completion stays on its saved date');
  assert.equal(resolveHabitsForDate([habit], [], {}, history, earlierToday, createdDay).length, 0,
    'historical reviews retain the original lifecycle dates');
  assert.equal(JSON.stringify({ habit, history }), before);
});

test('moving today backward preserves archived check-ins in history and excludes them from closure totals', () => {
  const movedToday = '2026-11-13';
  const archived = { ...daily, archivedAt: '2026-11-14T01:30:00Z', archivedOnDate: today };
  const deleted = { ...daily, id: 'deleted', deletedAt: '2026-11-14T01:30:00Z', deletedOnDate: today };
  const definitions = { daily: archived, deleted };
  const library = resolveHabitLibrary([daily], [], definitions);
  assert.deepEqual(resolveHabitsForDate(library, [daily], definitions, {}, movedToday, movedToday), []);
  assert.deepEqual(ids(resolveHabitsForDate(library, [daily], definitions, {}, movedToday, today)), ['daily', 'deleted']);
  const history: HabitHistory = { daily: { [movedToday]: { status: 'finished' } }, deleted: { [movedToday]: { status: 'skipped' } } };
  const habits = resolveHabitsForDate(library, [daily], definitions, history, movedToday, movedToday);
  assert.deepEqual(ids(habits), ['daily', 'deleted']);
  const summary = buildDayReviewSummary({ dateId: movedToday, todayId: movedToday, dayBoundaryHour: 4,
    habits, history, sessions: [], tasks: [], priorities: [], rating: 4 });
  assert.equal(summary.habitsTotal, 1);
  assert.equal(summary.habitsCompleted, 0);
});

test('Day Closure excludes archived habits with saved check-ins across backdated, current, and future reviews', () => {
  const archived = { ...daily, id: 'archived', name: 'Archived habit', archivedAt: '2026-11-14T12:00:00Z' };
  const dates = ['2026-11-13', today, '2026-11-15'];
  const history: HabitHistory = { archived: Object.fromEntries(dates.map(date => [date, { status: 'finished' }])) };
  const saved = JSON.stringify(history);

  for (const dateId of dates) {
    const habits = resolveHabitsForDate([daily, archived], [], {}, history, dateId, today);
    assert.deepEqual(ids(habits), ['daily', 'archived']);
    const html = renderToStaticMarkup(createElement(DayReviewHabits, {
      habits, history, dateId, todayId: today, loading: false, error: null,
      onUpdate: async () => {}, onBusyChange: () => {},
    }));
    assert.match(html, /Read daily/);
    assert.doesNotMatch(html, /Archived habit/);
    const summary = buildDayReviewSummary({ dateId, todayId: today, dayBoundaryHour: 4,
      habits, history, sessions: [], tasks: [], priorities: [], rating: 4 });
    assert.equal(summary.habitsTotal, 1);
    assert.equal(summary.habitsCompleted, 0);
  }
  assert.equal(JSON.stringify(history), saved);
});

test('legacy first placement dates survive explicit definitions and historical targets stay intact', () => {
  const legacy = { ...daily, createdOnDate: undefined, createdAt: '2026-11-11T01:00:00Z', type: 'numerical' as const, targetAtLeast: 10 };
  const history = collectHistoricalHabits([{ date: '2026-11-10', allDayHabits: [legacy] }]);
  const definitions = { daily: { ...legacy, targetAtLeast: 20 } };
  const library = resolveHabitLibrary(history, [legacy], definitions);
  assert.equal(library[0].createdOnDate, '2026-11-10');
  assert.equal(resolveHabitsForDate(library, [legacy], definitions, {}, '2026-11-10', today)[0].targetAtLeast, 10);
  assert.equal(resolveHabitsForDate(library, [legacy], definitions, {}, today, today)[0].targetAtLeast, 20);
  assert.equal(resolveHabitsForDate(library, [], definitions, {}, '2026-11-09', today).length, 0);
});

test('normalization retains activity-day lifecycle and rest-day metadata', () => {
  const habit = { ...daily, archivedAt: '2026-11-13T00:00:00Z', archivedOnDate: '2026-11-12', restDays: [today] };
  const normalized = coerceHabitDefinition(habit)!;
  assert.equal(normalized.createdOnDate, habit.createdOnDate);
  assert.equal(normalized.archivedOnDate, habit.archivedOnDate);
  assert.deepEqual(normalized.restDays, habit.restDays);
});
