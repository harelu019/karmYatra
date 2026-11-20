import { precacheAndRoute } from 'workbox-precaching';
import { cleanupOutdatedCaches } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { createHandlerBoundToURL } from 'workbox-precaching';
import { CacheFirst, NetworkFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { clientsClaim } from 'workbox-core';

// The PWA shell and notification entry points remain usable without a network.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
clientsClaim();

const offlineShell = createHandlerBoundToURL('/index.html');
const navigationNetworkFirst = new NetworkFirst({
  cacheName: 'karmyatra-navigation-v1',
  networkTimeoutSeconds: 4,
});
registerRoute(new NavigationRoute(async (options) => {
  try {
    const response = await navigationNetworkFirst.handle(options);
    if (response) return response;
  } catch {
    // The precached shell below is the intentional offline fallback.
  }
  return offlineShell(options);
}, {
  denylist: [/^\/(?:__)/, /\.[a-zA-Z0-9]+$/],
}));

// Prompted updates stay non-disruptive during editing. Once the user accepts an
// update (or stale-chunk recovery requests it), activate the complete new build.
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
  ({ url }) => url.origin === self.location.origin
    && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/attention.') || /^\/(?:icon-|favicon\.|apple-touch-icon|manifest\.)/i.test(url.pathname)),
  new StaleWhileRevalidate({
    cacheName: 'karmyatra-static-assets-v1',
    plugins: [new ExpirationPlugin({ maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 })],
  }),
);
registerRoute(
  ({ url }) => /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i.test(url.href),
  new CacheFirst({
    cacheName: 'google-fonts',
    plugins: [new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 })],
  }),
);
registerRoute(
  ({ url }) => /^https:\/\/identitytoolkit\.googleapis\.com\/.*/i.test(url.href),
  new NetworkOnly(),
);

self.addEventListener('notificationclick', (event) => {
  const data = event.notification?.data || {};
  const route = typeof data.route === 'string' ? data.route : '/';
  const taskId = typeof data.taskId === 'string' && data.taskId ? data.taskId : undefined;
  const target = taskId ? `/tasks?taskId=${encodeURIComponent(taskId)}` : route;
  const safeTarget = target.startsWith('/') && !target.startsWith('//') ? target : '/';
  // With a workspace-bound reminder, pass the target only to a matching signed-in workspace.
  const targetUrl = new URL(data.namespace ? '/' : safeTarget, self.location.origin);
  if (targetUrl.origin !== self.location.origin) return;
  if (data.namespace) {
    targetUrl.searchParams.set('alertNamespace', data.namespace);
    targetUrl.searchParams.set('alertRoute', route);
    if (taskId) targetUrl.searchParams.set('alertTask', taskId);
  }
  event.notification.close();

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      await client.focus();
      client.postMessage({ type: 'karmyatra:notification-open', route, taskId, namespace: data.namespace });
      return;
    }
    await self.clients.openWindow(targetUrl.href);
  })());
});
