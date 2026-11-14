import { chillAlertId, chillAlertTime } from '@/utils/chillTime';
import type { ActiveChill } from '@/types/chill';
import { localNotificationTimestamp as localTimestamp, planTaskReminders, quietHoursEnd } from '@/utils/taskReminders';
import { taskTargetAlarm } from '@/utils/taskFocusProgress';
import { formatDurationSeconds } from '@/utils/focusTime';
import { createElement, useCallback, useEffect, useRef } from 'react';
import { Wifi, WifiOff } from 'lucide-react';
import { useLocation } from 'wouter';
import { toast } from '@/lib/toast';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useAuth } from '@/context/AuthContext';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useSettings } from '@/context/SettingsContext';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useTasks } from '@/hooks/useTasks';
import { sendAppNotification, listenForNotificationActions } from '@/lib/platform/notifications';
import { replaceWebNotificationAlarms } from '@/lib/platform/notificationAlarms';
import { isDesktopApp } from '@/lib/platform/runtime';
import { focusAudio } from '@/utils/focusSound';
import type { ActiveFocusSession } from '@/types/focus';
import type { LuminaSettings } from '@/types/settings';
import type { SegmentTask } from '@/types/tasks';

type NotificationKind = 'chill' | 'focus' | 'focus-warning' | 'focus-task' | 'flow' | 'task' | 'routine' | 'backup' | 'sync';
type DeliveryState = 'pending' | 'scheduled' | 'delivered' | 'cancelled' | 'snoozed';
type NotificationRoute = '/' | '/focus' | '/focus?tab=break' | '/tasks' | '/schedule' | '/accomplishments' | '/analysis' | '/settings?category=data' | '/settings?category=plugins';

interface PlannedNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  fireAt: number;
  eventAt?: number;
  route: NotificationRoute;
  taskId?: string;
  status: DeliveryState;
  updatedAt: number;
  snoozedUntil?: number;
  delivery?: 'in-app' | 'scheduled' | 'system' | 'desktop' | 'muted' | 'quiet-hours';
  systemNotification?: boolean;
  alarmSound?: boolean;
}

interface NotificationStore {
  version: 1;
  entries: Record<string, PlannedNotification>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const REMINDER_GRACE_MS = 60 * 1000;
const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

function localDateId(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  result.setHours(0, 0, 0, 0);
  return result;
}

function readStore(storageKey: string): NotificationStore {
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) || 'null') as NotificationStore | null;
    if (parsed?.version === 1 && parsed.entries && typeof parsed.entries === 'object') return parsed;
  } catch { /* Fall back to a fresh local reminder ledger. */ }
  return { version: 1, entries: {} };
}

function writeStore(storageKey: string, store: NotificationStore): void {
  try { localStorage.setItem(storageKey, JSON.stringify(store)); }
  catch { console.warn('[notifications] Could not persist the local reminder ledger.'); }
}

/** Serialize browser-tab deliveries so two open tabs cannot emit the same reminder. */
function withNotificationDispatchLock(dispatch: () => void): void {
  const locks = (navigator as Navigator & {
    locks?: { request<T>(name: string, options: { mode: 'exclusive'; ifAvailable: true }, callback: (lock: unknown | null) => T): Promise<T> };
  }).locks;
  if (locks) {
    void locks.request('karmyatra:notification-dispatch', { mode: 'exclusive', ifAvailable: true }, (lock) => {
      if (lock) dispatch();
    }).catch((error) => console.warn('[notifications] Cross-tab notification lock failed.', error));
    return;
  }

  const key = 'karmyatra:notification-dispatch-lock';
  const owner = `${Date.now()}:${Math.random().toString(36).slice(2)}`;
  let claimed = false;
  try {
    const current = JSON.parse(localStorage.getItem(key) || 'null') as { owner?: string; expiresAt?: number } | null;
    if (current?.owner && (current.expiresAt ?? 0) > Date.now()) return;
    localStorage.setItem(key, JSON.stringify({ owner, expiresAt: Date.now() + 5000 }));
    const savedLock = JSON.parse(localStorage.getItem(key) || 'null') as { owner?: string } | null;
    claimed = savedLock?.owner === owner;
  } catch {
    // Storage can be disabled in restrictive browser modes; allow the reminder
    // through instead of turning a storage restriction into a lost alert.
    dispatch();
    return;
  }
  if (!claimed) return;
  try { dispatch(); }
  finally {
    try {
      const latest = JSON.parse(localStorage.getItem(key) || 'null') as { owner?: string } | null;
      if (latest?.owner === owner) localStorage.removeItem(key);
    } catch { /* Expiry releases a lock if storage disappears during delivery. */ }
  }
}

function focusEndTime(session: ActiveFocusSession): number {
  const remainingSeconds = Math.max(0, session.targetDurationSeconds - session.elapsedSeconds);
  return session.lastTickAt + remainingSeconds * 1000;
}

