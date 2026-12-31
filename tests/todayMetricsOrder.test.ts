import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_TODAY_METRICS_ORDER,
  moveTodayMetric,
  normalizeTodayMetricsOrder,
  shiftTodayMetric,
  TODAY_METRIC_IDS,
} from '../src/utils/todayMetricsOrder';

test('normalizeTodayMetricsOrder returns defaults, dedupes, drops unknown IDs, and appends missing IDs', () => {
  assert.deepEqual(normalizeTodayMetricsOrder(undefined), [...DEFAULT_TODAY_METRICS_ORDER]);
  assert.deepEqual(normalizeTodayMetricsOrder('bad'), [...DEFAULT_TODAY_METRICS_ORDER]);

  const normalized = normalizeTodayMetricsOrder([
    'focus',
    'unknown',
    'focus',
    'done',
    123,
    'estimate',
  ]);
  assert.deepEqual(normalized, [
    'focus',
    'done',
    'estimate',
    'timeLeft',
    'break',
    'untracked',
    'daySpent',
  ]);
  assert.equal(normalized.length, TODAY_METRIC_IDS.length);
});

test('moveTodayMetric and shiftTodayMetric clamp bounds and never mutate input arrays', () => {
  const initial = [...DEFAULT_TODAY_METRICS_ORDER];
  const movedRight = moveTodayMetric(initial, 'estimate', 3);
  assert.deepEqual(initial, [...DEFAULT_TODAY_METRICS_ORDER]);
  assert.deepEqual(movedRight, [
    'timeLeft',
    'focus',
    'break',
    'estimate',
    'done',
    'untracked',
    'daySpent',
  ]);

  // Clamping past start/end
  assert.equal(moveTodayMetric(initial, 'focus', -5).indexOf('focus'), 0);
  assert.equal(moveTodayMetric(initial, 'focus', 99).indexOf('focus'), initial.length - 1);

  // Keyboard shifting
  assert.deepEqual(shiftTodayMetric(initial, 'estimate', -1), initial);
  assert.equal(shiftTodayMetric(initial, 'estimate', 1).indexOf('estimate'), 1);
  assert.deepEqual(shiftTodayMetric(initial, 'daySpent', 1), initial);
  assert.equal(shiftTodayMetric(initial, 'daySpent', -1).indexOf('daySpent'), initial.length - 2);
});
