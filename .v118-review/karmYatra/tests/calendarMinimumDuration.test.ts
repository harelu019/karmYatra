import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarFocusBlocks } from '../src/utils/calendarFocusBlocks';
import { makeChillRecord } from '../src/utils/chillTime';
import type { FocusSession } from '../src/types/focus';

const start = new Date('2026-11-12T12:00:00').getTime();
const at = (seconds: number) => new Date(start + seconds * 1000).toISOString();
const focus = (id: string, offset: number, duration: number): FocusSession => ({
  schemaVersion: 1, id, uid: 'test', mode: 'flow', phase: 'focus',
  startedAt: at(offset), endedAt: at(offset + duration), durationSeconds: duration,
  targetDurationSeconds: 0, completed: false, createdAt: at(0), updatedAt: at(0), focusRunId: 'run',
});

test('calendar filters short focus, break records, live breaks and inferred gaps using the configured minimum', () => {
  const sessions = [focus('short', 0, 59), focus('first', 100, 60), focus('second', 190, 60)];
  const chill = makeChillRecord('short-break', start + 300000, start + 359000, 'timer')!;
  const active = { id: 'running', mode: 'count-up' as const, startedAt: start + 400000, notes: '', chime: false, notification: false };
  const blocks = calendarFocusBlocks(sessions, '2026-11-12', [chill], active, start + 459000, 60);
  assert.deepEqual(blocks.map(block => block.id), ['focus:first:0', 'focus:second:0']);
  const lowerMinimum = calendarFocusBlocks(sessions, '2026-11-12', [chill], active, start + 459000, 30);
  assert.ok(lowerMinimum.some(block => block.kind === 'break'));
  assert.ok(lowerMinimum.some(block => block.kind === 'chill'));
  assert.ok(lowerMinimum.some(block => block.kind === 'chill-running'));
  assert.ok(lowerMinimum.some(block => block.session?.id === 'short'));
});

test('calendar keeps qualifying records across midnight and short active intervals within a qualifying focus session', () => {
  const midnight = new Date('2026-11-13T00:00:00').getTime();
  const chill = makeChillRecord('night', midnight - 30000, midnight + 30000, 'untracked')!;
  assert.equal(calendarFocusBlocks([], '2026-11-12', [chill])[0]?.duration, 0.5);
  assert.equal(calendarFocusBlocks([], '2026-11-13', [chill])[0]?.duration, 0.5);
  const session = { ...focus('paused', 0, 60), activeIntervals: [{ start, end: start + 30000 }, { start: start + 90000, end: start + 120000 }] };
  assert.equal(calendarFocusBlocks([session], '2026-11-12').length, 2);
});

 test('hidden short breaks cannot reappear inside an inferred session gap', () => {
  const chill = makeChillRecord('short-gap-break', start + 120000, start + 150000, 'timer')!;
  const blocks = calendarFocusBlocks([focus('first', 0, 60), focus('second', 180, 60)], '2026-11-12', [chill]);
  assert.equal(blocks.some(block => block.kind === 'chill'), false);
  assert.deepEqual(blocks.filter(block => block.kind === 'break').map(block => [block.from, block.to]), [[start + 60000, start + 120000]]);
});
