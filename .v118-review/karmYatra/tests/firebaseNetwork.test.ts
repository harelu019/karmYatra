import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isFirestoreAuthAssertionError,
  isTransientNetworkError,
} from '../src/lib/firebaseNetwork';

test('recognizes Firestore 12.19.0 0x3c6b auth network assertion errors', () => {
  const err = new Error('FIRESTORE (12.19.0) INTERNAL ASSERTION FAILED: Unexpected state (ID: 3c6b) CONTEXT: {"code":"auth/network-request-failed"}');
  assert.equal(isFirestoreAuthAssertionError(err), true);
  assert.equal(isTransientNetworkError(err), true);
});

test('recognizes transient Firestore and DNS/QUIC network failures', () => {
  assert.equal(isTransientNetworkError({ code: 'unavailable', message: 'Backend unavailable' }), true);
  assert.equal(isTransientNetworkError({ code: 'auth/network-request-failed', message: 'Network error' }), true);
  assert.equal(isTransientNetworkError(new Error('Failed to load resource: net::ERR_NAME_NOT_RESOLVED')), true);
  assert.equal(isTransientNetworkError(new Error('ERR_QUIC_PROTOCOL_ERROR.QUIC_TOO_MANY_RTOS')), true);
});

test('does not classify real authorization or validation failures as transient network errors', () => {
  assert.equal(isFirestoreAuthAssertionError(new Error('permission-denied')), false);
  assert.equal(isTransientNetworkError({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }), false);
  assert.equal(isTransientNetworkError({ code: 'invalid-argument', message: 'Invalid field' }), false);
  assert.equal(isTransientNetworkError(null), false);
});
