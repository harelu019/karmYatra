import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';

test('the web alarm worker replaces an edited schedule and delivers due alarms once after a sleep jump', () => {
  let now = 100;
  let nextHandle = 0;
  const callbacks = new Map<number, () => void>();
  const delivered: string[][] = [];
  const scope = {
    onmessage: (_message: unknown) => {},
    postMessage(message: { type: string; ids: string[] }) { delivered.push(Array.from(message.ids)); },
    setTimeout(handler: () => void) { callbacks.set(++nextHandle, handler); return nextHandle; },
    clearTimeout(id: number) { callbacks.delete(id); },
  };
  const worker = readFileSync('src/lib/platform/notificationAlarm.worker.ts', 'utf8');
  runInNewContext(transformSync(worker, { loader: 'ts' }).code, { self: scope, Date: { now: () => now } });

  scope.onmessage({ data: { type: 'replace', alarms: [{ id: 'old', fireAt: 200 }] } });
  scope.onmessage({ data: { type: 'replace', alarms: [
    { id: 'focus', fireAt: 300 }, { id: 'event', fireAt: 350 }, { id: 'future', fireAt: 600 },
  ] } });
  function advance(time: number) {
    now = time;
    for (const [id, callback] of [...callbacks]) {
      callbacks.delete(id);
      callback();
    }
  }
  assert.equal(callbacks.size, 1);
  advance(400);
  assert.deepEqual(delivered, [['focus', 'event']]);
  advance(800);
  advance(900);
  assert.deepEqual(delivered, [['focus', 'event'], ['future']]);
  assert.equal(callbacks.size, 0);
});
