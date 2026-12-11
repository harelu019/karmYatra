import { useSyncExternalStore } from 'react';
import { isDesktopApp } from '@/lib/platform/runtime';
import type { AlertExecutor, AlertRow } from './model';
import type { AlertCategory } from './policy';

interface AlertCenterState {
  rows: AlertRow[];
  arming: boolean;
  error: string | null;
  remoteStale: boolean;
}
interface AlertController {
  namespace: string;
  executor: AlertExecutor;
  test(category: AlertCategory, delaySeconds: number): {id: string; cancel(): void};
  retry(): void;
}
const empty: AlertCenterState = { rows: [], arming: false, error: null, remoteStale: false };
let state = empty;
let controller: AlertController | null = null;
const subscribers = new Set<() => void>();
const subscribe = (callback: () => void) => {
  subscribers.add(callback);
  return () => { subscribers.delete(callback); };
};
export function publishAlertState(change: Partial<AlertCenterState>) {
  if ((Object.keys(change) as (keyof AlertCenterState)[]).every(key => state[key] === change[key])) return;
  state = { ...state, ...change };
  subscribers.forEach(fn => fn());
}
export function attachAlertController(owner: AlertController) {
  controller = owner;
  publishAlertState(empty);
  return () => {
    if (controller === owner) {
      controller = null;
      publishAlertState(empty);
    }
  };
}
export function useAlertCenter() {
  return useSyncExternalStore(subscribe, () => state, () => empty);
}
export function runAlertTest(category: AlertCategory = 'focus', delaySeconds = 0) {
  if (!controller) throw new Error('Open a workspace to test its alerts.');
  return controller.test(category, delaySeconds);
}
export function retryAlertService() { controller?.retry(); }
export function acknowledgeAlert(id: string) { return controller?.executor.acknowledge(id); }
export function snoozeAlert(id: string, minutes: number) { return controller?.executor.snooze(id, minutes); }
export async function revokeWorkspaceAlerts(namespace: string) {
  const owner = controller;
  if (owner?.namespace === namespace) {
    await owner.executor.revoke();
    owner.executor.dispose();
    if (controller === owner) { controller = null; publishAlertState(empty); }
  } else if (isDesktopApp()) {
    await (await import('./nativeExecutor')).revokeNativeWorkspace(namespace);
  } else {
    await (await import('./web/executor')).revokeWebWorkspace(namespace);
  }
}
