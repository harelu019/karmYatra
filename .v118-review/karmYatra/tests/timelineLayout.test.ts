import assert from 'node:assert/strict';
import { layoutOverlappingCalendar, layoutTimeline } from '../src/utils/timelineLayout';
import { segmentTimelineBounds } from '../src/utils/dailyBlockTime';
import type { TimeSegment } from '../src/types/habits';

const interval = (key: string, top: number, height: number) => ({ key, item: key, top, height });

// Earlier tile stays wide (leftPct = 0, widthPct = 100); later overlapping tile cascades right and renders on top.
const pair = layoutTimeline([interval('early-short', 10, 15), interval('late-long', 20, 160)]);
assert.deepEqual(
  pair.map(({ key, layer, leftPct, widthPct, zIndex }) => [key, layer, leftPct, widthPct, zIndex]),
  [
    ['early-short', 0, 0, 100, 0],
    ['late-long', 1, 12, 88, 1],
  ],
);

// Same-start ties place the taller tile first underneath, shorter tile shifted right on top.
const sameStart = layoutTimeline([interval('short', 0, 25), interval('tall', 0, 90)]);
assert.deepEqual(
  sameStart.map(({ key, layer, zIndex }) => [key, layer, zIndex]),
  [
    ['tall', 0, 0],
    ['short', 1, 1],
  ],
);

// A short inner overlap frees layer 1 for later non-overlapping inner tiles over the same base.
const nested = layoutTimeline([
  interval('base', 0, 180),
  interval('inner-1', 20, 30),
  interval('inner-2', 80, 30),
]);
assert.deepEqual(
  nested.map(({ key, layer, leftPct, widthPct }) => [key, layer, leftPct, widthPct]),
  [
    ['base', 0, 0, 100],
    ['inner-1', 1, 12, 88],
    ['inner-2', 1, 12, 88],
  ],
);

// Floating-point boundary values within 0.01px do not trigger false overlaps between back-to-back tiles.
const backToBack = layoutTimeline([
  interval('first', (18 * 60 + 10) / 60 * 92, (10 / 60) * 92),
  interval('second', (18 * 60 + 20) / 60 * 92, (164 / 60) * 92),
]);
assert.deepEqual(backToBack.map((p) => [p.layer, p.leftPct, p.widthPct]), [
  [0, 0, 100],
  [0, 0, 100],
]);

// A short event's rendered height, not just its duration, determines collisions.
assert.deepEqual(layoutTimeline([interval('a', 0, 25), interval('b', 20, 25)]).map((p) => p.layer), [0, 1]);
assert.deepEqual(layoutTimeline([interval('b', 0, 25), interval('a', 0, 25)]).map((p) => p.key), ['a', 'b']);
assert.deepEqual(layoutTimeline([]), []);

// Long staircase chains reset cleanly without shrinking later tiles to tiny slivers.
const staircase = layoutTimeline(
  Array.from({ length: 7 }, (_, i) => interval(`s${i}`, i * 15, 30)),
);
assert.ok(staircase.every((p) => p.widthPct >= 40));
for (let i = 1; i < staircase.length; i++) {
  assert.ok(staircase[i].zIndex > staircase[i - 1].zIndex);
}

// A segment occupies the same layered collision group as a task and a recorded session.
const segment = { startTime: '09:00', endTime: '10:00' } as TimeSegment;
const bounds = segmentTimelineBounds(segment, 60);
const mixed = layoutTimeline([
  { key: 'segment', item: 'segment', ...bounds },
  interval('task', 9 * 60, 60),
  interval('recorded', 9 * 60 + 15, 30),
]);
assert.deepEqual(mixed.map((p) => p.layer), [0, 1, 2]);
assert.ok(mixed[2].leftPct > mixed[1].leftPct && mixed[1].leftPct > mixed[0].leftPct);
assert.ok(mixed[2].zIndex > mixed[1].zIndex && mixed[1].zIndex > mixed[0].zIndex);

const midnight = segmentTimelineBounds({ startTime: '23:59', endTime: '00:30', endsNextDay: true } as TimeSegment, 60);
assert.ok(midnight.top + midnight.height <= 24 * 60);


// A task starting before a daily block does not take the block's lane.
const anchored = layoutOverlappingCalendar([
  interval('early-task', 10, 35), interval('block', 20, 100),
  interval('later-task', 45, 45), interval('later-overlap', 60, 20),
  interval('after-block', 120, 20),
], item => item.key === 'block');
const byKey = new Map(anchored.map(tile => [tile.key, tile]));
assert.equal(byKey.get('block')?.layer, 0);
assert.equal(byKey.get('early-task')?.layer, 1);
assert.equal(byKey.get('later-task')?.layer, 1);
assert.equal(byKey.get('later-overlap')?.layer, 2);
assert.equal(byKey.get('after-block')?.leftPct, 0);
assert.equal(byKey.get('early-task')?.top, 10);
assert.ok(byKey.get('block')!.widthPct > byKey.get('early-task')!.leftPct);
