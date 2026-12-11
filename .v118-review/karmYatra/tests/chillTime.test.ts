import assert from 'node:assert/strict';
import test from 'node:test';
import type { ActiveChill } from '../src/types/chill';
import type { ActiveFocusSession, FocusSession } from '../src/types/focus';
import { activeFocusIntervals } from '../src/utils/focusIntervals';
import { focusSecondsWithin, getReviewDayBounds } from '../src/utils/dayReviewSummary';
import { calendarFocusBlocks } from '../src/utils/calendarFocusBlocks';
import { chillAlertId, chillAlertTime, configureChillAlert, chillClockDisplay, formatBreakOvertime, formatChillOvertime, finishStoredChill, finishChillRecord, makeChillRecord, readActiveChill, readChillPreferences, totalChillSeconds } from '../src/utils/chillTime';

const minutes = (value: number) => value * 60_000;
const at = (hour: number, minute: number) => new Date(2026, 10, 12, hour, minute).getTime();
const start = at(14, 10);
const timer: ActiveChill = { id: 'rest', mode: 'countdown', startedAt: start, durationSeconds: 900, chime: true, notification: false, notes: 'Tea' };

test('a restored countdown continues past its original deadline and logs actual elapsed time', () => {
  const restored = readActiveChill(JSON.stringify(timer));
  assert.deepEqual(restored, timer);
  assert.equal(chillAlertTime(timer), start + minutes(15));
  const deadline = start + minutes(15);
  assert.equal(chillClockDisplay(timer, start + minutes(3)).text, '12:00');
  assert.deepEqual(chillClockDisplay(timer, deadline - 1), { label: 'Break time remaining', text: '00:01' });
  assert.deepEqual(chillClockDisplay(timer, deadline), { label: 'Break overtime', text: '15:00 + 00:00' });
  assert.equal(chillClockDisplay(timer, deadline + 999).text, '15:00 + 00:00');
  assert.equal(chillClockDisplay(timer, deadline + 1000).text, '15:00 + 00:01');
  assert.equal(chillClockDisplay(restored!, start + minutes(40)).text, '15:00 + 25:00');
  const record = finishChillRecord(timer, start + minutes(40));
  assert.equal(record?.endedAt, new Date(start + minutes(40)).toISOString());
  assert.equal(record?.durationSeconds, 2400);
  assert.equal(record?.notes, 'Tea');
  assert.equal(finishChillRecord(timer, start + minutes(2))?.durationSeconds, 120);
  assert.equal(finishChillRecord(timer, start + 100), null);
  assert.equal(readActiveChill(JSON.stringify({ ...timer, durationSeconds: -5 })), null);
});

test('a count-up reminder leaves elapsed time open and all alerts can be muted', () => {
  const countUp: ActiveChill = { ...timer, mode: 'count-up', reminderSeconds: 60 };
  assert.equal(chillAlertTime(countUp), start + minutes(1));
  assert.equal(chillClockDisplay(countUp, start + minutes(2)).text, '02:00');
  assert.equal(finishChillRecord(countUp, start + minutes(2))?.durationSeconds, 120);
  assert.equal(chillAlertTime({ ...countUp, chime: false }), null);
});

test('Schedule uses disjoint Focus intervals around Chill and keeps the original session ID', () => {
  const focus = {
    id: 'work', phase: 'focus', taskTitle: 'Physics', durationSeconds: 1800,
    startedAt: new Date(at(14, 0)).toISOString(), endedAt: new Date(at(14, 45)).toISOString(),
    activeIntervals: [{ start: at(14, 0), end: at(14, 10) }, { start: at(14, 25), end: at(14, 45) }],
  } as FocusSession;
  const chill = finishChillRecord(timer, start + minutes(15))!;
  const blocks = calendarFocusBlocks([focus], '2026-11-12', [chill]).sort((a, b) => a.start - b.start);
  assert.deepEqual(blocks.map(block => [block.kind, block.duration]), [['focus', 10], ['chill', 15], ['focus', 20]]);
  assert.equal(blocks[0].session?.id, blocks[2].session?.id);
  assert.equal(focusSecondsWithin(focus, at(14, 10), at(14, 25)), 0);
  assert.equal(focusSecondsWithin(focus, at(14, 0), at(14, 45)), 1800);
  assert.deepEqual(activeFocusIntervals({ activeIntervals: [focus.activeIntervals![0]], status: 'running', lastTickAt: at(14, 25) } as ActiveFocusSession, at(14, 45)), focus.activeIntervals);
});

test('Chill backfills split at midnight and study-day totals count overlapping imports once', () => {
  const night = makeChillRecord('backfill', at(23, 55), at(24, 10), 'untracked')!;
  const later = makeChillRecord('later', at(24, 5), at(24, 15), 'timer')!;
  assert.equal(calendarFocusBlocks([], '2026-11-12', [night])[0]?.duration, 5);
  assert.equal(calendarFocusBlocks([], '2026-11-13', [night])[0]?.duration, 10);
  assert.equal(totalChillSeconds([night, later], ...getReviewDayBounds('2026-11-12', 4)), 1200);
  assert.equal(totalChillSeconds([night, later], ...getReviewDayBounds('2026-11-13', 4)), 0);
});

