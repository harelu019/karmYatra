import { useEffect, useRef } from 'react';
import { useLocation } from 'wouter';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import { useCalendarIntegration } from '@/context/CalendarIntegrationContext';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useTasks } from '@/hooks/useTasks';
import { useWorkspaceConnectionNotice } from '@/hooks/useWorkspaceConnectionNotice';
import { persistRollbackLedger } from '@/lib/alerts/legacyLedger';
import { retainAcceptedAlerts } from '@/lib/alerts/handoff';
import { buildCalendarAlertPlan } from '@/lib/alerts/sources/calendar';
import { applyAlertPolicy, alertRoute, dateKey, scheduledFacts, timerFacts, type AlertFact } from '@/lib/alerts/planner';
import { attachAlertController, publishAlertState } from '@/lib/alerts/service';
import { NativeAlertExecutor } from '@/lib/alerts/nativeExecutor';
import { WebAlertExecutor } from '@/lib/alerts/web/executor';
import { webAlertAudio } from '@/lib/alerts/web/audio';
import { isDesktopApp } from '@/lib/platform/runtime';
import { listenForNotificationActions } from '@/lib/platform/notifications';
import { chillAlertId } from '@/utils/chillTime';
import type { AlertInput, AlertRow } from '@/lib/alerts/model';

const DAY = 86_400_000;
function backupTime(uid: string) {
  try { return Number(localStorage.getItem(`karmyatra:last-full-backup:${uid}`)) || null; }
  catch { return null; }
}
function upcomingRefresh(now: number, facts: AlertFact[]) {
  const tomorrow = new Date(now);
  tomorrow.setHours(24, 0, 0, 0);
  return Math.min(tomorrow.getTime(), ...facts.filter(f => f.category === 'flow' && f.fireAt > now).map(f => f.fireAt + 50));
}

