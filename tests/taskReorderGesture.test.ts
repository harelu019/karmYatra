import assert from 'node:assert/strict';
import test from 'node:test';
import { canStartTaskRowDrag, isTaskRowDoublePress, taskReorderEdgeSpeed, taskReorderTargetIndex } from '../src/utils/taskReorderGesture';
import { scheduleGestureSlot, scheduleMinuteAt } from '../src/utils/schedulePlacement';
import { crossedIntoTodayAgenda } from '../src/utils/todayAgendaDrop';

test('mouse and trackpad can drag with the primary click while touch preserves first-press scrolling', () => {
  assert.equal(canStartTaskRowDrag('mouse', false, 6), true);
  assert.equal(canStartTaskRowDrag('mouse', true, 6), true);
  assert.equal(canStartTaskRowDrag('mouse', false, 4), false);
  assert.equal(canStartTaskRowDrag('touch', false, 20), false);
  assert.equal(canStartTaskRowDrag('touch', true, 6), true);
});

test('double press requires the same row and input within a close position and time', () => {
  const first = { id: 'first', pointerType: 'mouse', x: 20, y: 10, time: 200 };
  const second = { ...first, x: 22, y: 13, time: 420 };
  assert.equal(isTaskRowDoublePress(first, second), true);
  assert.equal(isTaskRowDoublePress({ ...first, pointerType: 'touch' }, { ...second, pointerType: 'touch' }), true);
  for (const change of [{ time: 600 }, { time: 100 }, { id: 'other' }, { pointerType: 'touch' }, { y: 40 }]) {
    assert.equal(isTaskRowDoublePress(first, { ...second, ...change }), false);
  }
});

test('edge scrolling accelerates in both directions and rests in the middle', () => {
  const top = 100;
  const bottom = 600;
  assert.equal(taskReorderEdgeSpeed(350, top, bottom), 0);
  assert.ok(taskReorderEdgeSpeed(115, top, bottom) < taskReorderEdgeSpeed(150, top, bottom));
  assert.ok(taskReorderEdgeSpeed(590, top, bottom) > taskReorderEdgeSpeed(550, top, bottom));
  assert.equal(taskReorderEdgeSpeed(10, top, bottom), -900);
  assert.equal(taskReorderEdgeSpeed(700, top, bottom), 900);
  assert.equal(taskReorderEdgeSpeed(100, top, top), 0);
});

test('dragged row can cross differently sized rows in either direction', () => {
  const centers = [20, 80, 195, 270];
  const find = (from: number, center: number) => taskReorderTargetIndex(centers.length, from, center, i => centers[i]);
  assert.equal(find(1, 80), 1);
  assert.equal(find(1, 196), 2);
  assert.equal(find(1, 500), 3);
  assert.equal(find(3, 70), 1);
  assert.equal(find(3, -50), 0);
});

test('only rightward drags into the agenda can schedule and the timeline snaps within the day', () => {
  assert.equal(crossedIntoTodayAgenda(260, 430, 440), false);
  assert.equal(crossedIntoTodayAgenda(260, 440, 440), true);
  assert.equal(crossedIntoTodayAgenda(510, 500, 440), false);
  const dateId = '2026-11-23';
  const original = { dateId, start: 0, end: 30 };
  const compact = scheduleMinuteAt(102, -286, 48);
  const full = scheduleMinuteAt(102, -431.5, 66);
  assert.equal(scheduleGestureSlot(original, 'move', dateId, compact).start, 485);
  assert.equal(scheduleGestureSlot(original, 'move', dateId, full).start, 485);
});
