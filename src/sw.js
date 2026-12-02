import { openNotificationTarget } from './lib/alerts/notificationTarget';
import { precacheAndRoute } from 'workbox-precaching';
import { cleanupOutdatedCaches } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { createHandlerBoundToURL } from 'workbox-precaching';
import { CacheFirst, NetworkOnly } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { cacheNames, clientsClaim } from 'workbox-core';
import { isImmutableBuildAsset, retainPreviousBuildAssets, PREVIOUS_ASSETS_CACHE } from './lib/pwa/previousBuildAssets';

// Activation removes obsolete precache entries. Preserve immutable chunks first:
// another open tab may still need a lazy route from its previous build.
self.addEventListener('install', (event) => {
  event.waitUntil(retainPreviousBuildAssets(self.caches, cacheNames.precache, self.location.origin));
});

// The PWA shell and notification entry points remain usable without a network.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
clientsClaim();

const offlineShell = createHandlerBoundToURL('/index.html');
// Pin HTML and lazy chunks to the same installed build, online and offline.
// Network-first HTML could reference an uninstalled deployment's chunks while
// this worker still serves the previous build's precache.
registerRoute(new NavigationRoute(offlineShell, {
  denylist: [/^\/(?:__)/, /\.[a-zA-Z0-9]+$/],
}));

// Prompted updates stay non-disruptive during editing. Once the user accepts an
// update, activate the complete new build. Other tabs are never force-reloaded.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.startsWith('/fonts/'),
  new CacheFirst({
    cacheName: 'karmyatra-local-fonts-v1',
    plugins: [new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 })],
  }),
);
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.startsWith('/audio/ambient/'),
  new CacheFirst({
    cacheName: 'karmyatra-ambient-audio-v1',
    plugins: [new ExpirationPlugin({ maxEntries: 16, maxAgeSeconds: 60 * 60 * 24 * 365 })],
  }),
);
registerRoute(
  ({ url }) => isImmutableBuildAsset(url, self.location.origin),
  new CacheFirst({
    cacheName: PREVIOUS_ASSETS_CACHE,
    plugins: [new ExpirationPlugin({ maxEntries: 256, maxAgeSeconds: 60 * 60 * 24 * 30 })],
  }),
);
registerRoute(
  ({ url }) => /^https:\/\/identitytoolkit\.googleapis\.com\/.*/i.test(url.href),
  new NetworkOnly(),
);

self.addEventListener('notificationclick', (event) => {
  const data = event.notification?.data || {};
  event.notification.close();
  event.waitUntil(openNotificationTarget(self.location.origin, self.clients, data));
});
