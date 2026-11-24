import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerAppShell } from '../src/lib/pwa/registerAppShell';
import { retainPreviousBuildAssets, PREVIOUS_ASSETS_CACHE } from '../src/lib/pwa/previousBuildAssets';
import { activateLatestServiceWorker } from '../src/lib/deploymentRecovery';

class Worker extends EventTarget {
  state = 'installing';
  postMessage: (message: unknown) => void = () => {};
}
class Registration extends EventTarget {
  active: object | null = {};
  waiting: Worker | null = null;
  installing: Worker | null = null;
  update = async () => this;
}
function appShellHarness() {
  const registration = new Registration();
  const serviceWorker = Object.assign(new EventTarget(), {
    controller: {} as object | null,
    register: async (url: string, options: unknown) => {
      assert.equal(url, '/sw.js');
      assert.deepEqual(options, { updateViaCache: 'none' });
      return registration;
    },
  });
  let reloads = 0;
  const prompts: Array<() => Promise<void>> = [];
  return {
    registration, serviceWorker, prompts,
    reloads: () => reloads,
    register: () => registerAppShell(restart => prompts.push(restart), {
      serviceWorker: serviceWorker as unknown as ServiceWorkerContainer,
      reload: () => { reloads += 1; },
    }),
  };
}

test('waiting update and another tab activating it never reload an unconsenting tab', async () => {
  const h = appShellHarness();
  h.registration.waiting = new Worker();
  await h.register();
  assert.equal(h.prompts.length, 1);
  h.serviceWorker.dispatchEvent(new Event('controllerchange'));
  assert.equal(h.reloads(), 0);
  // This tab can explicitly choose to join the already activated build later.
  h.registration.waiting = null;
  await h.prompts[0]();
  assert.equal(h.reloads(), 1);
});

test('only accepting an update activates it and reloads after the controller changes', async () => {
  const h = appShellHarness();
  const update = new Worker();
  h.registration.waiting = update;
  let activate = 0;
  update.postMessage = message => { assert.deepEqual(message, { type: 'SKIP_WAITING' }); activate += 1; };
  await h.register();
  assert.equal(activate, 0);
  const restart = h.prompts[0]();
  assert.equal(activate, 1);
  assert.equal(h.reloads(), 0);
  h.serviceWorker.dispatchEvent(new Event('controllerchange'));
  await restart;
  assert.equal(h.reloads(), 1);
});

test('first install is silent and subsequent installed update is announced once', async () => {
  const h = appShellHarness();
  const worker = new Worker();
  h.serviceWorker.controller = null;
  h.registration.installing = worker;
  await h.register();
  worker.state = 'installed';
  h.registration.waiting = worker;
  worker.dispatchEvent(new Event('statechange'));
  assert.equal(h.prompts.length, 0);
  h.serviceWorker.controller = {};
  const update = new Worker();
  h.registration.installing = update;
  h.registration.dispatchEvent(new Event('updatefound'));
  update.state = 'installed';
  h.registration.waiting = update;
  update.dispatchEvent(new Event('statechange'));
  update.dispatchEvent(new Event('statechange'));
  assert.equal(h.prompts.length, 1);
  assert.equal(h.reloads(), 0);
});

test('initial precache failure rejects registration so reconnect can retry', async () => {
  const h = appShellHarness();
  h.registration.active = null;
  h.serviceWorker.controller = null;
  const worker = new Worker();
  h.registration.installing = worker;
  const registration = h.register();
  // Let the native registration resolve before the install fails.
  await Promise.resolve();
  worker.state = 'redundant';
  worker.dispatchEvent(new Event('statechange'));
  await assert.rejects(registration, /could not be installed/);
  assert.equal(h.reloads(), 0);
  assert.equal(h.prompts.length, 0);
});

test('initial shell readiness waits for precache to finish', async () => {
  const h = appShellHarness();
  h.registration.active = null;
  h.serviceWorker.controller = null;
  const worker = new Worker();
  h.registration.installing = worker;
  let ready = false;
  const registration = h.register().then(() => { ready = true; });
  await Promise.resolve();
  assert.equal(ready, false);
  worker.state = 'installed';
  h.registration.waiting = worker;
  worker.dispatchEvent(new Event('statechange'));
  await registration;
  assert.equal(ready, true);
  assert.equal(h.reloads(), 0);
});

test('failed update activation does not reload or leave an armed reload listener', async () => {
  const h = appShellHarness();
  const worker = new Worker();
  worker.postMessage = () => { throw new Error('worker stopped'); };
  h.registration.waiting = worker;
  await h.register();
  await assert.rejects(h.prompts[0](), /worker stopped/);
  h.serviceWorker.dispatchEvent(new Event('controllerchange'));
  assert.equal(h.reloads(), 0);
});

test('an activation timeout leaves the current tab intact and a later retry can succeed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = appShellHarness();
  h.registration.waiting = new Worker();
  await h.register();
  const restart = h.prompts[0]();
  const rejected = assert.rejects(restart, /still preparing/);
  t.mock.timers.tick(10_000);
  await rejected;
  h.serviceWorker.dispatchEvent(new Event('controllerchange'));
  assert.equal(h.reloads(), 0);
  const retry = h.prompts[0]();
  h.serviceWorker.dispatchEvent(new Event('controllerchange'));
  await retry;
  assert.equal(h.reloads(), 1);
});

