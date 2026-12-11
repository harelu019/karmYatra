import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarLaneMinimumWidth, layoutCalendarColumns } from '../src/utils/timelineLayout';
import { clockLabel, scheduleGestureSlot } from '../src/utils/schedulePlacement';
import { normalizeEventInput } from '../src/utils/goalCalendar';

const slot = { dateId: '2026-11-23', start: 600, end: 645 };

test('timeline movement keeps duration, honors the grab offset, and clamps at midnight', () => {
  assert.deepEqual(scheduleGestureSlot(slot, 'move', '2026-11-24', 712, 20),
    { dateId: '2026-11-24', start: 690, end: 735 });
  assert.deepEqual(scheduleGestureSlot(slot, 'move', slot.dateId, 1439),
    { ...slot, start: 1395, end: 1440 });
});

test('resize fixes the opposite edge and preserves a usable duration', () => {
  assert.deepEqual(scheduleGestureSlot(slot, 'start', '2026-11-24', 680), { ...slot, start: 640 });
  assert.deepEqual(scheduleGestureSlot(slot, 'end', '2026-11-24', 580), { ...slot, end: 605 });
  assert.deepEqual(scheduleGestureSlot(slot, 'end', slot.dateId, 1500), { ...slot, end: 1440 });
});

test('the Schedule and event editor agree on midnight as an end time', () => {
  const input = { title: 'Final block', dateId: slot.dateId, startTime: '23:45', endTime: clockLabel(1440) };
  assert.equal(normalizeEventInput(input).endTime, '24:00');
  assert.throws(() => normalizeEventInput({ ...input, startTime: '24:00' }));
  assert.throws(() => normalizeEventInput({ ...input, endTime: '24:01' }));
});

test('dense overlap tiles do not obscure each other and a separate interval reuses the width', () => {
  const blocks = layoutCalendarColumns([
    { key: 'long', item: 0, top: 0, height: 100 },
    { key: 'first short', item: 1, top: 10, height: 20 },
    { key: 'overlap', item: 2, top: 15, height: 5 },
    { key: 'later short', item: 3, top: 30, height: 20 },
    { key: 'separate', item: 4, top: 100, height: 20 },
  ]);
  for (const [i, a] of blocks.entries()) for (const b of blocks.slice(i + 1)) {
    if (a.top < b.top + b.height && b.top < a.top + a.height) {
      assert.ok(a.leftPct + a.widthPct <= b.leftPct + 1e-9 || b.leftPct + b.widthPct <= a.leftPct + 1e-9);
    }
  }
  assert.equal(blocks.find(block => block.key === 'separate')?.widthPct, 100);
});

test('crowded schedule lanes grow enough for every overlapping card to keep the 30-minute width', () => {
  const tiles = layoutCalendarColumns(Array.from({ length: 9 }, (_, item) => ({ key: String(item), item, top: 0, height: 30 })));
  for (const hourHeight of [48, 66]) {
    const minimum = hourHeight / 2;
    const laneWidth = calendarLaneMinimumWidth(tiles, minimum, 4);
    assert.equal(laneWidth, 9 * (minimum + 4));
    for (const tile of tiles) assert.ok(tile.widthPct / 100 * laneWidth - 4 >= minimum - 0.000001);
  }
});
