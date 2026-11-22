import assert from 'node:assert/strict';
import test from 'node:test';
import { alertRoute, openNotificationTarget } from '../src/lib/alerts/notificationTarget';

const origin = 'https://karmyatra.example';

test('PWA cold start carries the workspace fence and preserves the task identifier', async () => {
  const opened: string[] = [];
  await openNotificationTarget(origin, {
    async matchAll() { return []; },
    async openWindow(url) { opened.push(url); },
  }, { route: '/tasks', taskId: 'task-1 & extras', namespace: 'account-a' });
  const url = new URL(opened[0]);
  assert.equal(url.pathname, '/');
  assert.equal(url.searchParams.get('alertNamespace'), 'account-a');
  assert.equal(url.searchParams.get('alertRoute'), '/tasks');
  assert.equal(url.searchParams.get('alertTask'), 'task-1 & extras');
  assert.equal(alertRoute('/tasks', 'task-1 & extras'), '/tasks?taskId=task-1%20%26%20extras');
});

test('a closing PWA window falls through to a usable same-origin window', async () => {
  const posted: unknown[] = [];
  await openNotificationTarget(origin, {
    async matchAll(options) {
      assert.deepEqual(options, { type: 'window', includeUncontrolled: true });
      return [
        { url: 'https://elsewhere.example', async focus() { assert.fail('Different origin'); }, postMessage() { assert.fail(); } },
        { url: origin + '/tasks', async focus() { throw new Error('Window closed'); }, postMessage() { assert.fail(); } },
        { url: origin + '/', async focus() {}, postMessage(value) { posted.push(value); } },
      ];
    },
    async openWindow() { assert.fail('The last existing window is usable'); },
  }, { route: '/focus?tab=break', namespace: 'local' });
  assert.deepEqual(posted, [{ type: 'karmyatra:notification-open', route: '/focus?tab=break', taskId: undefined, namespace: 'local' }]);
});

test('an unavailable client list still opens the app and malformed routes fall back to Today', async () => {
  const opened: string[] = [];
  for (const route of ['//elsewhere.example/', '/\\elsewhere.example', '/schedule?x=\n']) {
    assert.equal(alertRoute(route), null);
    await openNotificationTarget(origin, {
      async matchAll() { throw new Error('Clients unavailable'); },
      async openWindow(url) { opened.push(url); },
    }, { route, taskId: 'disregarded' });
  }
  assert.deepEqual(opened, Array(3).fill(origin + '/'));
});
