import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRecordedActivityCapsule, buildRecordedActivityCapsules } from '../src/utils/recordedActivityCapsule';
import type { RecordedCalendarBlock } from '../src/utils/calendarFocusBlocks';

const DATE_ID = '2026-11-20';

function makeBlock(
  id: string,
  kind: RecordedCalendarBlock['kind'],
  startHour: number,
  startMinute: number,
  durationMinutes: number,
  title = kind === 'focus' ? 'Deep Work' : 'Break',
): RecordedCalendarBlock {
  const from = new Date(2026, 10, 20, startHour, startMinute, 0, 0).getTime();
  const to = from + durationMinutes * 60_000;
  return {
    id,
    title,
    kind,
    from,
    to,
    start: startHour * 60 + startMinute,
    duration: durationMinutes,
  };
}

test('buildRecordedActivityCapsule returns null when there are no focus or break logs', () => {
  assert.equal(
    buildRecordedActivityCapsule({
      blocks: [makeBlock('gap1', 'break', 9, 0, 5, 'Session gap')],
      dateId: DATE_ID,
      isToday: true,
      now: new Date(2026, 10, 20, 12, 0, 0).getTime(),
    }),
    null,
  );
});

test('buildRecordedActivityCapsule partitions short 5-minute break, untracked gap, and focus flush end-to-end up to now on today', () => {
  const focus1 = makeBlock('focus:1', 'focus', 9, 0, 25, 'Write specs');
  const shortBreak = makeBlock('chill:1', 'chill', 9, 25, 5, 'Break');
  // 10-minute untracked gap from 09:30 to 09:40
  const focus2 = makeBlock('focus:2', 'focus', 9, 40, 25, 'Build UI');
  const now = new Date(2026, 10, 20, 10, 15, 0, 0).getTime(); // 10m trailing untracked

  const capsule = buildRecordedActivityCapsule({
    blocks: [focus1, shortBreak, focus2],
    dateId: DATE_ID,
    isToday: true,
    now,
  });

  assert.ok(capsule);
  assert.equal(capsule.from, focus1.from);
  assert.equal(capsule.to, now);
  assert.equal(capsule.bands.length, 5);
  assert.deepEqual(
    capsule.bands.map((b) => [b.kind, Math.round((b.to - b.from) / 60_000)]),
    [
      ['focus', 25],
      ['chill', 5],
      ['untracked', 10],
      ['focus', 25],
      ['untracked', 10],
    ],
  );
  // Every adjacent pair stays flush with exact continuity
  for (let i = 1; i < capsule.bands.length; i++) {
    assert.equal(capsule.bands[i].from, capsule.bands[i - 1].to);
  }
  const totalPct = capsule.bands.reduce((sum, b) => sum + b.heightPct, 0);
  assert.ok(Math.abs(totalPct - 100) < 1e-6);
});

test('buildRecordedActivityCapsule resolves overlaps into non-overlapping bands and caps past days at last log', () => {
  const chill = makeBlock('chill:overlap', 'chill', 14, 0, 15, 'Break');
  const focus = makeBlock('focus:overlap', 'focus', 14, 10, 20, 'Code');
  const laterNow = new Date(2026, 10, 20, 18, 0, 0, 0).getTime();

  const capsule = buildRecordedActivityCapsule({
    blocks: [chill, focus],
    dateId: DATE_ID,
    isToday: false,
    now: laterNow,
  });

  assert.ok(capsule);
  assert.equal(capsule.from, chill.from);
  assert.equal(capsule.to, focus.to);
  assert.deepEqual(
    capsule.bands.map((b) => [b.kind, Math.round((b.to - b.from) / 60_000)]),
    [
      ['chill', 10],
      ['focus', 20],
    ],
  );
});

test('buildRecordedActivityCapsules exposes full waking-hour untracked spans while isolating sleep-hour logs', () => {
  const wakeFrom = new Date(2026, 10, 20, 8, 0, 0, 0).getTime();
  const wakeTo = new Date(2026, 10, 20, 12, 0, 0, 0).getTime();
  const sleepFocus = makeBlock('focus:sleep', 'focus', 2, 0, 30, 'Late study');
  const daytimeFocus = makeBlock('focus:day', 'focus', 9, 0, 60, 'Deep work');

  const capsules = buildRecordedActivityCapsules({
    blocks: [sleepFocus, daytimeFocus],
    dateId: DATE_ID,
    isToday: false,
    now: wakeTo,
    wakeWindows: [{ from: wakeFrom, to: wakeTo }],
  });

  assert.equal(capsules.length, 2);
  // Sleep session capsule has only the manual session, not sleep-hour untracked gaps
  assert.deepEqual(capsules[0].bands.map((b) => b.kind), ['focus']);
  assert.equal(capsules[0].from, sleepFocus.from);
  assert.equal(capsules[0].to, sleepFocus.to);
  // Waking capsule covers 08:00 -> 12:00 with clickable untracked spans around the logged focus block
  assert.equal(capsules[1].from, wakeFrom);
  assert.equal(capsules[1].to, wakeTo);
  assert.deepEqual(
    capsules[1].bands.map((b) => [b.kind, Math.round((b.to - b.from) / 60_000)]),
    [
      ['untracked', 60],
      ['focus', 60],
      ['untracked', 120],
    ],
  );
});
