import assert from 'node:assert/strict';
import { layoutTimeline } from '../src/utils/timelineLayout';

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
