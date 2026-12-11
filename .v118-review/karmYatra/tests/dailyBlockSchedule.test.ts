import test from 'node:test';
import assert from 'node:assert/strict';
import type { TimeSegment } from '../src/types/habits';
import type { SegmentTask } from '../src/types/tasks';
import { blockSlot, blockSlotTimes, currentDailyBlock, placeDailyBlock } from '../src/utils/dailyBlockTime';
import { blockTaskLinkPatch } from '../src/utils/blockTaskLinks';
import { layoutCalendarColumns, timelineTileBounds } from '../src/utils/timelineLayout';
import { availablePlanningMinutes } from '../src/utils/planningFeedback';
import { activityDateId } from '../src/utils/activityDay';
import { sanitizeSettings, SETTINGS_REGISTRY } from '../src/lib/settingsRegistry';

const dateId = '2026-11-23';
const previousDate = '2026-11-22';
const block = { id: 'block', name: 'Study room', startTime: '23:30', endTime: '01:30', endsNextDay: true, habits: [] } as unknown as TimeSegment;
const task: SegmentTask = { id: 'task', dateId, segmentId: '', segmentName: '', title: 'Chemistry', status: 'pending', createdAt: dateId };

test('moving and resizing an overnight block preserve its calendar day and midnight semantics', () => {
  const slot = blockSlot(block, dateId);
  const moved = placeDailyBlock(slot, 'move', 1417);
  assert.equal(moved.dateId, dateId);
  assert.equal(moved.end - moved.start, 120);
  assert.deepEqual(blockSlotTimes(moved), { startTime: '23:35', endTime: '01:35', endsNextDay: true });
  const endedAtMidnight = placeDailyBlock(slot, 'end', 1440);
  assert.deepEqual(blockSlotTimes(endedAtMidnight), { startTime: '23:30', endTime: '00:00', endsNextDay: true });
});

test('the calendar-date block supersedes the previous evening and ends at its stated minute', () => {
  const morning = { ...block, id: 'morning', startTime: '01:00', endTime: '02:00', endsNextDay: false };
  const schedule = { [dateId]: [morning], [previousDate]: [block] };
  assert.equal(currentDailyBlock(new Date(2026, 10, 23, 0, 59), dateId, previousDate, schedule)?.dateId, previousDate);
  assert.equal(currentDailyBlock(new Date(2026, 10, 23, 1), dateId, previousDate, schedule)?.segment.id, morning.id);
  assert.equal(currentDailyBlock(new Date(2026, 10, 23, 2), dateId, previousDate, schedule), null);
});

test('block links patch the association only, reject conflicting changes, and can be removed independently', () => {
  const link = { taskId: task.id, previousBlockId: '', linked: true };
  assert.equal(blockTaskLinkPatch(task, link, dateId, block).segmentId, block.id);
  assert.throws(() => blockTaskLinkPatch({ ...task, segmentId: 'other' }, link, dateId, block), /another block/);
  assert.throws(() => blockTaskLinkPatch({ ...task, dateId: previousDate }, link, dateId, block), /no longer on this day/);
  assert.deepEqual(blockTaskLinkPatch({ ...task, segmentId: block.id }, { ...link, previousBlockId: block.id, linked: false }, dateId, block),
    { segmentId: '', segmentName: '' });
});

test('one-minute sessions have a readable footprint even across visual collisions near midnight', () => {
  const first = timelineTileBounds(1438, 1439, 66, 24);
  const second = timelineTileBounds(1439, 1440, 66, 24);
  assert.equal(first.height, 24);
  assert.equal(second.top + second.height, 24 * 66);
  const [a, b] = layoutCalendarColumns([{ item: 'first', key: 'a', ...first }, { item: 'second', key: 'b', ...second }]);
  assert.notEqual(a.leftPct, b.leftPct);
});

test('activity dates and awake capacity use the shared day boundary, ignoring a legacy journal cutoff', () => {
  const legacy = { dayBoundaryHour: 6, lateNightCutoffHour: 1, sleepBlockEnabled: false };
  const settings = sanitizeSettings(legacy);
  const before = new Date(2026, 10, 23, 1, 17);
  assert.equal(activityDateId(before, settings.dayBoundaryHour), previousDate);
  assert.equal(activityDateId(new Date(2026, 10, 23, 6), settings.dayBoundaryHour), dateId);
  assert.equal(availablePlanningMinutes(previousDate, settings, before.getTime()), 283);
  assert.equal(availablePlanningMinutes(previousDate, { ...settings, sleepBlockEnabled: true, sleepBlockStart: '22:00', sleepBlockEnd: '04:00' }, before.getTime()), 120);
  assert.equal('lateNightCutoffHour' in settings, false);
  assert.equal(SETTINGS_REGISTRY.some(({ id }) => String(id) === 'lateNightCutoffHour'), false);
});
