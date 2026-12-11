import test from 'node:test';
import assert from 'node:assert/strict';
import { getAppNotificationPermission, requestAppNotificationPermission, sendAppNotification } from '../src/lib/platform/notifications';
import { replaceWebNotificationAlarms } from '../src/lib/platform/notificationAlarms';

const pages: unknown[] = [];
let prompts = 0;
class FakeNotification {
  static permission = 'granted';
  static requestPermission = async () => { prompts++; return FakeNotification.permission; };
  onclick?: () => void;
  constructor(title: string, options: unknown) { pages.push({ title, options }); }
  close() {}
}
const webWindow = { Notification: FakeNotification, focus() {}, dispatchEvent() {} };
Object.defineProperty(globalThis, 'window', { value: webWindow, configurable: true, writable: true });
Object.defineProperty(globalThis, 'Notification', { value: FakeNotification, configurable: true, writable: true });
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true });
const setNavigator = (value: unknown) => Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
const notice = { title: 'Physics', body: 'Starting soon', id: 'test', taskId: 'physics', route: '/tasks' };

test('permission checks do not prompt, and denied delivery never prompts in the background', async () => {
  FakeNotification.permission = 'default';
  assert.equal(await getAppNotificationPermission(), 'default');
  assert.equal(prompts, 0);
  FakeNotification.permission = 'denied';
  assert.equal(await sendAppNotification(notice), false);
  assert.equal(prompts, 0);
  FakeNotification.permission = 'granted';
  assert.equal(await requestAppNotificationPermission(), true);
  assert.equal(prompts, 0);
});

test('an active service worker delivers notification route and task data', async () => {
  let payload: any;
  setNavigator({ serviceWorker: { getRegistration: async () => ({ active: {}, showNotification: async (title: string, options: unknown) => { payload = { title, options }; } }) } });
  const before = pages.length;
  assert.equal(await sendAppNotification(notice), true);
  assert.equal(pages.length, before);
  assert.equal(payload.options.data.taskId, 'physics');
  assert.equal(payload.options.tag, 'karmyatra-test');
});

test('inactive service-worker registration never waits forever for ready', async () => {
  let readyRead = false;
  setNavigator({ serviceWorker: { getRegistration: async () => ({ active: null }), get ready() { readyRead = true; return new Promise(() => {}); } } });
  const before = pages.length;
  assert.equal(await sendAppNotification(notice), true);
  assert.equal(readyRead, false);
  assert.equal(pages.length, before + 1);
});

test('service-worker delivery failure falls back to the page notification API', async () => {
  setNavigator({ serviceWorker: { getRegistration: async () => ({ active: {}, showNotification: async () => { throw new Error('worker unavailable'); } }) } });
  const before = pages.length;
  assert.equal(await sendAppNotification(notice), true);
  assert.equal(pages.length, before + 1);
});

test('empty alarm replacement terminates an idle alarm worker', () => {
  let worker: any;
  class FakeWorker {
    stopped = false;
    constructor() { worker = this; }
    postMessage() {}
    terminate() { this.stopped = true; }
  }
  Object.defineProperty(globalThis, 'Worker', { value: FakeWorker, configurable: true });
  assert.equal(replaceWebNotificationAlarms([{ id: 'task', fireAt: Date.now() + 1000 }]), true);
  assert.equal(replaceWebNotificationAlarms([]), true);
  assert.equal(worker.stopped, true);
});

test('asynchronous alarm-worker failure releases the worker and permits clock fallback', () => {
  let worker: any;
  class FakeWorker {
    onerror?: () => void;
    onmessage?: (event: unknown) => void;
    stopped = false;
    constructor() { worker = this; }
    postMessage() {}
    terminate() { this.stopped = true; }
  }
  Object.defineProperty(globalThis, 'Worker', { value: FakeWorker, configurable: true });
  assert.equal(replaceWebNotificationAlarms([{ id: 'task', fireAt: Date.now() + 1000 }]), true);
  worker.onerror();
  assert.equal(worker.stopped, true);
  assert.equal(replaceWebNotificationAlarms([{ id: 'task', fireAt: Date.now() + 1000 }]), false);
});
