import test from 'node:test';
import assert from 'node:assert/strict';
import { activityDateId } from '../src/utils/activityDay';
import { collectHistoricalHabits, resolveHabitLibrary } from '../src/utils/habitLibrary';
import type { HabitDefinition } from '../src/types/habits';
const a: HabitDefinition = { id: 'before-change', name: 'Physics', type: 'checkmark' };
const b: HabitDefinition = { id: 'after-change', name: 'Maths', type: 'checkmark' };

test('changing the study-day end forwards and back never changes the saved habit library', () => {
  const now = new Date(2026, 10, 12, 1, 30);
  const oldDay = activityDateId(now, 4), newDay = activityDateId(now, 1);
  assert.notEqual(oldDay, newDay);
  const days = [{ date: oldDay, allDayHabits: [a] }, { date: newDay, allDayHabits: [b] }];
  const before = JSON.stringify(days);
  for (const boundary of [4, 1, 4, 1]) {
    const date = activityDateId(now, boundary);
    const current = days.find(day => day.date === date)!.allDayHabits;
    const library = resolveHabitLibrary(collectHistoricalHabits(days), current, {});
    assert.deepEqual(new Set(library.map(habit => habit.id)), new Set([a.id, b.id]));
  }
  assert.equal(JSON.stringify(days), before, 'no rewriting, merging, or moving day plans/history');
});

test('legacy habits are recovered from all-day and segment records without merging distinct same-name IDs', () => {
  const history = collectHistoricalHabits([
    { date: '2026-11-10', allDayHabits: [a, { ...a, id: 'second-physics' }] },
    { date: '2026-11-11', segments: [{ habits: [b, { ...a, name: 'Physics updated' }] }] },
    { allDayHabits: [null, 7, {}], segments: [null] },
  ]);
  assert.equal(history.length, 3);
  assert.equal(history.find(habit => habit.id === a.id)?.name, 'Physics updated');
});

test('explicit catalog archives and deletes override older daily copies', () => {
  const archived = { ...a, archivedAt: '2026-11-12T00:00:00Z' };
  const library = resolveHabitLibrary([a, b], [a], {
    [a.id]: archived, [b.id]: { ...b, deletedAt: '2026-11-12T00:00:00Z' },
  });
  assert.equal(library.length, 1);
  assert.equal(library[0].archivedAt, archived.archivedAt);
  assert.equal(library.filter(habit => !habit.archivedAt).length, 0);
  assert.equal(resolveHabitLibrary([archived], [], { [a.id]: { ...a, archivedAt: null } })[0].archivedAt, null);
});

test('the newest explicit definition wins without changing historical check-ins', () => {
  const records = collectHistoricalHabits([
    { date: '2026-11-12', allDayHabits: [{ ...a, name: 'New definition', updatedAt: '2026-11-12T00:00:00Z' }] },
    { date: '2026-11-13', allDayHabits: [{ ...a, name: 'Old definition', updatedAt: '2026-11-10T00:00:00Z' }] },
  ]);
  assert.equal(records[0].name, 'New definition');
  assert.equal(resolveHabitLibrary(records, [], { [a.id]: { ...a, name: 'Edited in Tracker' } })[0].name, 'Edited in Tracker');
});