function buildPlan(
  tasks: SegmentTask[] | null,
  session: ActiveFocusSession | null,
  chill: ActiveChill | null,
  settings: LuminaSettings,
  uid: string,
  lastBackupAt: number | null,
  now: number,
  savedEntries: PlannedNotification[] = [],
): PlannedNotification[] {
  const plan: PlannedNotification[] = [];
  const add = (entry: Omit<PlannedNotification, 'status' | 'updatedAt'>) => {
    if (!Number.isFinite(entry.fireAt)) return;
    plan.push({ ...entry, status: 'pending', updatedAt: now });
  };

  const chillAt = chill && chillAlertTime(chill);
  const chillId = chillAlertId(uid, chill);
  if (chill && chillId && chillAt && chillAt >= now - 5 * 60_000) {
    const countdown = chill.mode === 'countdown';
    add({
      id: chillId, kind: 'chill', fireAt: chillAt, eventAt: chillAt,
      title: countdown ? 'Break time is up' : 'Break time reminder',
      body: countdown ? 'Your Break session is complete.' : 'Your Break timer is still running.',
      route: '/focus?tab=break', alarmSound: chill.chime, systemNotification: chill.notification,
    });
  }

  const taskTarget = taskTargetAlarm(session);
  if (taskTarget) add({ id: taskTarget.id, kind: 'focus-task', title: 'Task focus target reached',
    body: `${taskTarget.title} has reached ${formatDurationSeconds(taskTarget.targetSeconds)} of focus in this run. Your timer keeps going until you choose to switch or stop.`,
    fireAt: taskTarget.fireAt, route: '/focus', taskId: taskTarget.taskId });

  if (session?.status === 'running' && session.mode !== 'flow') {
    const endAt = focusEndTime(session);
    const endId = `focus:${session.sessionId}:${session.phase}:${session.startedAt}:end`;
    if (session.phase === 'focus') {
      const longBreak = session.mode === 'pomodoro' && session.round >= settings.pomodoroRoundsBeforeLongBreak;
      const breakMinutes = session.mode === 'ultradian'
        ? settings.ultradianBreakDuration
        : longBreak
          ? settings.pomodoroLongBreakDuration
          : Math.round((session.breakDurationOverrideSeconds ?? settings.pomodoroShortBreakDuration * 60) / 60);
      const blockNumber = (session.completedFocusCycles ?? Math.max(0, session.round - 1)) + 1;
      add({
        id: endId,
        kind: 'focus',
        title: `Focus block ${blockNumber} complete`,
        body: `Your ${breakMinutes}-minute break is ready when you are. Focus time keeps counting until you move on.`,
        fireAt: endAt,
        eventAt: endAt,
        route: '/focus',
      });
    } else {
      add({
        id: endId,
        kind: 'focus',
        title: 'Break complete',
        body: 'Your break is over. Ready to focus again?',
        fireAt: endAt,
        eventAt: endAt,
        route: '/focus',
      });
      if (settings.breakOneMinuteWarning && endAt > now) {
        add({
          id: `focus:${session.sessionId}:${session.phase}:${session.startedAt}:warning`,
          kind: 'focus-warning',
          title: 'One minute left in your break',
          body: 'Take a final breath. Your next focus block is nearly ready.',
          fireAt: endAt - 60_000,
          eventAt: endAt,
          route: '/focus',
        });
      }
    }
  }

  if (session?.status === 'running' && session.mode === 'flow' && settings.flowAlertIntervalMinutes > 0) {
    const intervalSeconds = settings.flowAlertIntervalMinutes * 60;
    const elapsedSeconds = session.elapsedSeconds + Math.max(0, now - session.lastTickAt) / 1000;
    const milestone = Math.floor(elapsedSeconds / intervalSeconds) + 1;
    const milestoneMinutes = milestone * settings.flowAlertIntervalMinutes;
    add({
      id: `flow:${session.sessionId}:${milestone}`,
      kind: 'flow',
      title: `Flow State milestone: ${milestoneMinutes} minutes`,
      body: `You have been focused for ${milestoneMinutes} minutes.`,
      fireAt: session.lastTickAt + Math.max(0, milestone * intervalSeconds - session.elapsedSeconds) * 1000,
      route: '/focus',
    });
  }

  if (tasks) {
    for (const entry of planTaskReminders(tasks, settings, now, savedEntries)) add(entry);
  } else {
    plan.push(...savedEntries.filter(entry => entry.kind === 'task' &&
      (entry.status === 'pending' || entry.status === 'scheduled' || entry.status === 'snoozed')));
  }

  if (settings.routineRemindersEnabled || settings.weeklyReviewEnabled) {
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    for (let offset = 0; offset < 8; offset += 1) {
      const day = addDays(today, offset);
      const dateId = localDateId(day);
      const makeRoutine = (key: string, title: string, body: string, time: string, route: NotificationRoute) => {
        const at = localTimestamp(dateId, time);
        if (at === null || at < now - REMINDER_GRACE_MS) return;
        add({ id: `routine:${key}:${dateId}`, kind: 'routine', title, body, fireAt: at, eventAt: at, route });
      };
      if (settings.routineRemindersEnabled) {
        makeRoutine('start-day', 'A moment to plan your day', 'Choose what matters most, then take it one step at a time.', settings.dailyStartReminderTime, '/');
        makeRoutine('reflection', 'Make space for a short reflection', 'Capture what went well and what you want to carry forward.', settings.dailyReflectionReminderTime, '/');
      }
      if (settings.weeklyReviewEnabled && DAY_NAMES[day.getDay()] === settings.weeklyReviewDay) {
        makeRoutine('weekly-review', 'Time for your weekly review', 'Look back on the week and choose what deserves your attention next.', settings.weeklyReviewTime, '/analysis');
      }
    }
  }

  if (settings.backupReminderEnabled) {
    const lastBackup = lastBackupAt ?? 0;
    const dueAt = lastBackup ? lastBackup + 30 * DAY_MS : 0;
    if (!lastBackup || now >= dueAt) {
      const period = lastBackup
        ? Math.floor((now - dueAt) / (7 * DAY_MS))
        : Math.floor(now / (30 * DAY_MS));
      add({
        id: `backup:${uid}:${period}`,
        kind: 'backup',
        title: 'Consider saving a backup',
        body: 'Your last full backup is due. You can export one from Data & Storage.',
        fireAt: lastBackup ? dueAt + period * 7 * DAY_MS : period * 30 * DAY_MS,
        route: '/settings?category=data',
      });
    }
  }

  return plan;
}