test('a quick-start count-up can arm, replace and clear its reminder while running', () => {
  const running: ActiveChill = { id: 'quick', mode: 'count-up', startedAt: start, notes: 'Keep me', chime: false, notification: false };
  assert.equal(chillAlertId('user', running), null);
  const armed = configureChillAlert(running, { reminderSeconds: 60, chime: true, notification: false }, start + minutes(2));
  assert.equal(chillAlertTime(armed), start + minutes(3));
  assert.equal(armed.startedAt, start);
  assert.equal(armed.notes, 'Keep me');
  assert.equal(chillAlertId('user', readActiveChill(JSON.stringify(armed))), chillAlertId('user', armed));
  const rearmed = configureChillAlert(armed, { reminderSeconds: 60, chime: false, notification: true }, start + minutes(3));
  assert.equal(chillAlertTime(rearmed), start + minutes(4));
  assert.notEqual(chillAlertId('user', rearmed), chillAlertId('user', armed));
  const cleared = configureChillAlert(rearmed, { reminderSeconds: undefined, chime: true, notification: false }, start + minutes(3));
  assert.equal(chillAlertId('user', cleared), null);
});

test('editing countdown alert channels keeps the original deadline and delivery identity', () => {
  const changed = configureChillAlert(timer, { chime: false, notification: true }, start + minutes(2));
  assert.equal(chillAlertTime(changed), start + minutes(15));
  assert.equal(chillAlertId('user', changed), chillAlertId('user', timer));
  assert.equal(finishChillRecord(changed, start + minutes(30))?.durationSeconds, 1800);
  assert.equal(chillAlertId('user', configureChillAlert(changed, { chime: false, notification: false }, start)), null);
});


test('changing an alert channel preserves the active count-up deadline', () => {
  const countUp: ActiveChill = { ...timer, mode: 'count-up', reminderSeconds: 60, reminderAt: start + minutes(3) };
  const changed = configureChillAlert(countUp, { notification: true }, start + minutes(2));
  assert.equal(chillAlertTime(changed), start + minutes(3));
  assert.equal(chillAlertId('user', changed), chillAlertId('user', countUp));
});

test('saved Chill options restore mode, duration and alert choices, including an explicit off value', () => {
  const saved = { mode: 'countdown', durationSeconds: 300, chime: false, notification: true, reminderSeconds: 60 };
  assert.deepEqual(readChillPreferences(JSON.stringify(saved)), saved);
  assert.equal(readChillPreferences(JSON.stringify({ chime: false })).chime, false);
  assert.equal(readChillPreferences(null).durationSeconds, 600);
});


test('an unsuccessful end leaves the timer recoverable, and a repeated end logs once', () => {
  const active = new Map([['active', JSON.stringify(timer)]]);
  const storage = { getItem: (key: string) => active.get(key) ?? null, removeItem: (key: string) => { active.delete(key); } };
  const records: NonNullable<ReturnType<typeof finishChillRecord>>[] = [];
  const now = start + minutes(17);
  assert.throws(() => finishStoredChill(storage, 'active', now, () => { throw Error('Storage full'); }, timer.id));
  assert.equal(readActiveChill(storage.getItem('active'))?.id, timer.id);
  const save = (record: NonNullable<ReturnType<typeof finishChillRecord>>) => { records.push(record); };
  assert.equal(finishStoredChill(storage, 'active', now, save, 'different'), undefined);
  assert.equal(finishStoredChill(storage, 'active', now, save, timer.id)?.durationSeconds, 1020);
  assert.equal(finishStoredChill(storage, 'active', now + 1000, save, timer.id), undefined);
  assert.equal(records.length, 1);
  assert.equal(records[0].id, timer.id);
  assert.equal(storage.getItem('active'), null);
});

test('Schedule extends the active Break through overtime and retains its deadline marker', () => {
  const now = start + minutes(17);
  const block = calendarFocusBlocks([], '2026-11-12', [], timer, now)[0];
  assert.equal(block.to, now);
  assert.equal(block.duration, 17);
  assert.equal(block.deadline, 14 * 60 + 25);
});

 test('overtime readouts preserve the intended duration through hour boundaries', () => {
  assert.equal(formatBreakOvertime(300, 17), '05:00 + 00:17');
  assert.equal(formatBreakOvertime(3600, 3601), '1:00:00 + 1:00:01');
  assert.equal(formatChillOvertime(start + minutes(15), start + minutes(16), 900), '15:00 + 01:00');
  assert.equal(formatChillOvertime(start + minutes(15), start + minutes(16)), '+01:00');
});
