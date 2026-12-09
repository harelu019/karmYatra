interface NotificationTargetData {
  route?: unknown;
  taskId?: unknown;
  namespace?: unknown;
}

interface NotificationWindow {
  url: string;
  focus(): Promise<unknown>;
  postMessage(message: unknown): void;
}

export interface NotificationClients {
  matchAll(options: { type: 'window'; includeUncontrolled: true }): Promise<readonly NotificationWindow[]>;
  openWindow(url: string): Promise<unknown>;
}

export function alertRoute(route: string, taskId?: string): string | null {
  if (typeof route !== 'string' || /[\u0000-\u001f\u007f]/.test(route) ||
    !/^\/(?:$|focus(?:\?tab=break)?$|tasks$|schedule(?:\?[^#\\]*)?$|analysis$|settings\?category=(?:appearance|dayRhythm|focusSound|tasksPlanner|notifications|controlsIntegrations|accountData|data|plugins|notificationsSound)$)/.test(route)) {
    return null;
  }
  return typeof taskId === 'string' && taskId && route === '/tasks' ? `/tasks?taskId=${encodeURIComponent(taskId)}` : route;
}

/** Route a system notification through the account fence, even from a cold PWA. */
export async function openNotificationTarget(origin: string, clients: NotificationClients, data: NotificationTargetData = {}) {
  const candidate = typeof data.route === 'string' ? data.route : '/';
  const taskId = candidate === '/tasks' && typeof data.taskId === 'string' ? data.taskId : undefined;
  const route = alertRoute(candidate) ?? '/';
  const namespace = typeof data.namespace === 'string' && data.namespace ? data.namespace : undefined;
  const destination = new URL(namespace ? '/' : alertRoute(route, taskId) ?? '/', origin);
  if (namespace) {
    destination.searchParams.set('alertNamespace', namespace);
    destination.searchParams.set('alertRoute', route);
    if (taskId) destination.searchParams.set('alertTask', taskId);
  }
  const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true }).catch(() => []);
  for (const client of windows) {
    if (new URL(client.url).origin !== origin) continue;
    try {
      await client.focus();
      client.postMessage({ type: 'karmyatra:notification-open', route, taskId, namespace });
      return;
    } catch {
      // During application shutdown a client may disappear after matchAll.
    }
  }
  await clients.openWindow(destination.href);
}
