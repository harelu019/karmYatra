import test from 'node:test';
import assert from 'node:assert/strict';
import { canReadDayReviewPromises, readDayReviewPromiseAccess } from '../src/utils/dayReviewPromiseAccess';

test('cached, unconfirmed, and malformed security data cannot open the promises section', () => {
  for (const access of [
    readDayReviewPromiseAccess(undefined, true, false),
    readDayReviewPromiseAccess(null, false, true),
    readDayReviewPromiseAccess('', false, false),
  ]) {
    assert.equal(canReadDayReviewPromises(access, null), false);
    assert.equal(canReadDayReviewPromises(access, 'old-hash'), false);
  }
  assert.equal(canReadDayReviewPromises(readDayReviewPromiseAccess(null, false, false), null), true);
});

test('protected promises require a matching PIN verification for this view', () => {
  const access = readDayReviewPromiseAccess('current-hash', false, false);
  assert.equal(canReadDayReviewPromises(access, null), false);
  assert.equal(canReadDayReviewPromises(access, 'old-hash'), false);
  assert.equal(canReadDayReviewPromises(access, 'current-hash'), true);
  const changed = readDayReviewPromiseAccess('updated-hash', false, false);
  assert.equal(canReadDayReviewPromises(changed, 'current-hash'), false);
});
