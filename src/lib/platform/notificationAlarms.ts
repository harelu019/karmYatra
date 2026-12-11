export interface NotificationAlarm {
  id: string;
  fireAt: number;
}

let alarmWorker: Worker | null = null;
let workerUnavailable = false;

/** Replaces the web runtime's local alarms; they work offline while this app runtime is open. */
export function replaceWebNotificationAlarms(alarms: NotificationAlarm[]): boolean {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return false;
  if (alarms.length === 0) {
    alarmWorker?.terminate();
    alarmWorker = null;
    return true;
  }
  if (workerUnavailable) return false;
  try {
    alarmWorker ??= new Worker(new URL('./notificationAlarm.worker.ts', import.meta.url), { type: 'module' });
    alarmWorker.onerror = () => {
      workerUnavailable = true;
      alarmWorker?.terminate();
      alarmWorker = null;
      // The scheduler's one-shot watchdog owns recovery of accepted alarms.
      console.warn('[notifications] Alarm worker stopped; the app clock will recover pending reminders.');
    };
    alarmWorker.onmessage = (event: MessageEvent<{ type?: string; ids?: string[] }>) => {
      if (event.data?.type !== 'due' || !Array.isArray(event.data.ids)) return;
      window.dispatchEvent(new CustomEvent('karmyatra:alarms-due', { detail: { ids: event.data.ids } }));
    };
    alarmWorker.postMessage({ type: 'replace', alarms });
    return true;
  } catch (error) {
    workerUnavailable = true;
    alarmWorker?.terminate();
    alarmWorker = null;
    console.warn('[notifications] Background alarm worker is unavailable; using the foreground clock.', error);
    return false;
  }
}
