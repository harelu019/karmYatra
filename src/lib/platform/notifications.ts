import { isDesktopApp } from "./runtime";

export interface AppNotificationOptions {
  title: string;
  body: string;
  route?: string;
  taskId?: string;
}

export async function requestFocusNotificationPermission(): Promise<boolean> {
  if (isDesktopApp()) {
    const notification = window.__TAURI__?.notification;
    if (!notification) return false;
    if (await notification.isPermissionGranted()) return true;
    return (await notification.requestPermission()) === "granted";
  }
  if (!("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  return (await Notification.requestPermission()) === "granted";
}

export async function sendAppNotification(options: AppNotificationOptions): Promise<boolean> {
  try {
    if (isDesktopApp()) {
      const notification = window.__TAURI__?.notification;
      if (!notification) return false;
      if (!(await requestFocusNotificationPermission())) return false;
      notification.sendNotification({
        title: options.title,
        body: options.body,
        extra: { route: options.route ?? '', taskId: options.taskId ?? '' },
      });
      return true;
    }
    if ("Notification" in window && Notification.permission === "granted") {
      const notification = new Notification(options.title, {
        body: options.body,
        icon: "/favicon.ico",
        data: { route: options.route ?? '', taskId: options.taskId ?? '' },
        tag: options.taskId ? `karmyatra-task-${options.taskId}` : undefined,
      });
      notification.onclick = () => {
        window.focus();
        window.dispatchEvent(new CustomEvent('karmyatra:notification-open', { detail: notification.data }));
        notification.close();
      };
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function listenForNotificationActions(onOpen: (route?: string, taskId?: string) => void): () => void {
  let unlisten: (() => void) | undefined;
  let disposed = false;
  const api = window.__TAURI__?.notification;
  if (!isDesktopApp() || !api?.onAction) return () => {};
  void api.onAction((event) => {
    if (event.actionId !== 'tap') return;
    const extra = event.notification?.extra;
    const route = typeof extra?.route === 'string' ? extra.route : undefined;
    const taskId = typeof extra?.taskId === 'string' && extra.taskId ? extra.taskId : undefined;
    if (route || taskId) onOpen(route, taskId);
  }).then((stop) => {
    unlisten = stop;
    if (disposed) stop();
  }).catch((error) => console.warn('[notifications] Could not subscribe to notification clicks', error));
  return () => {
    disposed = true;
    unlisten?.();
  };
}
