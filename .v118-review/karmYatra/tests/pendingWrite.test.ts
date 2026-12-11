import { test } from 'node:test';
import assert from 'node:assert/strict';
import { observePendingWrite } from '../src/lib/pendingWrite';

test('a disconnected write becomes queued once and still awaits its original acknowledgement', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let acknowledge!: (id: string) => void;
  const write = new Promise<string>(resolve => { acknowledge = resolve; });
  let queued = 0;
  let settled = false;
  const observed = observePendingWrite(write, () => { queued++; });
  void observed.then(() => { settled = true; });
  t.mock.timers.tick(9999);
  assert.equal(queued, 0);
  t.mock.timers.tick(1);
  assert.equal(queued, 1);
  t.mock.timers.tick(60000);
  assert.equal(queued, 1, 'waiting must not start another write or another pending notification');
  assert.equal(settled, false);
  acknowledge('same-session');
  assert.equal(await observed, 'same-session');
});

test('a fast acknowledgement clears the pending deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let queued = false;
  await observePendingWrite(Promise.resolve(), () => { queued = true; });
  t.mock.timers.tick(60000);
  assert.equal(queued, false);
});

test('late permission failures remain observable after switching to queued', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reject!: (error: Error) => void;
  let queued = false;
  const observed = observePendingWrite(new Promise<void>((_resolve, rejectWrite) => { reject = rejectWrite; }), () => { queued = true; });
  const rejected = assert.rejects(observed, /permission-denied/);
  t.mock.timers.tick(10000);
  assert.equal(queued, true);
  reject(new Error('permission-denied'));
  await rejected;
});
