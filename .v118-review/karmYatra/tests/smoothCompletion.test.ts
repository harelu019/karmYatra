import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import { CompletionQueue, COMPLETION_SETTLE_MS } from '../src/lib/smoothCompletion';
const flush = () => new Promise<void>(resolve => queueMicrotask(resolve));

test('second click cancels during settling without persisting', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let writes = 0;
    const queue = new CompletionQueue(() => {}, error => { throw error; });
    queue.toggle('a', false, () => { writes++; });
    mock.timers.tick(COMPLETION_SETTLE_MS - 1);
    assert.equal(writes, 0);
    assert.equal(queue.toggle('a', false, () => { writes++; }), false);
    mock.timers.tick(1000);
    assert.equal(writes, 0);
    assert.equal(queue.ids().size, 0);
  } finally { mock.timers.reset(); }
});

test('independent tasks commit once; rapid repeats while saving cannot write twice', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let writes = 0;
    let finish!: () => void;
    const queue = new CompletionQueue(() => {}, error => { throw error; });
    const commit = () => { writes++; return new Promise<void>(resolve => { finish = resolve; }); };
    queue.toggle('a', false, commit);
    queue.toggle('b', false, () => { writes++; });
    mock.timers.tick(COMPLETION_SETTLE_MS);
    assert.equal(writes, 2);
    assert.equal(queue.isSaving('a'), true);
    queue.toggle('a', false, commit);
    assert.equal(writes, 2);
    finish(); await flush();
    assert.equal(queue.ids().size, 0);
  } finally { mock.timers.reset(); }
});

test('failed saves allow retry and reopening persists immediately', async () => {
  const errors: unknown[] = [];
  const queue = new CompletionQueue(() => {}, error => errors.push(error));
  const error = new Error('write failed');
  queue.toggle('a', true, async () => { throw error; });
  await flush();
  assert.deepEqual(errors, [error]);
  assert.equal(queue.ids().size, 0);
  let writes = 0;
  queue.toggle('a', true, () => { writes++; });
  await flush();
  assert.equal(writes, 1);
});

test('reopening presentation lasts while the immediate save is pending and clears on failure', async () => {
  let reject!: (error: Error) => void;
  const errors: unknown[] = [];
  const queue = new CompletionQueue(() => {}, error => errors.push(error));
  queue.toggle('a', true, () => new Promise<void>((_resolve, fail) => { reject = fail; }));
  assert.equal(queue.reopeningIds().has('a'), true);
  assert.equal(queue.ids().has('a'), false);
  reject(new Error('write failed'));
  await flush();
  assert.equal(queue.reopeningIds().has('a'), false);
  assert.equal(errors.length, 1);
});

test('cleanup cancels delayed writes and old saves cannot clear newer interactions', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let writes = 0;
    let finish!: () => void;
    const queue = new CompletionQueue(() => {}, error => { throw error; });
    queue.toggle('cancelled', false, () => { writes++; });
    queue.clear(); mock.timers.tick(1000);
    assert.equal(writes, 0);
    queue.toggle('a', true, () => new Promise<void>(resolve => { finish = resolve; }));
    queue.clear();
    queue.toggle('a', false, () => { writes++; });
    finish(); await flush();
    assert.equal(queue.ids().has('a'), true);
    queue.clear();
  } finally { mock.timers.reset(); }
});

test('clearing or skipping a habit saves immediately without exposing completed presentation', async () => {
  const queue = new CompletionQueue(() => {}, error => { throw error; });
  let resolve!: () => void;
  assert.equal(queue.toggle('habit-day', true, () => new Promise<void>((done) => { resolve = done; })), false);
  assert.equal(queue.isSaving('habit-day'), true);
  assert.equal(queue.ids().has('habit-day'), false);
  resolve();
  await flush();
  assert.equal(queue.isSaving('habit-day'), false);
});
