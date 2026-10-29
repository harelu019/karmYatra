import { precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { createHandlerBoundToURL } from 'workbox-precaching';
import { CacheFirst, NetworkOnly } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';

// The PWA shell and notification entry points remain usable without a network.
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), {
  denylist: [/^\/(?:__)/, /\.[a-zA-Z0-9]+$/],
}));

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
  const targetUrl = new URL(safeTarget, self.location.origin).href;
  event.notification.close();

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      await client.focus();
      client.postMessage({ type: 'karmyatra:notification-open', route: safeTarget, taskId });
      return;
    }
    await self.clients.openWindow(targetUrl);
  })());
});
