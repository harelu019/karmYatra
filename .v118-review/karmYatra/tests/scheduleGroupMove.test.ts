import assert from 'node:assert/strict';
import test from 'node:test';
import { scheduleGroupMove } from '../src/utils/scheduleGroupMove.ts';

const task = { id: 'task:a', title: 'A', slot: { dateId: '2026-11-23', start: 600, end: 660 } };
const block = { id: 'segment:b', title: 'B', dailyBlock: true, slot: { dateId: '2026-11-23', start: 720, end: 780 } };
const preview = { item: task, slot: { ...task.slot, start: 630, end: 690 }, kind: 'move' as const, shelf: false };

test('group moves preserve offsets and durations', () => {
  const result = scheduleGroupMove([task, block], preview);
  assert.deepEqual(result.map(p => p.slot.start), [630, 750]);
  assert.deepEqual(result.map(p => p.slot.end - p.slot.start), [60, 60]);
});

test('cross-day moves preserve each date but reject blocks', () => {
  const target = { ...preview, slot: { ...preview.slot, dateId: '2026-11-24' } };
  assert.throws(() => scheduleGroupMove([task, block], target), /Daily blocks/);
  assert.equal(scheduleGroupMove([task], target)[0].slot.dateId, '2026-11-24');
});

test('the whole move is rejected at a time boundary or incompatible shelf', () => {
  const late = { ...task, id: 'task:late', slot: { ...task.slot, start: 1400, end: 1430 } };
  assert.throws(() => scheduleGroupMove([task, late], preview), /outside/);
  assert.throws(() => scheduleGroupMove([task, block], { ...preview, shelf: true }), /timeline/);
});
