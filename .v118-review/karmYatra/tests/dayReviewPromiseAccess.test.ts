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

test('one verified session unlocks both Promises and day closure only for the same account and PIN', async () => {
  const { verifiedPromisePINHash } = await import('../src/utils/dayReviewPromiseAccess');
  const session = { uid: 'owner', hash: 'verified-current-pin' };
  const access = readDayReviewPromiseAccess(session.hash, false, false);
  const verified = verifiedPromisePINHash(session, 'owner');
  assert.equal(canReadDayReviewPromises(access, verified), true, 'Promises tab');
  assert.equal(canReadDayReviewPromises(access, verified), true, 'day closure reuses the same session');
  assert.equal(verifiedPromisePINHash(session, 'another-account'), null);
  assert.equal(verifiedPromisePINHash(session, null), null);
  assert.equal(verifiedPromisePINHash(null, 'owner'), null, 'reloading starts locked');
  assert.equal(canReadDayReviewPromises(readDayReviewPromiseAccess('changed-pin', false, false), verified), false);
});
