// Single typed boundary for optional Tauri global plugin APIs that do not yet have
// installed npm packages (@tauri-apps/plugin-notification and @tauri-apps/plugin-opener).
// Migrating those two plugins to ES module imports completes removal of withGlobalTauri.

export type TauriNotificationBridge = NonNullable<NonNullable<typeof window.__TAURI__>['notification']>;
export type TauriOpenerBridge = NonNullable<NonNullable<typeof window.__TAURI__>['opener']>;

export function getTauriNotificationBridge(): TauriNotificationBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.__TAURI__?.notification;
}

export function getTauriOpenerBridge(): TauriOpenerBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.__TAURI__?.opener;
}
