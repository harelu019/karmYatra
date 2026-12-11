// Protect the day-rating label: a saved rating must show the person's own star count
// (e.g. 2/3), never a fraction or a number above the journal's maximum.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayRatingLabel } from '../src/utils/dayRating';

test('a 2-of-3-star day shows 2/3 even though the stored 0-5 value is 3.3333…', () => {
  assert.equal(dayRatingLabel({ rating: (2 * 5) / 3, ratingScale: 3 }), '2/3');
});

test('a 4-of-5-star day shows 4/5 with its own scale', () => {
  assert.equal(dayRatingLabel({ rating: 4, ratingScale: 5 }), '4/5');
});

test('a stored rating can never show above its journal scale', () => {
  assert.equal(dayRatingLabel({ rating: 5, ratingScale: 3 }), '3/3');
});

test('legacy snapshots without a scale stay on the 0-5 scale with one decimal place', () => {
  assert.equal(dayRatingLabel({ rating: (2 * 5) / 3 }), '3.3/5');
  assert.equal(dayRatingLabel({ rating: 7 }), '5/5');
});

test('unrated or missing days show no label', () => {
  assert.equal(dayRatingLabel(null), null);
  assert.equal(dayRatingLabel({ rating: 0, ratingScale: 3 }), null);
  assert.equal(dayRatingLabel({ rating: Number.NaN, ratingScale: 5 }), null);
});
