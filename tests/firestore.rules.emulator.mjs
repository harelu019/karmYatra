/**
 * Firestore security rules emulator test suite (Phase 6 / S-01).
 *
 * Run locally or in CI with Java + Firebase CLI installed:
 *   npm i -D @firebase/rules-unit-testing
 *   firebase emulators:exec --only firestore "node tests/firestore.rules.emulator.mjs"
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after, afterEach, before } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore';

let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'karmyatra-rules-test',
    firestore: {
      rules: readFileSync('firestore.rules', 'utf8'),
    },
  });
});

afterEach(async () => {
  await env.clearFirestore();
});

after(async () => {
  await env.cleanup();
});

test('denies unauthenticated read and write access', async () => {
  const unauthed = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(unauthed, 'users/alice/segmentTasks/t1')));
  await assertFails(setDoc(doc(unauthed, 'users/alice/segmentTasks/t1'), { title: 'Nope' }));
});

test('denies cross-user access even for authenticated accounts', async () => {
  const bob = env.authenticatedContext('bob').firestore();
  await assertFails(getDoc(doc(bob, 'users/alice/segmentTasks/t1')));
  await assertFails(setDoc(doc(bob, 'users/alice/chillSessions/c1'), { durationSeconds: 60 }));
  await assertFails(deleteDoc(doc(bob, 'users/alice/dayRecords/2026-12-24')));
});

test('allows owner CRUD on allowlisted collections and denies unknown collections', async () => {
  const alice = env.authenticatedContext('alice').firestore();
  const taskRef = doc(alice, 'users/alice/segmentTasks/t1');
  await assertSucceeds(setDoc(taskRef, { title: 'Focus', status: 'pending' }));
  const snap = await assertSucceeds(getDoc(taskRef));
  assert.equal(snap.data()?.title, 'Focus');
  await assertSucceeds(deleteDoc(taskRef));

  await assertFails(setDoc(doc(alice, 'users/alice/unknownCollection/x1'), { bad: true }));
});

test('rejects documents exceeding the 120-key limit', async () => {
  const alice = env.authenticatedContext('alice').firestore();
  const oversized = Object.fromEntries(Array.from({ length: 121 }, (_, idx) => [`k${idx}`, idx]));
  await assertFails(setDoc(doc(alice, 'users/alice/segmentTasks/too-wide'), oversized));
});
