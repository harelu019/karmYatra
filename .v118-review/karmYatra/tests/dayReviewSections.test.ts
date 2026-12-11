import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DAY_REVIEW_SECTIONS, normalizeDayReviewSections, partitionDayReviewSections } from '../src/utils/dayReviewSections';

test('day closure preferences preserve valid order and discard unsupported sections', () => {
  assert.deepEqual(normalizeDayReviewSections(['tomorrow', 'goals', 'goals', 'old', 'promises']),
    ['tomorrow', 'goals', 'promises']);
});

test('habits can be selected and ordered with the existing closure sections', () => {
  assert.deepEqual(normalizeDayReviewSections(['habits', 'tomorrow', 'promises']), ['habits', 'tomorrow', 'promises']);
});

test('challenges and tomorrowPriorities are optional day closure sections', () => {
  assert.deepEqual(normalizeDayReviewSections(['challenges', 'tomorrowPriorities', 'tomorrow']), ['challenges', 'tomorrowPriorities', 'tomorrow']);
  assert.ok(!DEFAULT_DAY_REVIEW_SECTIONS.includes('challenges'));
  assert.ok(!DEFAULT_DAY_REVIEW_SECTIONS.includes('tomorrowPriorities'));
});

test('a legacy or invalid day closure preference keeps at least three usable sections', () => {
  for (const value of [undefined, 'summary', ['reflection', 'reflection', '__proto__']]) {
    assert.deepEqual(normalizeDayReviewSections(value), DEFAULT_DAY_REVIEW_SECTIONS);
  }
});

test('partitionDayReviewSections splits planning sections left and review/calendar right while preserving order', () => {
  const split = partitionDayReviewSections(['calendar', 'tomorrow', 'rating', 'summary', 'goals', 'unfinished']);
  assert.deepEqual(split.left, ['tomorrow', 'summary', 'unfinished']);
  assert.deepEqual(split.right, ['calendar', 'rating', 'goals']);

  const leftOnly = partitionDayReviewSections(['summary', 'tomorrow']);
  assert.deepEqual(leftOnly, { left: ['summary', 'tomorrow'], right: [] });
});
