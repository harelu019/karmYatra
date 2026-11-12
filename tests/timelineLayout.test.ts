import assert from 'node:assert/strict';
import { layoutTimeline } from '../src/utils/timelineLayout';
import { segmentTimelineBounds } from '../src/components/schedule/ScheduleSegmentCard';
import type { TimeSegment } from '../src/types/habits';

const interval = (key: string, top: number, height: number) => ({ key, item: key, top, height });
const placements = layoutTimeline([
  interval('later', 80, 20), interval('short', 20, 20), interval('long', 0, 100),
  interval('same-start', 20, 30), interval('separate', 100, 20),
]);
assert.deepEqual(placements.map(({ key, column, columns }) => [key, column, columns]), [
  ['long', 0, 3], ['same-start', 1, 3], ['short', 2, 3], ['later', 1, 3], ['separate', 0, 1],
]);
// A short event's rendered height, not just its duration, determines collisions.
assert.deepEqual(layoutTimeline([interval('a', 0, 25), interval('b', 20, 25)]).map(p => p.columns), [2, 2]);
assert.deepEqual(layoutTimeline([interval('b', 0, 25), interval('a', 0, 25)]).map(p => p.key), ['a', 'b']);
assert.deepEqual(layoutTimeline([]), []);
// Chained overlaps share columns, but later tiles can use columns that have become free.
assert.deepEqual(layoutTimeline([
  interval('a', 0, 100), interval('b', 0, 40), interval('c', 0, 40), interval('d', 40, 60),
]).map(({ key, column, columns, span }) => [key, column, columns, span]), [
  ['a', 0, 3, 1], ['b', 1, 3, 1], ['c', 2, 3, 1], ['d', 1, 3, 2],
]);
// An item must not expand across a column that becomes occupied later in its duration.
assert.deepEqual(layoutTimeline([
  interval('a', 0, 100), interval('b', 0, 30), interval('c', 0, 30),
  interval('d', 30, 70), interval('e', 60, 30),
]).find(p => p.key === 'd')?.span, 1);
// A segment occupies the same collision group as a task and a recorded session.
const segment = { startTime: '09:00', endTime: '10:00' } as TimeSegment;
const bounds = segmentTimelineBounds(segment, 60);
const mixed = layoutTimeline([
  { key: 'segment', item: 'segment', ...bounds },
  interval('task', 9 * 60, 60), interval('recorded', 9 * 60 + 15, 30),
]);
assert.deepEqual(mixed.map(p => p.columns), [3, 3, 3]);
assert.equal(new Set(mixed.map(p => p.column)).size, 3);
const midnight = segmentTimelineBounds({ startTime: '23:59', endTime: '00:30', endsNextDay: true } as TimeSegment, 60);
assert.ok(midnight.top + midnight.height <= 24 * 60);
