import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DAY_REVIEW_SECTIONS, normalizeDayReviewSections } from '../src/utils/dayReviewSections';

test('day closure preferences preserve valid order and discard unsupported sections', () => {
  assert.deepEqual(normalizeDayReviewSections(['tomorrow', 'goals', 'goals', 'old', 'promises']),
    ['tomorrow', 'goals', 'promises']);
});

test('habits can be selected and ordered with the existing closure sections', () => {
  assert.deepEqual(normalizeDayReviewSections(['habits', 'tomorrow', 'promises']), ['habits', 'tomorrow', 'promises']);
});

test('challenges are available as an optional day closure section', () => {
  assert.deepEqual(normalizeDayReviewSections(['challenges', 'habits', 'tomorrow']), ['challenges', 'habits', 'tomorrow']);
  assert.ok(!DEFAULT_DAY_REVIEW_SECTIONS.includes('challenges'));
});

test('a legacy or invalid day closure preference keeps at least three usable sections', () => {
  for (const value of [undefined, 'summary', ['reflection', 'reflection', '__proto__']]) {
    assert.deepEqual(normalizeDayReviewSections(value), DEFAULT_DAY_REVIEW_SECTIONS);
  }
});
