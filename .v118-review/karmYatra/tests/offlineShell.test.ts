import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { build } from 'esbuild';
import { runInNewContext } from 'node:vm';

test('worker navigations use one installed shell with no network HTML race', async () => {
  const routes: unknown[][] = [];
  const events = new Map<string, (event: unknown) => void>();
  const shellRequests: unknown[] = [];
  const result = await build({
    entryPoints: ['src/sw.js'], bundle: true, write: false, format: 'iife', platform: 'browser',
    plugins: [{
      name: 'workbox-test-double',
      setup(builder) {
        builder.onResolve({ filter: /^workbox-/ }, args => ({ path: args.path, namespace: 'workbox-test-double' }));
        builder.onLoad({ filter: /.*/, namespace: 'workbox-test-double' }, () => ({ contents: `
          export const precacheAndRoute = entries => globalThis.precache = entries;
          export const cleanupOutdatedCaches = () => {};
          export const clientsClaim = () => {};
          export const cacheNames = { precache: 'precache' };
          export const createHandlerBoundToURL = path => async options => {
            globalThis.shellRequests.push({ path, options });
            return 'installed-shell';
          };
          export class NavigationRoute {
            constructor(handler, options) { this.handler = handler; this.options = options; }
          }
          export const registerRoute = (...args) => globalThis.routes.push(args);
          export class CacheFirst { constructor(options) { this.options = options; } }
          export class NetworkOnly {}
          export class ExpirationPlugin { constructor(options) { this.options = options; } }
        ` }));
      },
    }],
  });
  const manifest = [{ url: 'index.html', revision: 'installed' }];
  const context = {
    routes, shellRequests, URL, console,
    self: {
      __WB_MANIFEST: manifest,
      location: { origin: 'https://app.test' },
      addEventListener: (name: string, listener: (event: unknown) => void) => events.set(name, listener),
    },
  };
  runInNewContext(result.outputFiles[0].text, context);
  const navigation = routes.find(route => typeof route[0] === 'object' && route[0] !== null && 'handler' in route[0])?.[0] as {
    handler: (options: unknown) => Promise<string>;
    options: { denylist: RegExp[] };
  };
  assert.ok(navigation);
  for (const online of [true, false]) {
    const options = { request: { url: 'https://app.test/goals' }, online };
    assert.equal(await navigation.handler(options), 'installed-shell');
  }
  assert.equal(shellRequests.length, 2);
  assert.ok(shellRequests.every(request => (request as { path: string }).path === '/index.html'));
  assert.ok(navigation.options.denylist.some(pattern => pattern.test('/__auth/callback')));
  assert.ok(navigation.options.denylist.some(pattern => pattern.test('/attention.html')));
  assert.ok(navigation.options.denylist.some(pattern => pattern.test('/focus-overlay.html')));
  assert.ok(events.has('install'));
  assert.ok(events.has('notificationclick'));
  const ambientAudioRoute = routes.find(route => typeof route[0] === 'function' &&
    (route[0] as (input: { url: URL }) => boolean)({ url: new URL('https://app.test/audio/ambient/rain.m4a') }));
  assert.ok(ambientAudioRoute, 'ambient audio tracks use CacheFirst runtime caching');
  const assetFallback = routes.find(route => typeof route[0] === 'function' &&
    (route[0] as (input: { url: URL }) => boolean)({ url: new URL('https://app.test/assets/Tasks-AbCd1234.js') }));
  assert.ok(assetFallback, 'an old immutable route chunk can still be opened');
  const matches = assetFallback[0] as (input: { url: URL }) => boolean;
  for (const path of ['/assets/private.json', '/assets/unhashed.js', '/assets/aistudio/image.png', '/index.html']) {
    assert.equal(matches({ url: new URL(`https://app.test${path}`) }), false, path);
  }
  assert.equal(matches({ url: new URL('https://other.test/assets/Tasks-AbCd1234.js') }), false);
});

test('entry-load failure exposes an explicit retry before React is available and clears on runtime handoff', async () => {
  const html = await readFile('index.html', 'utf8');
  const source = html.match(/<script id="startup-file-recovery">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(source);
  const events = new Map<string, (event: unknown) => void>();
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  let reloads = 0;
  let clicks: (() => void) | undefined;
  const slot = {
    childElementCount: 0,
    append() { this.childElementCount++; },
    replaceChildren() { this.childElementCount = 0; },
  };
  const detail = { textContent: '' };
  const window = {
    location: { reload() { reloads++; } },
    setTimeout(callback: () => void) { timers.set(++nextTimer, callback); return nextTimer; },
    clearTimeout(id: number) { timers.delete(id); },
    addEventListener(name: string, callback: (event: unknown) => void) { events.set(name, callback); },
    removeEventListener(name: string) { events.delete(name); },
  };
  const document = {
    getElementById: (id: string) => id.endsWith('recovery') ? slot : detail,
    createElement: () => ({ addEventListener(_name: string, callback: () => void) { clicks = callback; } }),
  };
  runInNewContext(source, { window, document });
  events.get('error')!({ target: { matches: () => true } });
  assert.equal(slot.childElementCount, 1);
  assert.match(detail.textContent, /Reconnect/);
  for (const timer of timers.values()) timer();
  assert.equal(slot.childElementCount, 1);
  assert.equal(reloads, 0);
  clicks!();
  assert.equal(reloads, 1);
  events.get('karmyatra:runtime-ready')!({});
  assert.equal(slot.childElementCount, 0);
  assert.equal(timers.size, 0);
  assert.equal(events.has('error'), false);
});

test('startup fonts, attention-window, and focus-overlay assets are local and present', async () => {
  for (const filename of ['index.html', 'src/index.css', 'src/styles/startup.css', 'public/attention.html', 'public/attention.css', 'public/focus-overlay.html', 'public/focus-overlay.css']) {
    const source = await readFile(filename, 'utf8');
    assert.doesNotMatch(source, /(?:src|href)=["']https?:\/\//i, filename);
    assert.doesNotMatch(source, /@import\s+(?:url\()?['"]?https?:\/\//i, filename);
    assert.doesNotMatch(source, /url\(['"]?https?:\/\//i, filename);
    for (const match of source.matchAll(/url\(['"]?([^)'"\s]+)['"]?\)/g)) {
      const asset = match[1];
      if (asset.startsWith('data:') || asset.startsWith('#')) continue;
      await assert.doesNotReject(access(`public/${asset.replace(/^\//, '')}`), `Missing local asset ${asset}`);
    }
  }
  for (const asset of ['attention.html', 'attention.js', 'attention.css', 'focus-overlay.html', 'focus-overlay.js', 'focus-overlay.css', 'favicon.svg']) await access(`public/${asset}`);
});