export function NotificationScheduler() {
  const {user, isLocalWorkspace} = useAuth();
  const {settings, loading} = useSettings();
  const {allTasks, loading: tasksLoading} = useTasks();
  const {activeSession, chill, getChill, remoteTimerAlerts} = useFocusTimer();
  const {calendar, googleCalendar} = useCalendarIntegration();
  const [, navigate] = useLocation();
  useWorkspaceConnectionNotice(isLocalWorkspace);
  const uid = user?.uid ?? '';
  const current = {settings, loading, allTasks, tasksLoading, activeSession, getChill, remoteTimerAlerts, calendar, googleCalendar, navigate};
  const latest = useRef(current);
  latest.current = current;
  const refresh = useRef<() => void>(() => {});

  useEffect(() => {
    if (!uid) return;
    let disposed = false;
    let submitting = false;
    let queued = false;
    let signature: string | null = null;
    let nextRefresh: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retryDelay = 1000;
    let readGeneration = 0;
    let rows: AlertRow[] = [];
    const extras = new Map<string, AlertFact>();
    const observed = new Map<string, number>();
    let lastTimer: AlertFact[] = [];
    const error = (cause: unknown) => {
      if (!disposed) publishAlertState({error: cause instanceof Error ? cause.message : String(cause), arming:false});
    };
    const read = async () => {
      const generation = ++readGeneration;
      try {
        const result = await executor.read();
        if (!disposed && generation === readGeneration) {
          rows = result;
          persistRollbackLedger(uid, result);
          publishAlertState({rows:result});
        }
      } catch (cause) { error(cause); }
    };
    // Storage changes before React and native/web scheduling. Recheck the root
    // immediately before queuing or playing locally owned Break occurrences.
    const accepts = (input: AlertInput) => input.remoteTimer || !input.id.startsWith(`${uid}:chill:`) ||
      input.id === chillAlertId(uid, latest.current.getChill());
    const executor = isDesktopApp() ? new NativeAlertExecutor(uid, () => void read(), error, accepts)
      : new WebAlertExecutor(uid, () => void read(), error, { accepts });
    const reconcile = async () => {
      if (disposed) return;
      if (submitting) { queued = true; return; }
      const c = latest.current;
      if (c.loading) return;
      submitting = true;
      try {
        const now = Date.now();
        const localChill = c.getChill();
        const local = timerFacts(uid, c.activeSession, localChill, c.settings, now);
        lastTimer = local;
        const remote = c.remoteTimerAlerts.snapshot;
        const facts = [...local, ...scheduledFacts(c.allTasks, c.settings, now, uid, backupTime(uid))];
        if (remote) {
          facts.push(...timerFacts(uid, remote.focus, remote.chill, c.settings, now, remote.flowAlertIntervalMinutes, remote.taskTarget).map(fact => ({...fact, remoteTimer:true})));
          if (remote.completedFocus) facts.push(...timerFacts(uid, remote.completedFocus, null, c.settings, now).map(fact => ({...fact, remoteTimer:true})));
        }
        for (const entry of buildCalendarAlertPlan(c.calendar.events, c.calendar.alertPreferences, uid)) {
          if (entry.eventAt >= now - DAY) facts.push({id:entry.id, title:entry.title, body:entry.body, fireAt:entry.fireAt, route:entry.route, override:entry.override, category:'calendar'});
        }
        const syncStatus = c.googleCalendar.status;
        if (c.settings.syncAttentionNotifications && c.googleCalendar.connection && (syncStatus === 'error' || syncStatus === 'needs-reconnect')) {
          facts.push({id:`sync:${dateKey(new Date(now))}:${syncStatus}`, category:'maintenance', fireAt:now,
            title:syncStatus === 'needs-reconnect' ? 'Reconnect Google Calendar' : 'Calendar sync needs attention',
            body:'Open the Google Calendar connection in Settings to resume updates.', route:'/settings?category=plugins'});
        }
        for (const [id,fact] of extras) {
          if (fact.fireAt < now - DAY && !rows.some(r => r.id === id && r.status === 'active')) extras.delete(id);
          else facts.push(fact);
        }
        const inputs = new Map<string, AlertInput>();
        for (const fact of facts) {
          if (fact.category === 'maintenance') {
            // The first observation of an unresolved issue is its local deadline.
            const first = observed.get(fact.id) ?? rows.find(r => r.id === fact.id)?.fireAt ?? fact.fireAt;
            observed.set(fact.id, first);
            fact.fireAt = first;
          }
          const input = applyAlertPolicy(fact, c.settings);
          if (input) inputs.set(input.id,input);
        }
        // Subscriptions hydrate independently. Keep the previous accepted schedule
        // for a source until that source has an authoritative domain snapshot.
        const calendarLoading = c.calendar.loading || c.calendar.alertPreferencesLoading || !!c.calendar.alertPreferencesError;
        const accepted = signature === null ? await executor.read() : rows;
        const remoteLoading = !isLocalWorkspace && !remote && !c.remoteTimerAlerts.serverConfirmed;
        retainAcceptedAlerts(inputs, accepted, facts, c.settings, {tasksLoading:c.tasksLoading, calendarLoading, remoteLoading});
        if (disposed) return;
        if (c.getChill()?.id !== localChill?.id) {
          queued = true;
          return;
        }
        const alarms = [...inputs.values()].sort((a,b) => a.id.localeCompare(b.id));
        const nextSignature = JSON.stringify(alarms);
        publishAlertState({remoteStale: !!remote && c.remoteTimerAlerts.connection !== 'live'});
        if (signature !== nextSignature) {
          publishAlertState({arming:true});
          await executor.reconcile(alarms);
          if (disposed) return;
          signature = nextSignature;
          publishAlertState({arming:false, error:null});
          await read();
        }
        retryDelay = 1000;
        clearTimeout(retryTimer);
        clearTimeout(nextRefresh);
        nextRefresh = setTimeout(() => void reconcile(), Math.max(50, upcomingRefresh(now,facts) - Date.now()));
      } catch (cause) {
        signature = null; error(cause);
        clearTimeout(retryTimer);
        if (!disposed) retryTimer = setTimeout(() => void reconcile(), retryDelay);
        retryDelay = Math.min(60_000, retryDelay * 3);
      } finally {
        submitting = false;
        if (queued && !disposed) { queued = false; void reconcile(); }
      }
    };
    const wake = () => { void reconcile(); };
    refresh.current = wake;
    const detach = attachAlertController({namespace:uid, executor, retry() { signature = null; wake(); },
      test(category, delaySeconds) {
        if (latest.current.settings.alertCategoryPolicies?.[category]?.enabled === false) throw new Error('Enable this alert category to test its delivery.');
        if (!isDesktopApp()) void webAlertAudio.activate();
        const id = `test:${globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)}`;
        extras.set(id,{id,category,title:'Test alert',body:'Check the sound and notification for this category.',route:'/settings?category=notificationsSound',fireAt:Date.now() + Math.max(0, delaySeconds)*1000});
        wake();
        return {id, cancel() { extras.delete(id); wake(); }};
      }});
    const phaseComplete = () => {
      const now = Date.now();
      // Capture the completed phase before the timer publishes its replacement.
      for (const fact of lastTimer) {
        if (fact.category === 'cycleBreak' && fact.id.includes(':end:') && fact.fireAt <= now + 1000) extras.set(fact.id, fact);
      }
      wake();
    };
    const open = (route?: string, taskId?: string, namespace?: string) => {
      if (namespace && namespace !== uid) return;
      const path = route && alertRoute(route,taskId);
      if (path) latest.current.navigate(path);
    };
    const onOpen = (event: Event) => {
      const data = (event as CustomEvent).detail;
      if (data) open(data.route,data.taskId,data.namespace);
    };
    const url = new URL(window.location.href);
    if (url.searchParams.has('alertNamespace')) {
      open(url.searchParams.get('alertRoute') ?? '/',url.searchParams.get('alertTask') ?? undefined,url.searchParams.get('alertNamespace') ?? undefined);
      const cleaned = new URL(window.location.href);
      for (const key of ['alertRoute','alertTask','alertNamespace']) cleaned.searchParams.delete(key);
      history.replaceState(history.state,'',cleaned);
    }
    const unlisten = listenForNotificationActions(open);
    document.addEventListener('visibilitychange',wake);
    window.addEventListener('focus',wake);
    window.addEventListener('pageshow',wake);
    window.addEventListener('karmyatra:backup-saved',wake);
    window.addEventListener('karmyatra:focus-phase-complete',phaseComplete);
    window.addEventListener('karmyatra:notification-open',onOpen);
    wake();
    return () => {
      disposed = true; detach(); refresh.current = () => {};
      clearTimeout(nextRefresh); clearTimeout(retryTimer); unlisten(); executor.dispose();
      document.removeEventListener('visibilitychange',wake);
      window.removeEventListener('focus',wake);
      window.removeEventListener('pageshow',wake);
      window.removeEventListener('karmyatra:backup-saved',wake);
      window.removeEventListener('karmyatra:focus-phase-complete',phaseComplete);
      window.removeEventListener('karmyatra:notification-open',onOpen);
    };
  }, [uid]);
  useEffect(() => { refresh.current(); }, [settings,loading,allTasks,tasksLoading,activeSession,chill,remoteTimerAlerts.snapshot,remoteTimerAlerts.connection,remoteTimerAlerts.serverConfirmed,calendar.events,calendar.alertPreferences,calendar.loading,calendar.alertPreferencesLoading,calendar.alertPreferencesError,googleCalendar.status,googleCalendar.connection]);
  return null;
}
