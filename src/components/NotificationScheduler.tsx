import { useCallback, useEffect, useRef } from 'react';
import { useLocation } from 'wouter';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useTasks } from '@/hooks/useTasks';
import { sendAppNotification, listenForNotificationActions } from '@/lib/platform/notifications';
import type { ActiveFocusSession } from '@/types/focus';
import type { LuminaSettings } from '@/types/settings';
import type { SegmentTask } from '@/types/tasks';

type NotificationKind = 'focus' | 'focus-warning' | 'task' | 'routine' | 'backup' | 'sync';
type DeliveryState = 'pending' | 'delivered' | 'cancelled' | 'snoozed';
type NotificationRoute = '/' | '/focus' | '/tasks' | '/schedule' | '/accomplishments' | '/analysis' | '/settings?category=data';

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
  delivery?: 'in-app' | 'desktop' | 'muted' | 'quiet-hours';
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

/** Constructs local wall time so the runtime applies the current timezone and DST rules. */
function localTimestamp(dateId: string, time: string): number | null {
  const dateParts = dateId.split('-').map(Number);
  const timeParts = time.split(':').map(Number);
  if (dateParts.length !== 3 || timeParts.length !== 2 || [...dateParts, ...timeParts].some((part) => !Number.isFinite(part))) return null;
  const [year, month, day] = dateParts;
  const [hour, minute] = timeParts;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  const result = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (result.getFullYear() !== year || result.getMonth() !== month - 1 || result.getDate() !== day) return null;
  return Number.isFinite(result.getTime()) ? result.getTime() : null;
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

function focusEndTime(session: ActiveFocusSession): number {
  const remainingSeconds = Math.max(0, session.targetDurationSeconds - session.elapsedSeconds);
  return session.lastTickAt + remainingSeconds * 1000;
}

function buildPlan(
  tasks: SegmentTask[],
  session: ActiveFocusSession | null,
  settings: LuminaSettings,
  uid: string,
  lastBackupAt: number | null,
  now: number,
): PlannedNotification[] {
  const plan: PlannedNotification[] = [];
  const add = (entry: Omit<PlannedNotification, 'status' | 'updatedAt'>) => {
    if (!Number.isFinite(entry.fireAt)) return;
    plan.push({ ...entry, status: 'pending', updatedAt: now });
  };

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
        body: settings.autoAdvanceTimer
          ? `Your ${breakMinutes}-minute break starts now.`
          : `Your ${breakMinutes}-minute break is ready when you are.`,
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

  if (settings.taskRemindersEnabled) {
    for (const task of tasks) {
      if (task.status !== 'pending' || !task.reminderEnabled || !task.scheduledTime || !task.dateId || task.isInbox) continue;
      const eventAt = localTimestamp(task.dateId, task.scheduledTime);
      if (eventAt === null || eventAt <= now) continue;
      const leadTime = task.reminderMinutesBefore ?? settings.taskReminderMinutesBefore;
      const fireAt = eventAt - leadTime * 60_000;
      add({
        id: `task:${task.id}:${eventAt}:${leadTime}`,
        kind: 'task',
        title: `Coming up: ${task.title}`,
        body: `Scheduled to start at ${task.scheduledTime}.`,
        fireAt,
        eventAt,
        route: '/tasks',
        taskId: task.id,
      });
    }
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

function quietHoursEnd(now: number, start: string, end: string): number | null {
  const toMinutes = (value: string) => {
    const [hours, minutes] = value.split(':').map(Number);
    return Number.isFinite(hours) && Number.isFinite(minutes) ? hours * 60 + minutes : null;
  };
  const startMinute = toMinutes(start);
  const endMinute = toMinutes(end);
  if (startMinute === null || endMinute === null || startMinute === endMinute) return null;
  const current = new Date(now);
  const currentMinute = current.getHours() * 60 + current.getMinutes();
  const active = startMinute < endMinute
    ? currentMinute >= startMinute && currentMinute < endMinute
    : currentMinute >= startMinute || currentMinute < endMinute;
  if (!active) return null;
  const endDate = new Date(current);
  endDate.setHours(Math.floor(endMinute / 60), endMinute % 60, 0, 0);
  if (endDate.getTime() <= now) endDate.setDate(endDate.getDate() + 1);
  return endDate.getTime();
}

function routeFor(entry: Pick<PlannedNotification, 'route' | 'taskId'>): string {
  return entry.taskId ? `/tasks?taskId=${encodeURIComponent(entry.taskId)}` : entry.route;
}

function getBackupAt(uid: string): number | null {
  try {
    const value = Number(localStorage.getItem(`karmyatra:last-full-backup:${uid || 'device'}`));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch { return null; }
}

export function NotificationScheduler() {
  const { user } = useAuth();
  const { settings, loading: settingsLoading } = useSettings();
  const { allTasks, loading: tasksLoading } = useTasks();
  const { activeSession } = useFocusTimer();
  const [, setLocation] = useLocation();
  const routeRef = useRef(setLocation);
  const currentRef = useRef({ allTasks, activeSession, settings, uid: user?.uid ?? '', loading: settingsLoading || tasksLoading });
  const planSignatureRef = useRef('');
  const lastFocusDeliveredRef = useRef(false);

  routeRef.current = setLocation;
  currentRef.current = { allTasks, activeSession, settings, uid: user?.uid ?? '', loading: settingsLoading || tasksLoading };

  const navigateTo = useCallback((entry: Pick<PlannedNotification, 'route' | 'taskId'>) => {
    routeRef.current(routeFor(entry));
  }, []);

  const snoozeEntry = useCallback((id: string) => {
    const { uid } = currentRef.current;
    const storeKey = `karmyatra:notification-schedule:v1:${uid || 'device'}`;
    const store = readStore(storeKey);
    const entry = store.entries[id];
    if (!entry) return;
    store.entries[id] = { ...entry, status: 'snoozed', fireAt: Date.now() + 5 * 60_000, updatedAt: Date.now() };
    writeStore(storeKey, store);
  }, []);

  const deliverDue = useCallback((now = Date.now()) => {
    const current = currentRef.current;
    if (current.loading) return;
    const { uid, settings: currentSettings } = current;
    const storeKey = `karmyatra:notification-schedule:v1:${uid || 'device'}`;
    const store = readStore(storeKey);
    let changed = false;
    for (const entry of Object.values(store.entries)) {
      if ((entry.status !== 'pending' && entry.status !== 'snoozed') || entry.fireAt > now) continue;
      const visible = document.visibilityState === 'visible';
      if (entry.kind !== 'focus' && currentSettings.notificationsPaused) continue;
      if (currentSettings.quietHoursEnabled && !(visible && entry.kind === 'focus')) {
        const until = quietHoursEnd(now, currentSettings.quietHoursStart, currentSettings.quietHoursEnd);
        if (until) {
          if (entry.eventAt && entry.eventAt <= until) {
            store.entries[entry.id] = { ...entry, status: 'cancelled', delivery: 'quiet-hours', updatedAt: now };
          } else {
            store.entries[entry.id] = { ...entry, status: 'pending', fireAt: until, updatedAt: now };
          }
          changed = true;
          continue;
        }
      }

      let delivery: PlannedNotification['delivery'] = 'in-app';
      if (entry.kind === 'focus') {
        lastFocusDeliveredRef.current = !visible;
        if (visible) {
          routeRef.current('/focus');
        } else if (currentSettings.notificationsEnabled && !currentSettings.notificationsPaused && currentSettings.alertSystemNotification) {
          delivery = 'desktop';
          void sendAppNotification({ title: entry.title, body: entry.body, route: entry.route });
        } else {
          delivery = 'muted';
        }
      } else if (entry.kind === 'focus-warning' && !currentSettings.alertSystemNotification) {
        delivery = 'muted';
      } else if (visible) {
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
          delivery = 'desktop';
          void sendAppNotification({ title: entry.title, body: entry.body, route: entry.route, taskId: entry.taskId });
        }
      }
      store.entries[entry.id] = { ...entry, status: 'delivered', delivery, updatedAt: now };
      changed = true;
    }
    if (changed) writeStore(storeKey, store);
  }, [navigateTo, snoozeEntry]);

  const reconcileAndDeliver = useCallback(() => {
    const current = currentRef.current;
    if (current.loading) return;
    const now = Date.now();
    const lastBackupAt = getBackupAt(current.uid);
    const plan = buildPlan(current.allTasks, current.activeSession, current.settings, current.uid, lastBackupAt, now);
    const signature = JSON.stringify(plan.map(({ id, fireAt, title, body, route, taskId }) => [id, fireAt, title, body, route, taskId]));
    const storeKey = `karmyatra:notification-schedule:v1:${current.uid || 'device'}`;
    if (signature !== planSignatureRef.current) {
      planSignatureRef.current = signature;
      const store = readStore(storeKey);
      const desired = new Map(plan.map((entry) => [entry.id, entry]));
      for (const [id, entry] of desired) {
        const existing = store.entries[id];
        if (existing?.status === 'delivered') {
          store.entries[id] = { ...entry, status: 'delivered', delivery: existing.delivery, updatedAt: existing.updatedAt };
        } else if (existing?.status === 'snoozed' && existing.fireAt > now) {
          store.entries[id] = { ...entry, status: 'snoozed', fireAt: existing.fireAt, updatedAt: existing.updatedAt };
        } else {
          store.entries[id] = { ...entry, status: 'pending', updatedAt: existing?.updatedAt ?? now };
        }
      }
      for (const entry of Object.values(store.entries)) {
        if (entry.status === 'pending' || entry.status === 'snoozed') {
          if (!desired.has(entry.id) && entry.kind !== 'sync') {
            store.entries[entry.id] = { ...entry, status: 'cancelled', updatedAt: now };
          }
        }
      }
      for (const [id, entry] of Object.entries(store.entries)) {
        if (now - entry.updatedAt > 90 * DAY_MS && (entry.status === 'delivered' || entry.status === 'cancelled')) delete store.entries[id];
      }
      writeStore(storeKey, store);
    }
    deliverDue(now);
  }, [deliverDue]);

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
        ? 'Reconnect Google Calendar in Schedule to resume updates.'
        : 'Open Schedule to review the calendar sync and retry.';
      const entry: PlannedNotification = {
        id: `sync:${dateId}:${detail?.needsReconnect ? 'reconnect' : 'error'}`,
        kind: 'sync', title, body, fireAt: now, route: '/schedule', status: 'pending', updatedAt: now,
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
        if (entry.kind === 'sync' && (entry.status === 'pending' || entry.status === 'snoozed')) {
          store.entries[entry.id] = { ...entry, status: 'cancelled', updatedAt: Date.now() };
          changed = true;
        }
      }
      if (changed) writeStore(storeKey, store);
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
    window.addEventListener('karmyatra:notification-open', onOpen);
    window.addEventListener('karmyatra:sync-attention', onSyncAttention);
    window.addEventListener('karmyatra:sync-recovered', onSyncRecovered);
    window.addEventListener('karmyatra:focus-phase-complete', onFocusPhaseComplete);
    window.addEventListener('karmyatra:backup-saved', onBackupSaved);
    document.addEventListener('visibilitychange', onVisibility);
    const interval = window.setInterval(reconcileAndDeliver, 1000);
    reconcileAndDeliver();
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('karmyatra:notification-open', onOpen);
      window.removeEventListener('karmyatra:sync-attention', onSyncAttention);
      window.removeEventListener('karmyatra:sync-recovered', onSyncRecovered);
      window.removeEventListener('karmyatra:focus-phase-complete', onFocusPhaseComplete);
      window.removeEventListener('karmyatra:backup-saved', onBackupSaved);
      document.removeEventListener('visibilitychange', onVisibility);
      onNativeAction();
    };
  }, [deliverDue, reconcileAndDeliver]);

  return null;
}
