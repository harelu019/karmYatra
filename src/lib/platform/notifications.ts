import type { AppNotificationPermission } from '@/utils/taskReminders';
import { isDesktopApp } from "./runtime";
import { getTauriNotificationBridge } from "./tauriGlobals";

export interface AppNotificationOptions {
  title: string;
  body: string;
  route?: string;
  taskId?: string;
  id?: string;
  namespace?: string;
  priority?: 'normal' | 'high';
}

export async function getAppNotificationPermission(): Promise<AppNotificationPermission> {
  try {
    if (isDesktopApp()) {
      const api = getTauriNotificationBridge();
      if (typeof api?.isPermissionGranted !== 'function') return 'unsupported';
      return await api.isPermissionGranted() ? 'granted' : 'default';
    }
    return 'Notification' in window ? Notification.permission : 'unsupported';
  } catch { return 'unsupported'; }
}

export async function requestAppNotificationPermission(): Promise<boolean> {
  if (isDesktopApp()) {
    const notification = getTauriNotificationBridge();
    if (!notification || typeof notification.isPermissionGranted !== 'function' || typeof notification.requestPermission !== 'function') return false;
    if (await notification.isPermissionGranted()) return true;
    return (await notification.requestPermission()) === "granted";
  }
  if (!("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  return (await Notification.requestPermission()) === "granted";
}

/** Kept as an alias for existing focus controls and integrations. */
export const requestFocusNotificationPermission = requestAppNotificationPermission;

export async function sendAppNotification(options: AppNotificationOptions): Promise<boolean> {
  try {
    if (isDesktopApp()) {
      const notification = getTauriNotificationBridge();
      if (!notification || typeof notification.sendNotification !== 'function' || typeof notification.isPermissionGranted !== 'function') return false;
      // Ask only from a user gesture (settings or starting a focus session),
      // never while dispatching a background reminder.
      if (!(await notification.isPermissionGranted())) return false;
      await notification.sendNotification({
        title: options.title,
        body: options.body,
        extra: { route: options.route ?? '', taskId: options.taskId ?? '', id: options.id ?? '', namespace: options.namespace ?? '' },
      });
      return true;
    }
    if ("Notification" in window && Notification.permission === "granted") {
      const data = { route: options.route ?? '', taskId: options.taskId ?? '', id: options.id ?? '', namespace: options.namespace ?? '' };
      const tag = options.id ? `karmyatra-${options.id}` : options.taskId ? `karmyatra-task-${options.taskId}` : undefined;
      const notificationOptions = {
        body: options.body,
        icon: "/favicon.ico",
        badge: "/icon-96.png",
        data,
        tag,
        requireInteraction: options.priority === 'high',
        silent: true,
      } satisfies NotificationOptions;

      // Installed PWAs and mobile browsers expect notifications to be shown by
      // their service worker. Keep the page API as a compatibility fallback.
      if ('serviceWorker' in navigator) {
        try {
          const registration = await navigator.serviceWorker.getRegistration();
          if (registration?.active) {
            if (registration.showNotification) {
              await registration.showNotification(options.title, notificationOptions);
              return true;
            }
          }
        } catch (error) {
          console.warn('[notifications] Service worker notification failed; trying the page API.', error);
        }
      }

      const notification = new Notification(options.title, notificationOptions);
      notification.onclick = () => {
        window.focus();
        window.dispatchEvent(new CustomEvent('karmyatra:notification-open', { detail: data }));
        notification.close();
      };
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function listenForNotificationActions(onOpen: (route?: string, taskId?: string, namespace?: string) => void): () => void {
  let unlisten: (() => void) | undefined;
  let disposed = false;
  const api = getTauriNotificationBridge();
  if (!isDesktopApp() || typeof api?.onAction !== 'function') return () => {};
  try {
    void api.onAction((event) => {
      if (event.actionId !== 'tap') return;
      const extra = event.notification?.extra;
      const route = typeof extra?.route === 'string' ? extra.route : undefined;
      const taskId = typeof extra?.taskId === 'string' && extra.taskId ? extra.taskId : undefined;
      if (route || taskId) onOpen(route, taskId, typeof extra?.namespace === 'string' ? extra.namespace : undefined);
    }).then((stop) => {
      unlisten = () => { void stop.remove().catch(error => console.warn('[notifications] Listener removal failed', error)); };
      if (disposed) unlisten();
    }).catch((error) => console.warn('[notifications] Could not subscribe to notification clicks', error));
  } catch (error) {
    console.warn('[notifications] Could not subscribe to notification clicks', error);
  }
  return () => {
    disposed = true;
    unlisten?.();
  };
}
