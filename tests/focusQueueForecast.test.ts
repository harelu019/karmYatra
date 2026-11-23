import assert from 'node:assert/strict';
import test from 'node:test';
import type { ActiveFocusSession } from '../src/types/focus';
import type { SegmentTask } from '../src/types/tasks';
import { forecastFocusQueue } from '../src/utils/focusQueueForecast';
import { rolloverFocusQueueProgress } from '../src/utils/taskFocusProgress';
import { layoutOverlappingCalendar } from '../src/utils/timelineLayout';

const settings = {
  pomodoroFocusDuration: 25, pomodoroShortBreakDuration: 5, pomodoroLongBreakDuration: 15,
  pomodoroRoundsBeforeLongBreak: 4, ultradianFocusDuration: 90, ultradianBreakDuration: 20,
};
const queue = [{ taskId: 'a', taskTitle: 'Old title' }, { taskId: 'b', taskTitle: 'Other work' }];
const session = {
  sessionId: 'session', mode: 'pomodoro', phase: 'focus', status: 'paused', round: 1,
  focusQueue: queue, taskId: 'a', targetDurationSeconds: 1500, elapsedSeconds: 0, lastTickAt: 0,
} as ActiveFocusSession;
const task = (id: string, overrides: Partial<SegmentTask> = {}) => ({
  id, title: id === 'a' ? 'Physics' : 'Chemistry', status: 'pending', estimatedMinutes: id === 'a' ? 70 : undefined, ...overrides,
}) as SegmentTask;
const tiles = (input: Partial<ActiveFocusSession>, findTask = task, now = 0, end = 180 * 60000) =>
  forecastFocusQueue({ ...session, ...input }, settings, findTask, now, end)
    .map(({ from, to, kind, title }) => [from / 60000, to / 60000, kind, title]);

test('Pomodoro work spans intervals and takes the long break at the configured round', () => {
  assert.deepEqual(tiles({ round: 4 }), [
    [0, 25, 'focus', 'Physics'], [25, 40, 'break', 'Long break'],
    [40, 65, 'focus', 'Physics'], [65, 70, 'break', 'Short break'],
    [70, 90, 'focus', 'Physics'], [90, 95, 'focus', 'Chemistry'],
    [95, 100, 'break', 'Short break'], [100, 120, 'focus', 'Chemistry'],
  ]);
});

test('Flow stays continuous, and an early completion pulls the next task forward', () => {
  assert.deepEqual(tiles({ mode: 'flow', elapsedSeconds: 600 }, id => task(id, id === 'a' ? { status: 'finished' } : {})),
    [[0, 25, 'focus', 'Chemistry']]);
});

test('the remaining recovery time and cycle overrides survive while forecast tiles clip at midnight', () => {
  assert.deepEqual(tiles({
    mode: 'ultradian', phase: 'recovery', breakDurationOverrideSeconds: 600, focusDurationOverrideSeconds: 2100,
    targetDurationSeconds: 600, status: 'running', lastTickAt: 0,
  }, task, 4 * 60000, 60 * 60000), [
    [4, 10, 'break', 'Recovery break'], [10, 45, 'focus', 'Physics'],
    [45, 55, 'break', 'Recovery break'], [55, 60, 'focus', 'Physics'],
  ]);
});

test('a short collision slides right and leaves the larger card mostly full width', () => {
  const placed = layoutOverlappingCalendar([
    { item: 'block', key: 'block', top: 0, height: 180 },
    { item: 'event', key: 'event', top: 175, height: 25 },
    { item: 'later', key: 'later', top: 200, height: 60 },
  ]);
  const byKey = new Map(placed.map(tile => [tile.key, tile]));
  const block = byKey.get('block')!;
  const event = byKey.get('event')!;
  assert.equal(block.leftPct, 0);
  assert.ok(block.widthPct > event.leftPct);
  assert.ok(block.widthPct >= 70);
  assert.equal(event.leftPct + event.widthPct, 100);
  assert.equal(byKey.get('later')?.widthPct, 100);
});

test('ending early carries work into a new technique without carrying the old round or counting a gap as focus', () => {
  const ended = { ...session, elapsedSeconds: 20 * 60, round: 4, taskRunTotals: { a: 5 * 60, removed: 60 }, queuePriorTaskSeconds: { a: 5 * 60 } };
  const queuePriorTaskSeconds = rolloverFocusQueueProgress(ended, queue, 20 * 60);
  assert.deepEqual(queuePriorTaskSeconds, { a: 30 * 60 });
  const prepared = { ...session, mode: 'flow' as const, round: 1, targetDurationSeconds: 0, queuePriorTaskSeconds };
  const now = 60 * 60000;
  for (const delay of [0, 15 * 60000]) {
    const forecast = forecastFocusQueue(prepared, settings, task, now, now + 180 * 60000, now + delay);
    assert.deepEqual(forecast.map(tile => [tile.kind, tile.title, (tile.to - tile.from) / 60000]), [
      ['focus', 'Physics', 40], ['focus', 'Chemistry', 25],
    ]);
    assert.equal(forecast[0].from, now + delay);
  }
  const nextTechnique = { ...prepared, mode: 'ultradian' as const, targetDurationSeconds: 35 * 60,
    focusDurationOverrideSeconds: 35 * 60, breakDurationOverrideSeconds: 10 * 60 };
  assert.deepEqual(forecastFocusQueue(nextTechnique, settings, id => task(id, id === 'b' ? { estimatedMinutes: 30 } : {}), now, now + 180 * 60000)
    .map(tile => [tile.title, (tile.to - tile.from) / 60000]), [
      ['Physics', 35], ['Recovery break', 10], ['Physics', 5], ['Chemistry', 30],
    ]);
});