test('deployment recovery waits for complete installation before requesting activation', async () => {
  const h = appShellHarness();
  const worker = new Worker();
  let activations = 0;
  worker.postMessage = () => { activations++; };
  h.registration.update = async () => {
    h.registration.installing = worker;
    return h.registration;
  };
  const container = Object.assign(h.serviceWorker, { getRegistration: async () => h.registration });
  let ready = false;
  const recovery = activateLatestServiceWorker(container as unknown as ServiceWorkerContainer).then(() => { ready = true; });
  for (let n = 0; n < 8; n++) await Promise.resolve();
  assert.equal(activations, 0);
  assert.equal(ready, false);
  h.registration.waiting = worker;
  worker.state = 'installed';
  worker.dispatchEvent(new Event('statechange'));
  for (let n = 0; n < 8; n++) await Promise.resolve();
  assert.equal(activations, 1);
  assert.equal(ready, false);
  h.serviceWorker.dispatchEvent(new Event('controllerchange'));
  await recovery;
  assert.equal(ready, true);
});

test('deployment recovery rejects a failed update check and never activates a partial shell', async () => {
  const h = appShellHarness();
  h.registration.update = async () => { throw new Error('network changed'); };
  const container = Object.assign(h.serviceWorker, { getRegistration: async () => h.registration });
  await assert.rejects(activateLatestServiceWorker(container as unknown as ServiceWorkerContainer), /network changed/);
  assert.equal(h.reloads(), 0);
});

test('deployment recovery reuses a waiting shell and rejects an activation timeout', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = appShellHarness();
  h.registration.waiting = new Worker();
  h.registration.update = async () => { throw new Error('should not check while a complete build waits'); };
  const container = Object.assign(h.serviceWorker, { getRegistration: async () => h.registration });
  const recovery = activateLatestServiceWorker(container as unknown as ServiceWorkerContainer);
  const rejected = assert.rejects(recovery, /still preparing/);
  await Promise.resolve();
  t.mock.timers.tick(10_000);
  await rejected;
});

function memoryCacheStorage() {
  const caches = new Map<string, Map<string, Response>>();
  const key = (request: RequestInfo | URL) => typeof request === 'string' ? request : request instanceof URL ? request.href : request.url;
  return {
    has: async (name: string) => caches.has(name),
    open: async (name: string) => {
      if (!caches.has(name)) caches.set(name, new Map());
      const entries = caches.get(name)!;
      return {
        keys: async () => [...entries.keys()].map(url => new Request(url)),
        match: async (request: RequestInfo | URL) => entries.get(key(request))?.clone(),
        put: async (request: RequestInfo | URL, response: Response) => { entries.set(key(request), response.clone()); },
        delete: async (request: RequestInfo | URL) => entries.delete(key(request)),
      };
    },
  } as unknown as CacheStorage;
}

test('activation retains old lazy chunks but excludes HTML, API and unrelated origin data', async () => {
  const caches = memoryCacheStorage();
  const source = await caches.open('precache');
  for (const url of [
    'https://app.test/assets/Tasks-AbCd1234.js?__WB_REVISION__=123',
    'https://app.test/assets/calendarWorker-abcdefgh.js',
    'https://app.test/assets/app-abcdefgh.css',
    'https://app.test/index.html',
    'https://app.test/api/private',
    'https://app.test/assets/unhashed.js',
    'https://other.test/assets/secret-abcdefgh.js',
  ]) await source.put(url, new Response(url));
  await retainPreviousBuildAssets(caches, 'precache', 'https://app.test');
  const previous = await caches.open(PREVIOUS_ASSETS_CACHE);
  assert.deepEqual((await previous.keys()).map(request => request.url), [
    'https://app.test/assets/Tasks-AbCd1234.js',
    'https://app.test/assets/calendarWorker-abcdefgh.js',
    'https://app.test/assets/app-abcdefgh.css',
  ]);
  // The old chunks survive Workbox deleting its obsolete revisioned entries.
  await source.delete('https://app.test/assets/Tasks-AbCd1234.js?__WB_REVISION__=123');
  assert.match(await (await previous.match('https://app.test/assets/Tasks-AbCd1234.js'))!.text(), /Tasks-AbCd1234/);
});

test('previous assets remain bounded across repeated deployments', async () => {
  const caches = memoryCacheStorage();
  const source = await caches.open('precache');
  for (let n = 0; n < 260; n++) await source.put(`https://app.test/assets/page${n}-abcdefgh.js`, new Response(String(n)));
  await retainPreviousBuildAssets(caches, 'precache', 'https://app.test');
  const previous = await caches.open(PREVIOUS_ASSETS_CACHE);
  assert.equal((await previous.keys()).length, 256);
  assert.equal(await previous.match('https://app.test/assets/page0-abcdefgh.js'), undefined);
  assert.equal(await (await previous.match('https://app.test/assets/page259-abcdefgh.js'))!.text(), '259');
});
