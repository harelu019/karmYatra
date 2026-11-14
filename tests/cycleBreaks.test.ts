import assert from 'node:assert/strict';
import test from 'node:test';
import type { ActiveFocusSession } from '../src/types/focus';
import { createPreparedFocusSession } from '../src/utils/activeFocusSession';
import { cycleBreakRecords, isCurrentCycleBreak, leavesCycleBreak, mergeBreakSessions } from '../src/utils/cycleBreaks';
import { makeChillRecord, totalChillSeconds } from '../src/utils/chillTime';
import { calendarFocusBlocks } from '../src/utils/calendarFocusBlocks';

const start = new Date(2026, 10, 12, 14, 0).getTime();
const seconds = (value: number) => start + value * 1000;
const timer: ActiveFocusSession = {
  ...createPreparedFocusSession({ now: start, sessionId: 'run', durationSeconds: 300, subject: '', attributedDayId: '2026-11-12', deviceId: 'here', deviceLabel: '' }),
  phase: 'shortBreak', status: 'running', activeIntervals: [],
};

test('cycle breaks, explicit breaks and live checkpoints count together once', () => {
  const checkpoint = cycleBreakRecords(timer, seconds(30));
  const manual = makeChillRecord('manual', seconds(300), seconds(360), 'timer')!;
  const merged = mergeBreakSessions([...checkpoint, manual], timer, seconds(90));
  assert.equal(merged.length, 2);
  assert.equal(totalChillSeconds(merged, start, seconds(600)), 150);
  assert.equal(merged.find(record => record.id === checkpoint[0].id)?.durationSeconds, 90);
  assert.equal(isCurrentCycleBreak(checkpoint[0], timer), true);
  assert.equal(isCurrentCycleBreak(manual, timer), false);
  assert.equal(isCurrentCycleBreak(checkpoint[0], { ...timer, phase: 'focus' }), false);
  const blocks = calendarFocusBlocks([], '2026-11-12', merged);
  assert.equal(blocks.reduce((sum, block) => sum + block.duration * 60, 0), 150);
});

test('a paused cycle break records no paused time and resumes with stable history IDs', () => {
  const paused: ActiveFocusSession = { ...timer, status: 'paused', lastTickAt: seconds(60), elapsedSeconds: 60, activeIntervals: [{ start, end: seconds(60) }] };
  assert.equal(totalChillSeconds(cycleBreakRecords(paused, seconds(600)), start, seconds(900)), 60);
  const resumed: ActiveFocusSession = { ...paused, status: 'running', lastTickAt: seconds(180) };
  const saved = cycleBreakRecords(timer, seconds(60));
  const records = mergeBreakSessions(saved, resumed, seconds(240));
  assert.deepEqual(records.map(record => record.durationSeconds), [60, 60]);
  assert.equal(totalChillSeconds(records, start, seconds(900)), 120);
  assert.equal(records.find(record => record.id === saved[0].id)?.durationSeconds, 60);
  assert.equal(records.some(record => Date.parse(record.startedAt) === seconds(60)), false);
});

test('background reconciliation caps cycle breaks at their active duration target', () => {
  const resumed: ActiveFocusSession = { ...timer, elapsedSeconds: 120, lastTickAt: seconds(900), activeIntervals: [{ start, end: seconds(120) }] };
  const records = cycleBreakRecords(resumed, seconds(2000));
  assert.equal(totalChillSeconds(records, start, seconds(3000)), 300);
  assert.equal(records.at(-1)?.endedAt, new Date(seconds(1080)).toISOString());
  assert.deepEqual(cycleBreakRecords({ ...timer, phase: 'focus' }, seconds(2000)), []);
  assert.deepEqual(cycleBreakRecords(timer, NaN), []);
});

test('older paused break clocks remain recoverable without counting their entire wall time', () => {
  const legacy: ActiveFocusSession = { ...timer, status: 'paused', elapsedSeconds: 45, lastTickAt: seconds(600), activeIntervals: undefined };
  const records = cycleBreakRecords(legacy, seconds(1000));
  assert.equal(records[0].startedAt, new Date(seconds(555)).toISOString());
  assert.equal(records[0].durationSeconds, 45);
});

test('pause, end, skip and restart checkpoint breaks but metadata edits and resume do not', () => {
  assert.equal(leavesCycleBreak(timer, null), true);
  assert.equal(leavesCycleBreak(timer, { ...timer, phase: 'focus' }), true);
  assert.equal(leavesCycleBreak(timer, { ...timer, status: 'paused' }), true);
  assert.equal(leavesCycleBreak(timer, { ...timer, phaseStartedAt: seconds(10) }), true);
  assert.equal(leavesCycleBreak(timer, { ...timer, notes: 'note' }), false);
  assert.equal(leavesCycleBreak({ ...timer, status: 'paused' }, timer), false);
  assert.equal(leavesCycleBreak({ ...timer, phase: 'focus' }, timer), false);
});

test('calendar separates recorded breaks from untracked gaps between focus blocks', () => {
  const focus = (id: string, from: number, to: number) => ({
    schemaVersion: 1 as const, id, uid: 'user', mode: 'pomodoro' as const, phase: 'focus' as const,
    focusRunId: 'run', startedAt: new Date(seconds(from)).toISOString(), endedAt: new Date(seconds(to)).toISOString(),
    activeIntervals: [{ start: seconds(from), end: seconds(to) }], durationSeconds: to - from,
    targetDurationSeconds: to - from, completed: true, createdAt: '', updatedAt: '',
  });
  const rest = makeChillRecord('cycle_break_run_phase_start', seconds(60), seconds(120), 'timer')!;
  const blocks = calendarFocusBlocks([focus('first', 0, 60), focus('second', 300, 360)], '2026-11-12', [rest]);
  assert.equal(blocks.find(block => block.chill)?.title, 'Break');
  const gap = blocks.find(block => block.kind === 'break');
  assert.equal(gap?.title, 'Session gap');
  assert.equal(gap?.duration, 3);
  assert.equal(totalChillSeconds([rest], start, seconds(600)), 60);
});