function routeFor(entry: Pick<PlannedNotification, 'route' | 'taskId'>): string {
  if (entry.route === '/focus') return '/focus';
  return entry.taskId ? `/tasks?taskId=${encodeURIComponent(entry.taskId)}` : entry.route;
}

function getBackupAt(uid: string): number | null {
  try {
    const value = Number(localStorage.getItem(`karmyatra:last-full-backup:${uid || 'device'}`));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch { return null; }
}

function sendSystemNotification(entry: PlannedNotification, storeKey: string, priority: 'normal' | 'high'): void {
  void sendAppNotification({
    title: entry.title,
    body: entry.body,
    route: entry.route,
    taskId: entry.taskId,
    id: entry.id,
    priority,
  }).then((sent) => {
    if (sent) return;
    const store = readStore(storeKey);
    const saved = store.entries[entry.id];
    if (saved?.status !== 'delivered' || (saved.delivery !== 'system' && saved.delivery !== 'desktop')) return;
    store.entries[entry.id] = { ...saved, delivery: 'muted', updatedAt: Date.now() };
    writeStore(storeKey, store);
  }).catch((error) => console.warn('[notifications] System notification could not be delivered.', error));
}

export function NotificationScheduler() {
  const { user, isLocalWorkspace } = useAuth();
  const { isOnline, justReconnected } = useOnlineStatus();
  const { settings, loading: settingsLoading } = useSettings();
  const { allTasks, loading: tasksLoading } = useTasks();
  const { activeSession, chill, completedChill, getChillForAlarm } = useFocusTimer();
  const chillForAlarm = chill ?? completedChill;
  const [, setLocation] = useLocation();
  const routeRef = useRef(setLocation);
  const currentRef = useRef({ allTasks, activeSession, chillForAlarm, getChillForAlarm, settings, uid: user?.uid ?? '', loading: settingsLoading, tasksLoading });
  const planSignatureRef = useRef('');
  const nativeRecoveryIdsRef = useRef(new Set<string>());
  const nativeScheduleRetryAtRef = useRef(0);
  const fallbackReconcileTimerRef = useRef<number | null>(null);
  const reconcileRef = useRef<() => void>(() => {});
  const lastFocusDeliveredRef = useRef(false);
  const prevConnectionRef = useRef<{ isOnline: boolean; isLocalWorkspace: boolean } | null>(null);

  routeRef.current = setLocation;
  currentRef.current = { allTasks, activeSession, chillForAlarm, getChillForAlarm, settings, uid: user?.uid ?? '', loading: settingsLoading, tasksLoading };

  useEffect(() => {
    const prev = prevConnectionRef.current;
    prevConnectionRef.current = { isOnline, isLocalWorkspace };
    if (isLocalWorkspace) {
      const shownKey = 'karmyatra:on-device-toast-shown';
      let alreadyShown = false;
      try { alreadyShown = sessionStorage.getItem(shownKey) === '1'; } catch {}
      if (!alreadyShown || (prev && !prev.isLocalWorkspace)) {
        try { sessionStorage.setItem(shownKey, '1'); } catch {}
        toast('On-device workspace', {
          id: 'workspace-connection-status',
          description: 'Stored only on this device. Export backups to keep another copy.',
          icon: createElement(WifiOff, { className: 'h-4 w-4 text-amber-500', 'aria-hidden': true }),
          duration: 5000,
        });
      }
      return;
    }
    if (!isOnline) {
      if (!prev || prev.isOnline || prev.isLocalWorkspace) {
        toast.warning('Offline Mode', {
          id: 'workspace-connection-status',
          description: 'Working offline. Changes will sync when the connection is restored.',
          icon: createElement(WifiOff, { className: 'h-4 w-4 text-amber-500', 'aria-hidden': true }),
          duration: 8000,
        });
      }
      return;
    }
    if ((prev && !prev.isOnline) || justReconnected) {
      toast('Connection restored', {
        id: 'workspace-connection-status',
        description: 'Back online. Your workspace changes will sync automatically.',
        icon: createElement(Wifi, { className: 'h-4 w-4 text-emerald-500', 'aria-hidden': true }),
        duration: 4000,
      });
    }
  }, [isOnline, justReconnected, isLocalWorkspace]);

  const scheduleFallbackReconcile = useCallback((delayMs: number) => {
    if (fallbackReconcileTimerRef.current !== null) {
      window.clearTimeout(fallbackReconcileTimerRef.current);
    }
    fallbackReconcileTimerRef.current = window.setTimeout(() => {
      fallbackReconcileTimerRef.current = null;
      const now = Date.now();
      const { uid } = currentRef.current;
      if (!isDesktopApp()) {
        const storeKey = `karmyatra:notification-schedule:v1:${uid || 'device'}`;
        const store = readStore(storeKey);
        let changed = false;
        for (const [id, entry] of Object.entries(store.entries)) {
          if (entry.status === 'scheduled' && entry.fireAt <= now) {
            store.entries[id] = { ...entry, status: 'pending', delivery: undefined, updatedAt: now };
            changed = true;
          }
        }
        if (changed) writeStore(storeKey, store);
      }
      reconcileRef.current();
    }, Math.max(0, delayMs));
  }, []);

  const navigateTo = useCallback((entry: Pick<PlannedNotification, 'route' | 'taskId'>) => {
    routeRef.current(routeFor(entry));
  }, []);

  const snoozeEntry = useCallback((id: string) => {
    const { uid } = currentRef.current;
    const storeKey = `karmyatra:notification-schedule:v1:${uid || 'device'}`;
    const store = readStore(storeKey);
    const entry = store.entries[id];
    if (!entry) return;
    const snoozedUntil = Date.now() + 5 * 60_000;
    store.entries[id] = { ...entry, status: 'snoozed', fireAt: snoozedUntil, snoozedUntil, updatedAt: Date.now() };
    writeStore(storeKey, store);
    planSignatureRef.current = '';
    reconcileRef.current();
  }, []);

  const deliverDue = useCallback((now = Date.now()) => {
    const current = currentRef.current;
    if (current.loading) return;
    const { uid, settings: currentSettings } = current;
    const storeKey = `karmyatra:notification-schedule:v1:${uid || 'device'}`;
    const dispatch = () => {
      const store = readStore(storeKey);
      let changed = false;
      // A tab can suspend its worker under memory pressure. On the web, overdue
      // scheduled entries are safe to recover here because only the page shows
      // them; the native Tauri queue owns its own delivery and must not be replayed.
      if (!isDesktopApp()) {
        for (const [id, entry] of Object.entries(store.entries)) {
          if (entry.status === 'scheduled' && entry.fireAt <= now) {
            store.entries[id] = { ...entry, status: 'pending', updatedAt: now };
            changed = true;
          }
        }
      }
      for (const entry of Object.values(store.entries)) {
        if ((entry.status !== 'pending' && entry.status !== 'snoozed') || entry.fireAt > now || (current.tasksLoading && entry.kind === 'task')) continue;
        const visible = document.visibilityState === 'visible';
        if (entry.kind === 'chill' && entry.id !== chillAlertId(current.uid, current.getChillForAlarm())) {
          store.entries[entry.id] = { ...entry, status: 'cancelled', updatedAt: now };
          changed = true;
          continue;
        }
        if (entry.kind !== 'chill' && entry.kind !== 'focus' && entry.kind !== 'focus-task' && entry.kind !== 'flow' && currentSettings.notificationsPaused) continue;
        if (currentSettings.quietHoursEnabled && !(visible && (entry.kind === 'chill' || entry.kind === 'focus' || entry.kind === 'focus-task'))) {
          const until = quietHoursEnd(now, currentSettings.quietHoursStart, currentSettings.quietHoursEnd);
          if (until) {
            if (entry.eventAt && entry.eventAt <= until) {
              store.entries[entry.id] = { ...entry, status: 'cancelled', delivery: 'quiet-hours', updatedAt: now };
            } else {
              store.entries[entry.id] = { ...entry, status: 'pending', fireAt: until, updatedAt: now };
              planSignatureRef.current = '';
            }
            changed = true;
            continue;
          }
        }

        let delivery: PlannedNotification['delivery'] = 'in-app';
        if (entry.kind === 'chill') {
          const foreground = visible && document.hasFocus();
          if (entry.alarmSound && currentSettings.soundEnabled && (!isDesktopApp() || foreground || entry.delivery === undefined)) {
            focusAudio.setVolume(currentSettings.soundVolume);
            focusAudio.playChime(currentSettings.chimePreset || 'school_bell', 3);
          }
          if (visible) toast(entry.title, { id: entry.id, description: entry.body, duration: 10000 });
          if (!foreground && entry.systemNotification && currentSettings.notificationsEnabled) {
            delivery = 'system';
            sendSystemNotification(entry, storeKey, 'normal');
          } else if (!visible) delivery = 'muted';
        } else if (entry.kind === 'focus') {
          const focusTarget = entry.id.includes(':focus:');
          if (focusTarget && currentSettings.alertChime && currentSettings.soundEnabled && (!isDesktopApp() || (visible && document.hasFocus()))) {
            focusAudio.setVolume(currentSettings.soundVolume);
            focusAudio.playChime(currentSettings.chimePreset || 'school_bell', 3);
          }
          lastFocusDeliveredRef.current = !visible;
          if (visible) {
            if (focusTarget) toast.warning(entry.title, { id: entry.id, description: entry.body, duration: 12000, action: { label: 'View focus', onClick: () => navigateTo(entry) } });
            else routeRef.current('/focus');
          } else if (currentSettings.notificationsEnabled && !currentSettings.notificationsPaused && currentSettings.alertSystemNotification) {
            delivery = 'system';
            sendSystemNotification(entry, storeKey, 'high');
          } else {
            delivery = 'muted';
          }
        } else if (entry.kind === 'focus-task') {
          const canPlayChime = !isDesktopApp() || (visible && document.hasFocus());
          if (currentSettings.alertChime && currentSettings.soundEnabled && canPlayChime) {
            focusAudio.setVolume(currentSettings.soundVolume);
            focusAudio.playChime(currentSettings.chimePreset || 'school_bell', 3);
          }
          if (visible) toast.warning(entry.title, { id: entry.id, description: entry.body, duration: 12000, action: { label: 'View focus', onClick: () => navigateTo(entry) } });
          else if (currentSettings.notificationsEnabled && !currentSettings.notificationsPaused && currentSettings.alertSystemNotification) { delivery = 'system'; sendSystemNotification(entry, storeKey, 'high'); }
          else delivery = 'muted';
        } else if (entry.kind === 'flow') {
          const canPlayWebChime = !isDesktopApp() || (document.visibilityState === 'visible' && document.hasFocus());
          if (currentSettings.alertChime && currentSettings.soundEnabled && canPlayWebChime) {
            focusAudio.setVolume(currentSettings.soundVolume);
            focusAudio.playChime(currentSettings.chimePreset || 'school_bell', 3);
          }
          if (visible) {
            toast.warning(entry.title);
          } else if (currentSettings.notificationsEnabled && currentSettings.alertSystemNotification) {
            delivery = 'system';
            sendSystemNotification(entry, storeKey, 'high');
          } else {
            delivery = 'muted';
          }
        } else if (entry.kind === 'focus-warning' && !currentSettings.alertSystemNotification) {
          delivery = 'muted';
        } else if (visible && (entry.kind !== 'task' || document.hasFocus() || !currentSettings.notificationsEnabled)) {
          const open = () => navigateTo(entry);
          const snooze = () => snoozeEntry(entry.id);
          toast(entry.title, {
            description: entry.body,
            duration: 9000,
            action: { label: 'Open', onClick: open },
            ...(entry.kind === 'task' ? { cancel: { label: 'Snooze 5m', onClick: snooze } } : {}),
          });
        } else {
          if (!currentSettings.notificationsEnabled) {
            delivery = 'muted';
          } else {
            delivery = 'system';
            sendSystemNotification(entry, storeKey, entry.kind === 'focus-warning' ? 'high' : 'normal');
          }
        }
        store.entries[entry.id] = { ...entry, status: 'delivered', delivery, updatedAt: now };
        changed = true;
      }
      if (changed) writeStore(storeKey, store);
    };
    if (isDesktopApp()) dispatch();
    else withNotificationDispatchLock(dispatch);
  }, [navigateTo, snoozeEntry]);

  const reconcileAndDeliver = useCallback(() => {
    const current = currentRef.current;
    if (current.loading) return;
    const now = Date.now();
    const lastBackupAt = getBackupAt(current.uid);
    const plan = buildPlan(current.tasksLoading ? null : current.allTasks, current.activeSession, current.chillForAlarm, current.settings, current.uid, lastBackupAt, now,
      Object.values(readStore(`karmyatra:notification-schedule:v1:${current.uid || 'device'}`).entries));
    const signature = JSON.stringify({
      uid: current.uid,
      plan: plan.map(({ id, fireAt, title, body, route, taskId, alarmSound, systemNotification }) => [id, fireAt, title, body, route, taskId, alarmSound, systemNotification]),
      preferences: [current.settings.notificationsEnabled, current.settings.notificationsPaused,
        current.settings.alertSystemNotification, current.settings.quietHoursEnabled,
        current.settings.quietHoursStart, current.settings.quietHoursEnd,
        current.settings.alertChime, current.settings.soundEnabled,
        current.settings.chimePreset, current.settings.soundVolume],
    });
    const storeKey = `karmyatra:notification-schedule:v1:${current.uid || 'device'}`;
    if (signature !== planSignatureRef.current && now >= nativeScheduleRetryAtRef.current) {
      planSignatureRef.current = signature;
      const store = readStore(storeKey);
      const desired = new Map(plan.map((entry) => [entry.id, entry]));
      for (const [id, entry] of desired) {
        const existing = store.entries[id];
        if (existing?.status === 'delivered') {
          store.entries[id] = { ...entry, status: 'delivered', delivery: existing.delivery, updatedAt: existing.updatedAt };
        } else if (entry.kind === 'chill' && existing?.status === 'scheduled' && existing.fireAt <= now) {
          store.entries[id] = existing;
        } else if (existing?.status === 'snoozed' && existing.fireAt > now) {
          store.entries[id] = { ...entry, status: 'snoozed', fireAt: existing.fireAt, updatedAt: existing.updatedAt };
        } else if (existing?.status === 'pending' && existing.fireAt > entry.fireAt) {
          store.entries[id] = { ...entry, status: 'pending', fireAt: existing.fireAt, updatedAt: existing.updatedAt };
        } else {
          store.entries[id] = { ...entry, status: 'pending', updatedAt: existing?.updatedAt ?? now };
        }
      }
      for (const entry of Object.values(store.entries)) {
        if (entry.status === 'pending' || entry.status === 'scheduled' || entry.status === 'snoozed') {
          if (!desired.has(entry.id) && entry.kind !== 'sync') {
            store.entries[entry.id] = { ...entry, status: 'cancelled', updatedAt: now };
          }
        }
      }

      const futureEntries: PlannedNotification[] = [];
      for (const entry of plan) {
        const saved = store.entries[entry.id];
        if (!saved || saved.status === 'delivered' || saved.status === 'cancelled') continue;
        let fireAt = saved.status === 'snoozed' || saved.fireAt > entry.fireAt ? saved.fireAt : entry.fireAt;
        if (fireAt <= now && !(isDesktopApp() && entry.kind === 'chill' && saved.status === 'scheduled')) continue;
        if (isDesktopApp() && current.settings.quietHoursEnabled) {
          const quietUntil = quietHoursEnd(fireAt, current.settings.quietHoursStart, current.settings.quietHoursEnd);
          if (quietUntil) {
            if (entry.eventAt && entry.eventAt <= quietUntil) continue;
            fireAt = quietUntil;
          }
        }
        let canSchedule = true;
        let systemNotification = true;
        let alarmSound = false;
        if (isDesktopApp()) {
          const notificationMasterEnabled = current.settings.notificationsEnabled;
          if (entry.kind === 'chill') {
            systemNotification = Boolean(entry.systemNotification) && notificationMasterEnabled;
            alarmSound = Boolean(entry.alarmSound) && current.settings.soundEnabled;
            canSchedule = systemNotification || alarmSound;
          } else if (entry.kind === 'focus' || entry.kind === 'focus-task' || entry.kind === 'focus-warning' || entry.kind === 'flow') {
            systemNotification = notificationMasterEnabled
              && current.settings.alertSystemNotification
              && (entry.kind === 'flow' || !current.settings.notificationsPaused);
            alarmSound = (entry.kind === 'focus' || entry.kind === 'focus-task' || entry.kind === 'flow')
              && current.settings.alertChime
              && current.settings.soundEnabled;
            // Focus chimes are independent of OS banners, so keep the native
            // deadline even when the user has disabled notification banners.
            canSchedule = systemNotification || alarmSound;
          } else {
            systemNotification = notificationMasterEnabled && !current.settings.notificationsPaused;
            canSchedule = systemNotification;
          }
        }
        if (canSchedule) futureEntries.push({ ...entry, fireAt, systemNotification, alarmSound });
      }
      const scheduledIds = new Set(futureEntries.map((entry) => entry.id));
      for (const entry of plan) {
        const saved = store.entries[entry.id];
        if (!saved || saved.status === 'delivered' || saved.status === 'cancelled') continue;
        if (scheduledIds.has(entry.id)) {
          const scheduled = futureEntries.find((candidate) => candidate.id === entry.id)!;
          store.entries[entry.id] = { ...saved, status: 'scheduled', fireAt: scheduled.fireAt, delivery: 'scheduled', updatedAt: saved.updatedAt };
        } else if (saved.status === 'scheduled' && !(entry.kind === 'chill' && isDesktopApp() && saved.fireAt <= now)) {
          store.entries[entry.id] = { ...saved, status: 'pending', delivery: undefined, updatedAt: now };
        }
      }
      for (const [id, entry] of Object.entries(store.entries)) {
        if (now - entry.updatedAt > 90 * DAY_MS && (entry.status === 'delivered' || entry.status === 'cancelled')) delete store.entries[id];
      }
      writeStore(storeKey, store);

      const alarms = futureEntries.map((entry) => ({ id: entry.id, fireAt: entry.fireAt }));
      if (isDesktopApp()) {
        void invoke('replace_scheduled_notifications', {
          alarms: futureEntries.map((entry) => ({
            id: entry.id,
            title: entry.title,
            body: entry.body,
            fireAt: entry.fireAt,
            route: entry.route,
            taskId: entry.taskId ?? '',
            highPriority: entry.kind === 'focus' || entry.kind === 'focus-task' || entry.kind === 'focus-warning' || entry.kind === 'flow',
            systemNotification: entry.systemNotification ?? true,
            alarmSound: entry.alarmSound ?? (current.settings.alertChime && current.settings.soundEnabled && (entry.kind === 'focus' || entry.kind === 'focus-task' || entry.kind === 'flow')),
            chimePreset: current.settings.chimePreset,
            soundVolume: current.settings.soundVolume / 100,
          })),
        }).catch((error: unknown) => {
          console.warn('[notifications] Native alarm scheduling is unavailable; falling back to the app clock.', error);
          planSignatureRef.current = '';
          nativeScheduleRetryAtRef.current = Date.now() + 5000;
          const fallbackStore = readStore(storeKey);
          for (const entry of futureEntries) {
            const saved = fallbackStore.entries[entry.id];
            if (saved?.status === 'scheduled') {
              fallbackStore.entries[entry.id] = { ...saved, status: 'pending', delivery: undefined, updatedAt: Date.now() };
            }
          }
          writeStore(storeKey, fallbackStore);
        });
      }
    }
    if (isDesktopApp()) {
      // Native deadlines can fire before the async Tauri event listener is
      // ready (for example on startup). Re-claim overdue entries so a fired
      // notification can replay its completion event, or fall back to JS if
      // the native queue no longer owns it.
      const store = readStore(storeKey);
      for (const entry of Object.values(store.entries)) {
        if (entry.status !== 'scheduled' || entry.fireAt > now || nativeRecoveryIdsRef.current.has(entry.id)) continue;
        nativeRecoveryIdsRef.current.add(entry.id);
        const fallback = () => {
          const latest = readStore(storeKey);
          if (latest.entries[entry.id]?.status === 'scheduled') {
            latest.entries[entry.id] = { ...latest.entries[entry.id], status: 'pending', delivery: undefined, updatedAt: Date.now() };
            writeStore(storeKey, latest);
            deliverDue(Date.now());
          }
        };
        void invoke<boolean>('fire_scheduled_notification', { id: entry.id })
          .then((handled) => { if (!handled) fallback(); })
          .catch((error: unknown) => {
            console.warn('[notifications] Recovering an overdue native alarm in the app scheduler.', error);
            fallback();
          })
          .finally(() => nativeRecoveryIdsRef.current.delete(entry.id));
      }
    }
    deliverDue(now);
    const latestStore = readStore(storeKey);
    const nextScheduledAt = Object.values(latestStore.entries)
      .filter((entry) => entry.status === 'scheduled')
      .reduce<number | null>((next, entry) => next === null || entry.fireAt < next ? entry.fireAt : next, null);
    if (!isDesktopApp()) {
      const alarms = Object.values(latestStore.entries)
        .filter((entry) => entry.status === 'scheduled')
        .map((entry) => ({ id: entry.id, fireAt: entry.fireAt }));
      const workerOwnsAlarms = replaceWebNotificationAlarms(alarms);
      if (nextScheduledAt === null) {
        if (fallbackReconcileTimerRef.current !== null) {
          window.clearTimeout(fallbackReconcileTimerRef.current);
          fallbackReconcileTimerRef.current = null;
        }
      } else {
        // Keep a one-shot watchdog even when the worker accepted the alarms.
        // Workers can fail asynchronously or be suspended after postMessage.
        scheduleFallbackReconcile(Math.max(0, nextScheduledAt - now + (workerOwnsAlarms ? 1000 : 0)));
      }
    } else if (nextScheduledAt !== null) {
      // Native alarms are primary. A one-shot foreground check recovers alarms
      // if the native event is delayed or lost while the app remains open.
      scheduleFallbackReconcile(Math.max(1000, nextScheduledAt - now + 1000));
    } else if (nativeScheduleRetryAtRef.current > now) {
      scheduleFallbackReconcile(nativeScheduleRetryAtRef.current - now);
    } else if (fallbackReconcileTimerRef.current !== null) {
      window.clearTimeout(fallbackReconcileTimerRef.current);
      fallbackReconcileTimerRef.current = null;
    }
  }, [deliverDue, scheduleFallbackReconcile]);

  reconcileRef.current = reconcileAndDeliver;

  useEffect(() => {
    reconcileAndDeliver();
  }, [allTasks, activeSession, chillForAlarm, settings, settingsLoading, tasksLoading, user?.uid, reconcileAndDeliver]);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ route?: string; taskId?: string }>).detail;
      if (detail?.taskId) routeRef.current(`/tasks?taskId=${encodeURIComponent(detail.taskId)}`);
      else if (detail?.route) routeRef.current(detail.route);
    };
    const onNativeAction = listenForNotificationActions((route, taskId) => {
      if (taskId) routeRef.current(`/tasks?taskId=${encodeURIComponent(taskId)}`);
      else if (route) routeRef.current(route);
    });
    const onSyncAttention = (event: Event) => {
      if (!currentRef.current.settings.syncAttentionNotifications || !currentRef.current.settings.notificationsEnabled || currentRef.current.settings.notificationsPaused) return;
      const detail = (event as CustomEvent<{ needsReconnect?: boolean }>).detail;
      const now = Date.now();
      const dateId = localDateId(new Date(now));
      const title = detail?.needsReconnect ? 'Google Calendar needs reconnecting' : 'Google Calendar sync needs attention';
      const body = detail?.needsReconnect
        ? 'Reconnect Google Calendar in Settings → Plugins to resume updates.'
        : 'Open Settings → Plugins to review the calendar sync and retry.';
      const entry: PlannedNotification = {
        id: `sync:${dateId}:${detail?.needsReconnect ? 'reconnect' : 'error'}`,
        kind: 'sync', title, body, fireAt: now, route: '/settings?category=plugins', status: 'pending', updatedAt: now,
      };
      const { uid } = currentRef.current;
      const storeKey = `karmyatra:notification-schedule:v1:${uid || 'device'}`;
      const store = readStore(storeKey);
      if (store.entries[entry.id]?.status === 'delivered') return;
      store.entries[entry.id] = entry;
      writeStore(storeKey, store);
      deliverDue(now);
    };
    const onFocusPhaseComplete = (event: Event) => {
      const detail = (event as CustomEvent<{
        sessionId?: string;
        phase?: string;
        startedAt?: number;
        round?: number;
        completedFocusCycles?: number;
        nextPhase?: string;
        nextTargetSeconds?: number;
        autoAdvance?: boolean;
      }>).detail;
      if (!detail?.sessionId || !detail.phase || !Number.isFinite(detail.startedAt)) return;
      const now = Date.now();
      const uid = currentRef.current.uid;
      const storeKey = `karmyatra:notification-schedule:v1:${uid || 'device'}`;
      const id = `focus:${detail.sessionId}:${detail.phase}:${detail.startedAt}:end`;
      const isFocus = detail.phase === 'focus';
      const breakMinutes = Math.max(1, Math.round((detail.nextTargetSeconds ?? 300) / 60));
      const blockNumber = (detail.completedFocusCycles ?? Math.max(0, (detail.round ?? 1) - 1)) + (isFocus ? 1 : 0);
      const entry: PlannedNotification = {
        id,
        kind: 'focus',
        title: isFocus ? `Focus block ${Math.max(1, blockNumber)} complete` : 'Break complete',
        body: isFocus
          ? detail.autoAdvance ? `Your ${breakMinutes}-minute break starts now.` : `Your ${breakMinutes}-minute break is ready when you are.`
          : 'Your break is over. Ready to focus again?',
        fireAt: now,
        eventAt: now,
        route: '/focus',
        status: 'pending',
        updatedAt: now,
      };
      const store = readStore(storeKey);
      if (store.entries[id]?.status === 'delivered') return;
      // Ask the native queue to own a scheduled phase alert. This also closes
      // the boundary race between the timer tick and the native deadline worker.
      if (isDesktopApp() && store.entries[id]?.status === 'scheduled') {
        const deliverFallback = () => {
          const latest = readStore(storeKey);
          if (latest.entries[id]?.status !== 'scheduled') return;
          latest.entries[id] = { ...entry, status: 'pending', updatedAt: Date.now() };
          writeStore(storeKey, latest);
          deliverDue(Date.now());
        };
        void invoke<boolean>('fire_scheduled_notification', { id }).then((handled) => {
          if (!handled) deliverFallback();
        }).catch((error: unknown) => {
          console.warn('[notifications] Native focus alarm handoff failed.', error);
          deliverFallback();
        });
        return;
      }
      store.entries[id] = entry;
      writeStore(storeKey, store);
      deliverDue(now);
    };
    const onFocusFlowMilestone = (event: Event) => {
      const detail = (event as CustomEvent<{ sessionId?: string; milestone?: number; minutes?: number }>).detail;
      if (!detail?.sessionId || !Number.isFinite(detail.milestone)) return;
      const id = `flow:${detail.sessionId}:${detail.milestone}`;
      const now = Date.now();
      const storeKey = `karmyatra:notification-schedule:v1:${currentRef.current.uid || 'device'}`;
      const store = readStore(storeKey);
      const existing = store.entries[id];
      if (existing?.status === 'delivered') return;
      const minutes = detail.minutes ?? currentRef.current.settings.flowAlertIntervalMinutes * (detail.milestone ?? 1);
      const entry: PlannedNotification = {
        id,
        kind: 'flow',
        title: `Flow State milestone: ${minutes} minutes`,
        body: `You have been focused for ${minutes} minutes.`,
        fireAt: now,
        route: '/focus',
        status: 'pending',
        updatedAt: now,
      };
      if (isDesktopApp() && existing?.status === 'scheduled') {
        const deliverFallback = () => {
          const latest = readStore(storeKey);
          if (latest.entries[id]?.status !== 'scheduled') return;
          latest.entries[id] = entry;
          writeStore(storeKey, latest);
          deliverDue(Date.now());
        };
        void invoke<boolean>('fire_scheduled_notification', { id }).then((handled) => {
          if (!handled) deliverFallback();
        }).catch((error: unknown) => {
          console.warn('[notifications] Native Flow State alarm handoff failed.', error);
          deliverFallback();
        });
        return;
      }
      if (existing?.status === 'scheduled') return;
      store.entries[id] = entry;
      writeStore(storeKey, store);
      deliverDue(now);
    };
    const onSyncRecovered = () => {
      const { uid } = currentRef.current;
      const storeKey = `karmyatra:notification-schedule:v1:${uid || 'device'}`;
      const store = readStore(storeKey);
      let changed = false;
      for (const entry of Object.values(store.entries)) {
        if (entry.kind === 'sync' && (entry.status === 'pending' || entry.status === 'scheduled' || entry.status === 'snoozed')) {
          store.entries[entry.id] = { ...entry, status: 'cancelled', updatedAt: Date.now() };
          changed = true;
        }
      }
      if (changed) {
        writeStore(storeKey, store);
        planSignatureRef.current = '';
        reconcileAndDeliver();
      }
    };
    const onBackupSaved = () => {
      planSignatureRef.current = '';
      reconcileAndDeliver();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && lastFocusDeliveredRef.current) {
        lastFocusDeliveredRef.current = false;
        if (currentRef.current.activeSession?.phase !== 'focus') routeRef.current('/focus');
      }
      reconcileAndDeliver();
    };
    const onWebAlarmDue = (event: Event) => {
      if (isDesktopApp()) return;
      const ids = (event as CustomEvent<{ ids?: string[] }>).detail?.ids;
      if (!Array.isArray(ids)) return;
      const { uid } = currentRef.current;
      const storeKey = `karmyatra:notification-schedule:v1:${uid || 'device'}`;
      const store = readStore(storeKey);
      const now = Date.now();
      let changed = false;
      for (const id of ids) {
        const entry = store.entries[id];
        if (entry?.status !== 'scheduled') continue;
        store.entries[id] = { ...entry, status: 'pending', updatedAt: now };
        changed = true;
      }
      if (changed) writeStore(storeKey, store);
      deliverDue(now);
    };
    const onNativeAlarmDue = (event: Event) => {
      if (!isDesktopApp()) return;
      const detail = (event as CustomEvent<{ id?: string; delivered?: boolean; chimePlayed?: boolean }>).detail;
      if (!detail?.id) return;
      const { uid } = currentRef.current;
      const storeKey = `karmyatra:notification-schedule:v1:${uid || 'device'}`;
      const store = readStore(storeKey);
      const entry = store.entries[detail.id];
      if (entry?.status !== 'scheduled') return;
      const now = Date.now();
      const nativeChillChime = entry.kind === 'chill' && detail.chimePlayed;
      store.entries[detail.id] = detail.delivered || nativeChillChime
        ? { ...entry, status: 'delivered', delivery: 'system', updatedAt: now }
        : { ...entry, status: 'pending', delivery: undefined, updatedAt: now };
      writeStore(storeKey, store);
      if (detail.delivered && entry.kind === 'focus-task' && document.visibilityState === 'visible') {
        toast.warning(entry.title, { id: entry.id, description: entry.body, duration: 12000, action: { label: 'View focus', onClick: () => routeRef.current('/focus') } });
      }
      if (!detail.delivered && !nativeChillChime) deliverDue(now);
    };
    window.addEventListener('karmyatra:notification-open', onOpen);
    window.addEventListener('karmyatra:sync-attention', onSyncAttention);
    window.addEventListener('karmyatra:sync-recovered', onSyncRecovered);
    window.addEventListener('karmyatra:focus-phase-complete', onFocusPhaseComplete);
    window.addEventListener('karmyatra:focus-flow-milestone', onFocusFlowMilestone);
    window.addEventListener('karmyatra:backup-saved', onBackupSaved);
    window.addEventListener('karmyatra:alarms-due', onWebAlarmDue);
    document.addEventListener('visibilitychange', onVisibility);
    let nativeAlarmUnlisten: (() => void) | undefined;
    let disposed = false;
    if (isDesktopApp()) {
      void listen<{ id?: string; delivered?: boolean; chimePlayed?: boolean }>('desktop:notification-fired', (event) => {
        onNativeAlarmDue(new CustomEvent('desktop:notification-fired', { detail: event.payload }));
      }).then((stop) => {
        nativeAlarmUnlisten = stop;
        if (disposed) stop();
      }).catch((error: unknown) => console.warn('[notifications] Native alarm events are unavailable.', error));
    }
    return () => {
      if (fallbackReconcileTimerRef.current !== null) {
        window.clearTimeout(fallbackReconcileTimerRef.current);
        fallbackReconcileTimerRef.current = null;
      }
      window.removeEventListener('karmyatra:notification-open', onOpen);
      window.removeEventListener('karmyatra:sync-attention', onSyncAttention);
      window.removeEventListener('karmyatra:sync-recovered', onSyncRecovered);
      window.removeEventListener('karmyatra:focus-phase-complete', onFocusPhaseComplete);
      window.removeEventListener('karmyatra:focus-flow-milestone', onFocusFlowMilestone);
      window.removeEventListener('karmyatra:backup-saved', onBackupSaved);
      window.removeEventListener('karmyatra:alarms-due', onWebAlarmDue);
      document.removeEventListener('visibilitychange', onVisibility);
      disposed = true;
      nativeAlarmUnlisten?.();
      onNativeAction();
    };
  }, [deliverDue, reconcileAndDeliver]);

  return null;
}
