// Owns the app-wide focus and break timer, including user-started ambient playback.

import { ambientMixForSelection, ambientSelectionForMix, focusAmbientPlaybackBlock } from '@/lib/ambientMixer';
import { normalizeAmbientMix, type AmbientMix } from '@/lib/ambientSounds';
import { deviceStateStorage } from '@/lib/storage/deviceState';
import { breakAfterFocus, focusCycleSeconds } from '@/utils/focusCycleTiming';
import { finalizeHabitWork } from '@/utils/focusHabitWork';
import type { FocusHabitTarget } from '@/types/focus';
import type { AlertPolicyOverride } from '@/lib/alerts/policy';
import { createTimerAlertSnapshot, receiveRemoteTimerAlerts, retainedTimerAlert, type RemoteTimerAlerts } from '@/utils/timerAlertReplication';
import { readActiveChill } from '@/utils/chillTime';
import { breakStartBlockedReason } from '@/utils/chillStart';
import { useChillTimer } from './useChillTimer';
import { useChillSessions } from './useChillSessions';
import { cycleBreakRecords, leavesCycleBreak } from '@/utils/cycleBreaks';
import type { ActiveChill, ChillAlertOptions, ChillOptions } from '@/types/chill';
import { activeFocusIntervals } from '@/utils/focusIntervals';
import { accumulateTaskRun, rolloverFocusQueueProgress } from '@/utils/taskFocusProgress';
import { advanceUntrackedIdleSince } from '@/utils/untrackedIdleSince';
import { completeFocusQueueTarget, FOCUS_QUEUE_LIMIT, focusTaskFields, mergeFocusQueueDraft, normalizeFocusQueue, rebaseTaskSwitch, finalizeTaskWork } from '@/utils/focusQueue';
import { applyRestoredFocusQueue, applyStartDayQueueClear, clearFocusQueueFromSession, shouldClearQueueOnStartDay, shouldRestoreFocusQueue } from '@/utils/focusQueueLifecycle';
import type { FocusTaskTarget } from '@/types/focus';
import type { SavedFocusQueueSnapshot } from '@/types/dayCycle';
import { LOCAL_WORKSPACE_UID } from "@/lib/storage/localDatabase";
import { useState, useEffect, useRef, useCallback, useSyncExternalStore, createContext, createElement, useContext, type ReactNode } from "react";
import { ActiveFocusSession, FocusMode, FocusPhase, FocusSubject } from "../types/focus";
import { useSettings } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";
import { focusAudio } from "../utils/focusSound";
import { doc, onSnapshot } from "@/lib/dataStore";
import { synchronizeTimerLease } from "@/lib/timerLease";
import { TIMER_LEASE_HEARTBEAT_MS } from "@/utils/timerLeasePolicy";
import { getFirestoreNetworkPaused, isTransientNetworkError, subscribeFirestoreNetwork, reportFirestoreNetworkFailure } from "@/lib/firebaseNetwork";
import { db } from "../lib/firebase";
import { toast } from "@/lib/toast";
import { NewFocusSessionInput } from "./useFocusSessions";
import { readActiveSession, getElapsedSeconds, createPreparedFocusSession } from "../utils/activeFocusSession";
import { useDayCycle } from "./useDayCycle";
import { useCategories } from "./useCategories";
import { useTasks } from './useTasks';
import { useGoals } from './useGoals';
import { requestFocusNotificationPermission } from "@/lib/platform/notifications";
import { isDesktopApp } from "@/lib/platform/runtime";
import { webAlertAudio } from "@/lib/alerts/web/audio";
import { sameFocusTimerRun, samePausedTimer } from '@/utils/dayReviewTimer';
import { createFocusClockStore, type FocusClockStore } from '@/utils/focusClockStore';
import { useImmersiveActive } from './useImmersiveActive';
import { createLatestActionMap } from '@/utils/focusLatestActions';
import { adjustedPhaseTarget, canChangeFocusMode, canRunFocusWithoutTarget, focusPhaseIdentity, focusStartDay, hasFocusTarget, hasStartedFocus, holdCycleBreakForReview, ownsCloudTimer, pauseFocusClock, pauseUnlinkedFocusIfDisallowed, planActiveTaskUnavailable, releaseCycleBreakReview, resumeFocusQueueClock, END_BREAK_BEFORE_FOCUS, shouldAutoStartAmbientInFocus, shouldStartAmbient, unlinkedFocusCategoryFields, type ActiveTaskUnavailableReason } from '@/utils/focusTimerRules';
import { acknowledgeAlert } from '@/lib/alerts/service';

function cycleBreakEndAlertId(session: Pick<ActiveFocusSession, 'sessionId' | 'phase' | 'startedAt' | 'targetDurationSeconds'>): string {
  return `focus:${session.sessionId}:${session.phase}:${session.startedAt}:end:${session.targetDurationSeconds}`;
}

function breakDisplayValue(targetSeconds: number, elapsedSeconds: number, allowOvertime: boolean): number {
  const diff = targetSeconds - elapsedSeconds;
  if (diff > 0) return Math.ceil(diff);
  if (!allowOvertime) return 0;
  return -Math.floor(-diff);
}

const STORAGE_KEY = "lumina:focusActiveSession";
const PENDING_RATING_KEY = "lumina:pendingFocusRating";
function readPendingRatings(key: string, fallback: NewFocusSessionInput[] = []): NewFocusSessionInput[] {
  try {
    const saved = JSON.parse(deviceStateStorage.getItem(key) || 'null');
    return saved ? (Array.isArray(saved) ? saved : [saved]) : [];
  } catch { return fallback; }
}
const LEGACY_OWNER_UID = (() => {
  try { return deviceStateStorage.getItem("lumina:cachedUid"); } catch { return null; }
})();
const CLIENT_DEVICE_ID = (() => {
  const fallback = `dev_${Math.random().toString(36).slice(2)}`;
  try {
    const existing = deviceStateStorage.getItem("lumina:deviceId");
    if (existing) return existing;
    deviceStateStorage.setItem("lumina:deviceId", fallback);
  } catch { /* A restricted WebView can still run the timer in memory. */ }
  return fallback;
})();

function useFocusTimerEngine() {
  const { settings, updateSettings } = useSettings();
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const { getAttributedDayId, registerFocusQueueLifecycle } = useDayCycle();
  const { categories: activeCategories, allCategories } = useCategories();
  const activeCategoriesRef = useRef(activeCategories);
  activeCategoriesRef.current = activeCategories;
  const allCategoriesRef = useRef(allCategories);
  allCategoriesRef.current = allCategories;
  const resolveCategoryName = useCallback((categoryId: string | null | undefined): FocusSubject | null => {
    if (!categoryId) return null;
    const matched = allCategoriesRef.current.find((c) => c.id === categoryId)
      ?? activeCategoriesRef.current.find((c) => c.id === categoryId);
    return (matched?.name ?? null) as FocusSubject | null;
  }, []);
  const { getTaskById, loading: tasksLoading } = useTasks();
  const { goals, loading: goalsLoading } = useGoals();
  const isPendingFocusTarget = useCallback((target: FocusTaskTarget) => {
    if (target.taskId.startsWith('goal:')) {
      const goalId = target.taskId.slice(5);
      return goals.some((goal) => goal.id === goalId && goal.status === 'active');
    }
    return getTaskById(target.taskId)?.status === 'pending';
  }, [getTaskById, goals]);
  const chillTimer = useChillTimer(uid);
  const { save: saveBreakSession } = useChillSessions();
  const { chill, getChill, withTimerOwnership, ...breakTimer } = chillTimer;

  const storageKey = `${STORAGE_KEY}:${uid}`;
  const queuePauseKey = `${storageKey}:queue-pause`;
  const lastModeKey = `lumina:lastFocusMode:${uid}`;
  const [lastFocusMode, setLastFocusMode] = useState<FocusMode>(() => {
    try {
      const mode = deviceStateStorage.getItem(lastModeKey);
      return mode === 'flow' || mode === 'ultradian' ? mode : 'pomodoro';
    } catch { return 'pomodoro'; }
  });
  // The provider is keyed by authenticated uid; state never crosses accounts.
  const [activeSession, setActiveSession] = useState<ActiveFocusSession | null>(() => {
    try {
      const current = readActiveSession(deviceStateStorage.getItem(storageKey));
      if (current) return current;
      if (uid && uid !== LOCAL_WORKSPACE_UID && LEGACY_OWNER_UID === uid) {
        const legacy = readActiveSession(deviceStateStorage.getItem(STORAGE_KEY));
        if (legacy) {
          try {
            deviceStateStorage.setItem(storageKey, JSON.stringify(legacy));
            deviceStateStorage.removeItem(STORAGE_KEY);
          } catch { /* Keep using the recoverable legacy clock when storage is full. */ }
          return legacy;
        }
      }
      return null;
    }
    catch { return null; }
  });

  const activeSessionRef = useRef(activeSession);
  const queuePause = useRef<{ owner: string; phase?: string }>();
  const getActiveSession = useCallback(() => {
    try {
      const stored = deviceStateStorage.getItem(storageKey);
      return readActiveSession(stored ?? (activeSessionRef.current && LEGACY_OWNER_UID === uid ? deviceStateStorage.getItem(STORAGE_KEY) : null));
    } catch { return activeSessionRef.current; }
  }, [storageKey, uid]);
  useEffect(() => {
    if (!activeSession) return;
    setLastFocusMode(activeSession.mode);
    try { deviceStateStorage.setItem(lastModeKey, activeSession.mode); } catch { /* Remember in memory when storage is unavailable. */ }
  }, [activeSession?.mode, lastModeKey]);

  // Displayed countdown ticks
  const [clockStore] = useState(() => createFocusClockStore((() => {
    if (!activeSession) return 0;
    if (activeSession.status === "running") {
      const elapsedSinceTick = (Date.now() - activeSession.lastTickAt) / 1000;
      const totalElapsed = activeSession.elapsedSeconds + elapsedSinceTick;
      return activeSession.phase === 'focus'
        ? Math.round(totalElapsed)
        : breakDisplayValue(activeSession.targetDurationSeconds, totalElapsed, !settings.autoAdvanceTimer);
    }
    return activeSession.phase === 'focus'
      ? Math.round(activeSession.elapsedSeconds)
      : breakDisplayValue(activeSession.targetDurationSeconds, activeSession.elapsedSeconds, !settings.autoAdvanceTimer);
  })()));
  const setRemainingSeconds = clockStore.set;

  // Focus selection is an account preference, stored offline with settings.
  const [currentMix, setCurrentMix] = useState<AmbientMix>(settings.ambientMix);
  const currentSound = currentMix.length ? 'mix' : 'none';
  const pendingMixEditRef = useRef(false);
  const currentMixSignature = JSON.stringify(currentMix);
  const savedMixSignature = JSON.stringify(settings.ambientMix);
  // Keep saved mixes silent after launch. Audio should start from a Play action
  // or a timer action this run, so a failed device cannot trap the app in a restart loop.
  const [soundPlaying, setSoundPlaying] = useState(false);
  const setCurrentMixFromUser = (layers: AmbientMix, selection?: string, persist = true) => {
    const mix = normalizeAmbientMix(layers);
    pendingMixEditRef.current = !persist;
    setCurrentMix(mix);
    if (persist) void updateSettings({ ambientMix: mix, soundDefault: ambientSelectionForMix(mix, settings.ambientPresets, selection) });
  };
  const setCurrentSoundFromUser = (sound: string) => setCurrentMixFromUser(ambientMixForSelection(sound, currentMix, settings.ambientPresets), sound);
  const ambientMutedRef = useRef(false);
  const ambientPlaybackStartedThisRunRef = useRef(false);
  const setSoundPlayingFromUser = (playing: boolean) => {
    ambientPlaybackStartedThisRunRef.current = true;
    ambientMutedRef.current = !playing;
    setSoundPlaying(playing);
  };

  // Queue completed records so auto-advance cannot overwrite unrated work.
  const ratingKey = `${PENDING_RATING_KEY}:${uid}`;
  const [pendingRatings, setPendingRatings] = useState(() => readPendingRatings(ratingKey));
  const pendingRatingsRef = useRef(pendingRatings);
  const pendingRatingSession = pendingRatings[0] ?? null;
  const setPendingRatingSession = useCallback((record: NewFocusSessionInput | null, expectedRecordId?: string) => {
    const active = getActiveSession();
    const enriched = record && active && record.focusRunId === active.sessionId && record.startedAt === new Date(active.startedAt).toISOString()
      ? { ...record, activeIntervals: activeFocusIntervals(active, Date.parse(record.endedAt)),
          taskAttributions: record.taskAttributions ?? finalizeTaskWork(active, record.durationSeconds),
          habitAttributions: record.habitAttributions ?? finalizeHabitWork(active, record.durationSeconds) } : record;
    const saved = readPendingRatings(ratingKey, pendingRatingsRef.current);
    const next = enriched
      ? [...saved.filter(item => !enriched.recordId || item.recordId !== enriched.recordId), enriched]
      : expectedRecordId ? saved.filter(item => item.recordId !== expectedRecordId) : saved.slice(1);
    pendingRatingsRef.current = next;
    setPendingRatings(next);
    try {
      if (next.length) deviceStateStorage.setItem(ratingKey, JSON.stringify(next));
      else deviceStateStorage.removeItem(ratingKey);
    } catch {
      toast.error("Completed focus time could not be saved on this device. Keep this window open and export your data.");
    }
  }, [ratingKey, getActiveSession]);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key !== ratingKey) return;
      const next = readPendingRatings(ratingKey, pendingRatingsRef.current);
      pendingRatingsRef.current = next;
      setPendingRatings(next);
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [ratingKey]);

  // Conflict detection
  const [remoteConflict, setRemoteConflict] = useState<ActiveFocusSession | null>(null);
  const remoteFocusRef = useRef<ActiveFocusSession | null>(null);
  const [remoteChill, setRemoteChill] = useState<ActiveChill | null>(null);
  const remoteChillRef = useRef<ActiveChill | null>(null);
  const lastCloudRun = useRef<string | null>(null);
  const forceFocusTakeover = useRef(false);
  const completedFocusAlertRef = useRef<ActiveFocusSession | null>(null);
  const requestLeaseCleanupRef = useRef<(() => void) | null>(null);
  const [remoteTimerAlertState, setRemoteTimerAlertState] = useState<RemoteTimerAlerts & { uid: string }>({
    uid, snapshot: null, connection: 'stale', updatedAt: null,
  });
  // Never expose a previous account's schedule while its listener is being replaced.
  const remoteTimerAlerts: RemoteTimerAlerts = remoteTimerAlertState.uid === uid
    ? remoteTimerAlertState : { snapshot: null, connection: 'stale', updatedAt: null };

  // Refs for smooth interval loop

  const clockStorageWarningRef = useRef(false);

  // Save a durable device journal with a synchronous cross-tab mirror
  const persistActiveSession = useCallback((sess: ActiveFocusSession | null, now = Date.now()) => {
    if (sess?.status === 'running') {
      if (getChill() || remoteChillRef.current) return false;
      sess = { ...sess, hasStarted: true };
    } else if (sess && sess.sessionId === activeSessionRef.current?.sessionId && hasStartedFocus(activeSessionRef.current)) {
      sess = { ...sess, hasStarted: true };
    }
    if (leavesCycleBreak(activeSessionRef.current, sess)) {
      try {
        // The pending ledger is written synchronously before a phase can be
        // cleared. Stable interval IDs make retries and cross-tab saves safe.
        for (const record of cycleBreakRecords(activeSessionRef.current, now)) saveBreakSession(record);
      } catch {
        toast.error('Could not save Break time. Your timer is still available. Please try again.', { id: 'cycle-break-save-error' });
        return false;
      }
    }
    if (sess && (sess.startedAt !== activeSessionRef.current?.startedAt || sess.phase !== activeSessionRef.current?.phase) && sess.deviceId === CLIENT_DEVICE_ID) {
      sess = { ...sess, activeIntervals: sess.elapsedSeconds === 0 ? [] : sess.activeIntervals };
    }
    // Persist the idle boundary synchronously with timer transitions, including
    // a stop immediately followed by refresh before React effects can run.
    if (activeSessionRef.current?.status === 'running' || sess?.status === 'running') {
      advanceUntrackedIdleSince(uid, now);
    }
    const previousPhase = activeSessionRef.current;
    if (previousPhase && (previousPhase.phase !== sess?.phase || previousPhase.startedAt !== sess?.startedAt || sess?.status !== 'running')) {
      completedFocusAlertRef.current = retainedTimerAlert(previousPhase, now);
    }
    if (typeof window !== "undefined") {
      try {
        if (sess) deviceStateStorage.setItem(storageKey, JSON.stringify(sess));
        else deviceStateStorage.removeItem(storageKey);
      } catch {
        if (!clockStorageWarningRef.current) {
          clockStorageWarningRef.current = true;
          toast.error("The timer change could not be saved. Check device storage and try again.");
        }
        return false;
      }
    }
    clockStorageWarningRef.current = false;
    activeSessionRef.current = sess;
    setActiveSession(sess);
    return true;
  }, [storageKey, uid, getChill, saveBreakSession]);

  useEffect(() => {
    if (!activeSession || activeSession.phase === 'focus' || remoteConflict || remoteChill || chill ||
        (!activeSession.reviewHold && !(pendingRatings.length && activeSession.status === 'running'))) return;
    runTimerAction(() => {
      const current = getActiveSession();
      if (!current || remoteFocusRef.current || remoteChillRef.current || getChill()) return;
      const pending = readPendingRatings(ratingKey, pendingRatingsRef.current);
      const now = Date.now();
      const related = pending.find(record => record.focusRunId === current.sessionId && record.recordId);
      // A saved timer from an earlier version can already be counting behind its review.
      if (!current.reviewHold && current.phase !== 'focus' && current.status === 'running' && related?.recordId) {
        const elapsed = pauseFocusClock(current, now);
        persistActiveSession({ ...elapsed, reviewHold: { recordId: related.recordId, resume: true } }, now);
        return;
      }
      const ids = new Set(pending.flatMap(record => record.recordId ? [record.recordId] : []));
      const released = releaseCycleBreakReview(current, ids, now);
      if (released) persistActiveSession(released, now);
    });
  }, [activeSession?.reviewHold?.recordId, activeSession?.phase, activeSession?.status, activeSession?.sessionId,
    pendingRatings, getActiveSession, ratingKey, remoteConflict, remoteChill, chill?.id, persistActiveSession, getChill]);

  const assertPausedTimerForDayReview = (expected: ActiveFocusSession | null) => {
    let current = activeSessionRef.current;
    try {
      const saved = deviceStateStorage.getItem(storageKey);
      if (saved) current = readActiveSession(saved);
    } catch { /* The in-memory clock still protects this window. */ }
    if (current?.status === 'running') throw new Error('Your focus timer is running. Pause it before finishing your day.');
    if (!samePausedTimer(current, expected)) throw new Error('Your timer changed while the review was open. Close and reopen the review to refresh it.');
  };

  // Called only after the closure owns a durable copy of any elapsed focus.
  const releasePausedTimerForDayReview = (expected: ActiveFocusSession | null) => {
    try { assertPausedTimerForDayReview(expected); }
    catch { return; }
    if (expected?.status === 'paused') { persistActiveSession(null); setSoundPlaying(false); }
  };

  const assertActiveFocusForDayReview = (expected: ActiveFocusSession | null) => {
    let current = activeSessionRef.current;
    try {
      const saved = deviceStateStorage.getItem(storageKey);
      if (saved) current = readActiveSession(saved);
    } catch { /* In-memory clock protects this window when storage read fails. */ }
    if (!sameFocusTimerRun(current, expected)) {
      throw new Error('Your timer changed while the review was open. Close and reopen the review to refresh it.');
    }
  };

  // Releases either a running or paused focus timer after Day Closure durably saves its snapshot.
  const releaseActiveFocusForDayReview = (expected: ActiveFocusSession | null) => {
    try { assertActiveFocusForDayReview(expected); }
    catch { return; }
    if (expected && (expected.status === 'paused' || expected.status === 'running')) {
      persistActiveSession(null);
      setSoundPlaying(false);
    }
  };

  // The existing cloud timer document coordinates ownership for both timers.
  useEffect(() => {
    setRemoteTimerAlertState({ uid, snapshot: null, connection: 'stale', updatedAt: null });
    if (!uid || uid === LOCAL_WORKSPACE_UID) return;
    const activeDoc = doc(db, 'users', uid, 'focusActive', 'current');
    let disposed = false;
    const markStale = () => setRemoteTimerAlertState(current => current.uid === uid
      ? { ...current, connection: 'stale' } : current);
    window.addEventListener('offline', markStale);
    let expiration: number | undefined;
    let idleCleanupTimeout: number | undefined;
    const clearConflict = () => {
      remoteChillRef.current = null;
      remoteFocusRef.current = null;
      setRemoteChill(null);
      setRemoteConflict(null);
      markStale();
    };
    const unsubscribe = onSnapshot(activeDoc, snapshot => {
      window.clearTimeout(expiration);
      window.clearTimeout(idleCleanupTimeout);
      if (disposed) return;
      const data = snapshot.data();
      // The alert source has no ownership lease: losing a heartbeat cannot cancel
      // a valid deadline. Only an observed domain edit/removal cancels it.
      setRemoteTimerAlertState(current => ({ uid, ...receiveRemoteTimerAlerts(
        current.uid === uid ? current : { snapshot: null, connection: 'stale', updatedAt: null }, {
          raw: data?.alertSnapshot, documentStatus: data?.status, localDeviceId: CLIENT_DEVICE_ID,
          localRuntime: isDesktopApp() ? 'desktop' : 'web', hasDocument: !!data,
          fromCache: snapshot.metadata.fromCache, online: navigator.onLine,
          heartbeatFresh: data?.status !== 'running' || Date.now() - data.lastHeartbeat < 90_000,
        }) }));
      const remote = data && data.deviceId !== CLIENT_DEVICE_ID && ownsCloudTimer(data, Date.now());
      const otherChill = remote && data.timerKind === 'chill' ? readActiveChill(JSON.stringify(data.chill)) : null;
      remoteChillRef.current = otherChill;
      setRemoteChill(otherChill);
      const otherFocus = remote && data.timerKind !== 'chill' ? data as ActiveFocusSession : null;
      const localFocus = getActiveSession();
      if (!snapshot.metadata.fromCache && otherFocus && localFocus?.sessionId === otherFocus.sessionId) {
        // A takeover moved this exact run. Retiring the local copy prevents it
        // from becoming a second owner when the other device ends the session.
        try {
          deviceStateStorage.removeItem(storageKey);
          activeSessionRef.current = null;
          setActiveSession(null);
          setSoundPlaying(false);
        } catch { /* Keep the local copy recoverable if this device cannot write. */ }
      }
      remoteFocusRef.current = otherFocus;
      setRemoteConflict(otherFocus);
      if (remote && data.status === 'running') expiration = window.setTimeout(clearConflict, Math.max(0, data.lastHeartbeat + 90_000 - Date.now()));

      // Only schedule cleanup when this device actually owns a stale/expired doc,
      // rather than polling BatchGetDocuments every 15s while completely idle.
      if (!snapshot.metadata.fromCache && data?.deviceId === CLIENT_DEVICE_ID) {
        const hasLocalRun = Boolean(getChill() || hasStartedFocus(getActiveSession()));
        if (!hasLocalRun && (data.status === 'running' || data.status === 'paused')) {
          requestLeaseCleanupRef.current?.();
        } else if (!hasLocalRun && data.status === 'idle' && typeof data.alertSnapshot?.updatedAt === 'number') {
          const expiresAt = data.alertSnapshot.updatedAt + 5 * 60_000;
          const remaining = Math.max(0, expiresAt - Date.now());
          idleCleanupTimeout = window.setTimeout(() => {
            if (!disposed) requestLeaseCleanupRef.current?.();
          }, remaining + 250);
        }
      }
    }, (err) => {
      if (disposed) return;
      setRemoteTimerAlertState(current => current.uid === uid ? { ...current, connection: 'unavailable' } : current);
      if (!isTransientNetworkError(err)) {
        toast.error('Timer sync is unavailable. Your local timer is still available.', { id: 'timer-sync-unavailable' });
      }
    });
    return () => {
      disposed = true;
      unsubscribe();
      window.clearTimeout(expiration);
      window.clearTimeout(idleCleanupTimeout);
      window.removeEventListener('offline', markStale);
    };
  }, [uid, storageKey, getChill, getActiveSession]);

  const persistActiveSessionRef = useRef(persistActiveSession);
  persistActiveSessionRef.current = persistActiveSession;
  const flowAlertIntervalMinutesRef = useRef(settings.flowAlertIntervalMinutes);
  flowAlertIntervalMinutesRef.current = settings.flowAlertIntervalMinutes;
  const stopChillRef = useRef(chillTimer.stopChill);
  stopChillRef.current = chillTimer.stopChill;

  const cloudFocus = hasStartedFocus(activeSession) && (activeSession?.status === 'running' || !remoteConflict && !remoteChill)
    ? activeSession : null;
  const activeCloudRun = chill?.id ?? (cloudFocus ? `${cloudFocus.sessionId}:${cloudFocus.startedAt}` : null);
  const cloudRunNeedsHeartbeat = Boolean(chill || cloudFocus?.status === 'running');
  // Domain changes publish immediately; elapsed display ticks do not change
  // this signature. A heartbeat only updates the lease timestamp on the server.
  const activeSyncSignature = JSON.stringify([chill ? { ...chill, notes: '' } : cloudFocus,
    settings.flowAlertIntervalMinutes]);
  const currentSyncSignature = useRef(activeSyncSignature);
  currentSyncSignature.current = activeSyncSignature;

  useEffect(() => {
    if (!uid || uid === LOCAL_WORKSPACE_UID) {
      requestLeaseCleanupRef.current = null;
      return;
    }
    const previous = lastCloudRun.current;
    // Keep an unfinished stop transition across unrelated renders while offline.
    // Clear it only after the server has observed this run ending.
    if (activeCloudRun) lastCloudRun.current = activeCloudRun;
    const sameCurrentRun = () => {
      const currentChill = getChill();
      const focus = getActiveSession();
      const owner = hasStartedFocus(focus) && (focus?.status === 'running' || !remoteFocusRef.current && !remoteChillRef.current)
        ? focus : null;
      return currentSyncSignature.current === activeSyncSignature && activeCloudRun === (currentChill?.id ?? (owner ? `${owner.sessionId}:${owner.startedAt}` : null)) &&
        (!activeCloudRun || Boolean(currentChill) || owner?.status === cloudFocus?.status);
    };
    let disposed = false;
    let syncing = false;
    let retryMs = TIMER_LEASE_HEARTBEAT_MS;
    let nextTimer: number | undefined;
    let transitionPending = !activeCloudRun && previous !== null;

    const scheduleNext = (delayMs: number) => {
      window.clearTimeout(nextTimer);
      if (disposed || !navigator.onLine || getFirestoreNetworkPaused() || !activeCloudRun && !transitionPending) return;
      nextTimer = window.setTimeout(() => { void synchronize(); }, delayMs);
    };

    const synchronize = async () => {
      window.clearTimeout(nextTimer);
      if (disposed || syncing || !sameCurrentRun()) return;
      if (!navigator.onLine || getFirestoreNetworkPaused()) return;
      syncing = true;
      try {
        const decision = await synchronizeTimerLease(db, uid, () => {
          const now = Date.now();
          const localChill = getChill();
          const focus = getActiveSession();
          const completedFocus = retainedTimerAlert(completedFocusAlertRef.current, now);
          const alertSnapshot = (runId: string, active: boolean) => createTimerAlertSnapshot({
            ownerDeviceId: CLIENT_DEVICE_ID,
            ownerRuntime: isDesktopApp() ? 'desktop' : 'web',
            runId,
            focus: active && !localChill ? focus : null,
            chill: active ? localChill : null,
            completedFocus,
            flowAlertIntervalMinutes: flowAlertIntervalMinutesRef.current,
            now,
          });
          const desired = !activeCloudRun ? null : {
            ...(localChill
              ? { timerKind: 'chill', chill: JSON.parse(JSON.stringify({ ...localChill, notes: '' })) }
              : { ...JSON.parse(JSON.stringify(focus)), timerKind: 'focus' }),
            timerRunId: activeCloudRun,
            status: localChill ? 'running' : focus?.status,
            syncRevision: activeSyncSignature,
            alertSnapshot: alertSnapshot(activeCloudRun, true),
          };
          return {
            desired,
            idle: completedFocus ? { status: 'idle', alertSnapshot: alertSnapshot(previous ?? `${completedFocus.sessionId}:${completedFocus.startedAt}`, false) } : null,
            previousRun: previous,
            deviceId: CLIENT_DEVICE_ID,
            force: !localChill && forceFocusTakeover.current,
          };
        }, () => !disposed && sameCurrentRun());
        const other = decision.kind === 'conflict' ? decision.owner : null;
        if (disposed || !sameCurrentRun() || !navigator.onLine || getFirestoreNetworkPaused()) return;
        retryMs = TIMER_LEASE_HEARTBEAT_MS;
        transitionPending = false;
        if (!activeCloudRun && lastCloudRun.current === previous) lastCloudRun.current = null;
        forceFocusTakeover.current = false;
        if (other) {
          const localChill = getChill();
          const otherStart = other.timerKind === 'chill' ? other.chill?.startedAt : other.lastTickAt;
          const conflictAt = Number.isFinite(otherStart) ? Math.min(Date.now(), otherStart) : Date.now();
          if (localChill) void stopChillRef.current(Math.max(localChill.startedAt, conflictAt), localChill.id);
          else {
            const current = activeSessionRef.current;
            if (current?.status === 'running') {
              const end = Math.max(current.lastTickAt, conflictAt);
              persistActiveSessionRef.current({ ...current, status: 'paused', lastTickAt: end,
                elapsedSeconds: getElapsedSeconds(current, end), activeIntervals: activeFocusIntervals(current, end) }, end);
            }
          }
          toast.info('A timer was already running on another device. This device stopped tracking at the overlap.', { id: 'timer-overlap' });
        }
      } catch (error) {
        reportFirestoreNetworkFailure(error);
        // Only an online transport failure needs another attempt. Connectivity
        // events resume the current state after an offline interval.
        retryMs = Math.min(120_000, retryMs * 2);
      } finally {
        syncing = false;
        if (cloudRunNeedsHeartbeat || retryMs !== TIMER_LEASE_HEARTBEAT_MS) scheduleNext(retryMs);
      }
    };

    requestLeaseCleanupRef.current = () => {
      if (!disposed && !activeCloudRun) {
        transitionPending = true;
        void synchronize();
      }
    };

    if (activeCloudRun || transitionPending) {
      void synchronize();
    }

    const handleOnline = () => {
      retryMs = TIMER_LEASE_HEARTBEAT_MS;
      if (activeCloudRun || transitionPending) void synchronize();
    };
    const handleOffline = () => window.clearTimeout(nextTimer);
    const unsubscribeNetwork = subscribeFirestoreNetwork((paused) => {
      if (paused) handleOffline();
      if (!paused && (activeCloudRun || transitionPending)) {
        retryMs = TIMER_LEASE_HEARTBEAT_MS;
        void synchronize();
      }
    });
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      disposed = true;
      requestLeaseCleanupRef.current = null;
      window.clearTimeout(nextTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsubscribeNetwork();
    };
  }, [uid, activeCloudRun, activeSyncSignature, cloudRunNeedsHeartbeat, getChill, getActiveSession]);

  // Cross-tab synchronization via storage event
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === storageKey) {
        try {
          const updated = getActiveSession();
          activeSessionRef.current = updated;
          setActiveSession(updated);
        } catch {}
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [storageKey, getActiveSession]);

  // Main countdown timer interval loop
  // Ref to track fade-out trigger so it runs once per completion cycle
  const fadeOutTriggeredRef = useRef<boolean>(false);
  // Ref to track flow milestone alerts
  const lastFlowMilestoneRef = useRef<number>(0);

  // Main countdown timer interval loop
  useEffect(() => {
    if (!activeSession) {
      setRemainingSeconds(0);
      return;
    }

    const isFlowMode = activeSession.mode === "flow";

    // Realtime sync from Settings if session hasn't started ticking yet (non-flow)
    if (!isFlowMode && !activeSession.durationOverride && activeSession.elapsedSeconds === 0 && activeSession.status === "paused") {
      const phaseOverride = activeSession.phase === "focus"
        ? activeSession.focusDurationOverrideSeconds
        : activeSession.phase === "shortBreak" || activeSession.phase === "recovery"
          ? activeSession.breakDurationOverrideSeconds
          : undefined;
      const defaultSeconds = activeSession.mode === "ultradian"
        ? activeSession.phase === "focus" ? settings.ultradianFocusDuration * 60 : settings.ultradianBreakDuration * 60
        : activeSession.phase === "focus" ? settings.pomodoroFocusDuration * 60
          : activeSession.phase === "shortBreak" ? settings.pomodoroShortBreakDuration * 60
            : settings.pomodoroLongBreakDuration * 60;
      if (phaseOverride === undefined && activeSession.targetDurationSeconds !== defaultSeconds) {
        runTimerAction(() => {
          const current = getActiveSession();
          if (current && focusPhaseIdentity(current) === focusPhaseIdentity(activeSession) &&
              current.status === 'paused' && current.elapsedSeconds === 0 && !current.durationOverride &&
              current.targetDurationSeconds === activeSession.targetDurationSeconds) {
            persistActiveSession({ ...current, targetDurationSeconds: defaultSeconds });
          }
        });
      }
    }

    if (activeSession.status !== "running") {
      fadeOutTriggeredRef.current = false;
      const displaySeconds = isFlowMode || activeSession.phase === 'focus'
        ? Math.round(activeSession.elapsedSeconds)
        : breakDisplayValue(activeSession.targetDurationSeconds, activeSession.elapsedSeconds, !settings.autoAdvanceTimer);
      setRemainingSeconds(displaySeconds);
      return;
    }

    let advancing = false;
    const interval = setInterval(() => {
      const now = Date.now();
      const totalElapsed = getElapsedSeconds(activeSession, now);

      if (isFlowMode) {
        const currentElapsedSec = Math.round(totalElapsed);
        setRemainingSeconds(currentElapsedSec);

        // Check optional Flow State milestone chime
        const alertIntervalMins = settings.flowAlertIntervalMinutes;
        if (alertIntervalMins > 0) {
          const alertIntervalSec = alertIntervalMins * 60;
          const currentMilestone = Math.floor(currentElapsedSec / alertIntervalSec);
          if (currentMilestone > 0 && currentMilestone > lastFlowMilestoneRef.current) {
            lastFlowMilestoneRef.current = currentMilestone;
            window.dispatchEvent(new CustomEvent("karmyatra:focus-flow-milestone", {
              detail: {
                sessionId: activeSession.sessionId,
                milestone: currentMilestone,
                minutes: currentMilestone * alertIntervalMins,
              },
            }));
          }
        }
      } else {
        const rem = Math.max(0, Math.ceil(activeSession.targetDurationSeconds - totalElapsed));
        const displaySeconds = activeSession.phase === 'focus'
          ? Math.round(totalElapsed)
          : breakDisplayValue(activeSession.targetDurationSeconds, totalElapsed, !settings.autoAdvanceTimer);
        setRemainingSeconds(displaySeconds);

        // Smooth ambient audio fade-out when 4 seconds remain
        if (activeSession.phase !== 'focus' && rem <= 4 && rem > 0 && !fadeOutTriggeredRef.current && soundPlaying) {
          fadeOutTriggeredRef.current = true;
          focusAudio.fadeAmbientSound(3);
        }

        // Only auto-advance cycle breaks when autoAdvanceTimer is enabled;
        // otherwise keep counting overtime until the user starts focus.
        if (rem <= 0 && activeSession.phase !== 'focus' && settings.autoAdvanceTimer && !advancing) {
          advancing = true;
          const expectedPhase = focusPhaseIdentity(activeSession);
          const advance = () => {
            try { if (handlePhaseComplete(expectedPhase, true)) clearInterval(interval); }
            finally { advancing = false; }
          };
          try { void Promise.resolve(withTimerOwnership(advance)).catch(reportOwnershipError); }
          catch (error) { reportOwnershipError(error); advancing = false; }
        }
      }
    }, 1000);

    return () => {
      clearInterval(interval);
    };
  }, [activeSession, settings, soundPlaying]);

  // Keep the selected mix in sync with settings, but never treat a saved mix
  // or turning sound feedback back on as permission to start playback.
  useEffect(() => {
    if (!pendingMixEditRef.current) setCurrentMix(settings.ambientMix);
    if (!settings.soundEnabled) {
      ambientPlaybackStartedThisRunRef.current = false;
      ambientMutedRef.current = false;
      setSoundPlaying(false);
    }
  }, [savedMixSignature, settings.soundEnabled, settings.playAmbientOnlyInSession]);

  // Once the user starts audio this run, keep it aligned with Focus phases.
  // A saved running timer alone must not start sound during application startup.
  useEffect(() => {
    if (settings.playAmbientOnlyInSession) {
      setSoundPlaying(shouldAutoStartAmbientInFocus(
        currentSound, settings.soundEnabled, ambientMutedRef.current, activeSession,
        ambientPlaybackStartedThisRunRef.current,
      ));
    }
  }, [activeSession?.status, activeSession?.phase, settings.playAmbientOnlyInSession, settings.soundEnabled, currentSound, currentMixSignature]);

  useEffect(() => () => focusAudio.stop(), []);

  // Timer-owned playback keeps state and audio aligned if the mixer closes
  // while loops are loading. Old requests cannot report deliberate cancellation.
  const chillMixSignature = JSON.stringify(chillTimer.chillMix);
  useEffect(() => {
    let cancelled = false;
    const startMix = (mix: AmbientMix, resting: boolean) => {
      void focusAudio.playMix(mix, settings.soundVolume).then(started => {
        if (started || cancelled) return;
        if (resting) chillTimer.toggleChillSound(false);
        else setSoundPlaying(false);
        toast.error('Audio could not start. Check your output device and try Play again.', { id: 'ambient-playback-error' });
      });
    };
    if (chill) {
      if (chillTimer.chillOwnedHere && chillTimer.chillSoundPlaying && chillTimer.chillSound !== 'none' && settings.soundEnabled) {
        startMix(chillTimer.chillMix, true);
      } else { void focusAudio.fadeAmbientSound(0.7); }
      return () => { cancelled = true; };
    }
    if (!soundPlaying || currentSound === "none" || focusAmbientPlaybackBlock(activeSession, settings, false)) {
      void focusAudio.fadeAmbientSound(0.7);
      return () => { cancelled = true; };
    }
    startMix(currentMix, false);
    return () => { cancelled = true; };
  }, [soundPlaying, currentMixSignature, currentSound, activeSession?.phase, activeSession?.status, settings.soundFollowsTimer, settings.playAmbientOnlyInSession, settings.soundVolume, settings.soundEnabled,
    chill?.id, chillMixSignature, chillTimer.chillSound, chillTimer.chillSoundPlaying, chillTimer.chillOwnedHere]);

  // Phase completion logic
  const handlePhaseComplete = (expectedPhase: string, automatic: boolean) => {
    const activeSession = getActiveSession();
    if (!activeSession || focusPhaseIdentity(activeSession) !== expectedPhase || activeSession.mode === 'flow' ||
        activeSession.reviewHold || queuePause.current || getChill() || remoteChillRef.current || remoteFocusRef.current) return false;
    const now = Date.now();
    const elapsed = getElapsedSeconds(activeSession, now);
    if (automatic && (activeSession.status !== 'running' || elapsed < activeSession.targetDurationSeconds)) return false;
    fadeOutTriggeredRef.current = false;

    const wasFocus = activeSession.phase === "focus";
    const actualSeconds = Math.round(automatic ? activeSession.targetDurationSeconds : elapsed);
    const completed = actualSeconds >= activeSession.targetDurationSeconds;
    let reviewId: string | undefined;

    // Create session record if focus phase completed
    if (wasFocus && (automatic || actualSeconds >= settings.minSessionDurationSeconds ||
        (actualSeconds > 0 && finalizeHabitWork(activeSession, actualSeconds).length > 0))) {
      reviewId = `focus_${activeSession.sessionId}_${activeSession.startedAt}`;
      const sessionRecord: NewFocusSessionInput = {
        recordId: reviewId,
        focusRunId: activeSession.sessionId,
        mode: activeSession.mode,
        phase: "focus",
        startedAt: new Date(activeSession.startedAt).toISOString(),
        endedAt: new Date(now).toISOString(),
        durationSeconds: actualSeconds,
        targetDurationSeconds: activeSession.targetDurationSeconds,
        completed,
        focusCyclesCompleted: completed ? 1 : 0,
        taskId: activeSession.taskId,
        taskTitle: activeSession.taskTitle,
        segmentId: activeSession.segmentId,
        segmentName: activeSession.segmentName,
        subject: activeSession.subject,
        categoryId: activeSession.categoryId ?? null,
        attributedDayId: activeSession.attributedDayId || getAttributedDayId(),
        notes: activeSession.notes,
        distractions: activeSession.distractions,
      };

      // Prompt for quality rating
      setPendingRatingSession(sessionRecord);
    }

    // Determine next phase
    let nextPhase: FocusPhase = "focus";
    let nextTargetSeconds = settings.pomodoroFocusDuration * 60;
    let nextRound = activeSession.round;
    let completedFocusCycles = (activeSession.completedFocusCycles ?? 0) + (wasFocus ? 1 : 0);
    let completedBreakCycles = (activeSession.completedBreakCycles ?? 0) + (wasFocus ? 0 : 1);

    const nextBreak = wasFocus ? breakAfterFocus(activeSession, settings) : null;
    if (nextBreak) {
      nextPhase = nextBreak.phase;
      nextTargetSeconds = nextBreak.seconds;
      nextRound = nextBreak.nextRound;
    } else {
      nextTargetSeconds = focusCycleSeconds(activeSession, settings);
      if (activeSession.phase === 'longBreak') completedFocusCycles = 0;
    }

    const shouldRun = automatic ? settings.autoAdvanceTimer : activeSession.status === 'running';
    const canContinueFocus = canRunFocusWithoutTarget(activeSession, settings.allowUnlinkedFocus);
    const nextStatus = shouldRun && (nextPhase !== 'focus' || canContinueFocus) ? "running" : "paused";
    const isUnlinkedNextFocus = nextPhase === 'focus' && !hasFocusTarget(activeSession);
    const nextSession: ActiveFocusSession = {
      ...activeSession,
      taskRunTotals: accumulateTaskRun(activeSession, actualSeconds),
      phase: nextPhase,
      startedAt: now,
      phaseStartedAt: now,
      taskWork: [],
      habitWork: [],
      habitElapsedAtLink: 0,
      taskElapsedAtLink: 0,
      status: nextStatus,
      targetDurationSeconds: nextTargetSeconds,
      elapsedSeconds: 0,
      lastTickAt: now,
      round: nextRound,
      completedFocusCycles,
      completedBreakCycles,
      durationOverride: false,
      ...(isUnlinkedNextFocus ? unlinkedFocusCategoryFields() : {}),
    };

    if (!wasFocus) void acknowledgeAlert(cycleBreakEndAlertId(activeSession));
    if (!persistActiveSession(holdCycleBreakForReview(nextSession, reviewId), now)) return false;
    if (nextPhase === 'focus' && shouldRun && !canContinueFocus && typeof window !== "undefined") {
      toast.info('Break finished — choose an item to start your next focus round.');
      window.dispatchEvent(new Event('karmyatra:choose-focus-task'));
    }
    if (automatic && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("karmyatra:focus-phase-complete", {
        detail: {
          sessionId: activeSession.sessionId,
          phase: activeSession.phase,
          startedAt: activeSession.startedAt,
          round: activeSession.round,
          completedFocusCycles: activeSession.completedFocusCycles,
          nextPhase,
          nextTargetSeconds,
          autoAdvance: settings.autoAdvanceTimer,
        },
      }));
    }
    return true;
  };

  // User actions
  const activateSessionAmbientFromGesture = () => {
    ambientPlaybackStartedThisRunRef.current = true;
    if (!isDesktopApp()) void webAlertAudio.activate();
    if (!shouldStartAmbient(currentSound, settings.soundEnabled, ambientMutedRef.current)) return;
    void focusAudio.resumeFromUserGesture().then((ready) => {
      if (ready && shouldStartAmbient(currentSound, settings.soundEnabled, ambientMutedRef.current)) {
        focusAudio.playMix(currentMix, settings.soundVolume);
      }
    });
  };

  const focusBlockedByChill = () => {
    if (!getChill() && !remoteChillRef.current) return false;
    toast.warning(END_BREAK_BEFORE_FOCUS, { id: 'focus-blocked-by-chill' });
    return true;
  };

  const startTimer = (mode?: FocusMode, targetMins?: number) => {
    if (queuePause.current || focusBlockedByChill()) return;
    const activeSession = getActiveSession();
    if (activeSession?.status === 'running') return;
    if (hasStartedFocus(activeSession)) { resumeTimer(); return; }
    const queuedTarget = !activeSession?.taskId && !activeSession?.focusHabit && !activeSession?.focusQueueAtEnd
      ? activeSession?.focusQueue?.find(isPendingFocusTarget) : undefined;
    const hasTarget = Boolean(activeSession?.taskId || activeSession?.focusHabit || queuedTarget);
    if (!hasTarget && !settings.allowUnlinkedFocus) {
      toast.warning('Choose something to focus on first.');
      window.dispatchEvent(new Event('karmyatra:choose-focus-task'));
      return;
    }
    if (targetMins !== undefined && (!Number.isFinite(targetMins) || targetMins <= 0)) return;
    if (shouldStartAmbient(currentSound, settings.soundEnabled, ambientMutedRef.current)) setSoundPlaying(true);
    activateSessionAmbientFromGesture();
    const selectedMode = mode || activeSession?.mode || lastFocusMode;
    const sameTechnique = activeSession?.mode === selectedMode;
    const configuredSeconds = sameTechnique ? activeSession.targetDurationSeconds : 0;
    const durationSeconds = targetMins !== undefined ? targetMins * 60
      : selectedMode === 'flow' ? 0
      : configuredSeconds || focusCycleSeconds({ mode: selectedMode, round: 1 }, settings);

    const now = Date.now();
    const resolvedQueuedFields = queuedTarget
      ? {
          ...focusTaskFields(queuedTarget),
          subject: resolveCategoryName(queuedTarget.categoryId),
        }
      : {};
    const unlinkedAttribution = !hasTarget ? unlinkedFocusCategoryFields() : {};
    const newSession: ActiveFocusSession = {
      schemaVersion: 1,
      sessionId: `sess_${now}_${Math.random().toString(36).substring(2, 7)}`,
      mode: selectedMode,
      phase: "focus",
      status: "running",
      startedAt: now,
      phaseStartedAt: now,
      taskWork: [],
      habitWork: [],
      habitElapsedAtLink: 0,
      taskElapsedAtLink: 0,
      targetDurationSeconds: durationSeconds,
      durationOverride: targetMins !== undefined || (sameTechnique && Boolean(activeSession.durationOverride)),
      focusDurationOverrideSeconds: sameTechnique ? activeSession.focusDurationOverrideSeconds : undefined,
      breakDurationOverrideSeconds: sameTechnique ? activeSession.breakDurationOverrideSeconds : undefined,
      elapsedSeconds: 0,
      lastTickAt: now,
      round: 1,
      completedFocusCycles: activeSession?.completedFocusCycles ?? 0,
      completedBreakCycles: activeSession?.completedBreakCycles ?? 0,
      focusQueue: activeSession?.focusQueue ?? [],
      queuePriorTaskSeconds: activeSession?.queuePriorTaskSeconds,
      focusQueueAtEnd: activeSession?.focusQueueAtEnd,
      focusHabit: activeSession?.focusHabit ?? null,
      taskId: activeSession?.taskId ?? null,
      taskTitle: activeSession?.taskTitle ?? null,
      segmentId: activeSession?.segmentId ?? null,
      segmentName: activeSession?.segmentName ?? null,
      subject: activeSession ? (activeSession.subject ?? null) : null,
      categoryId: activeSession ? (activeSession.categoryId ?? null) : null,
      ...resolvedQueuedFields,
      ...unlinkedAttribution,
      attributedDayId: focusStartDay(activeSession, getAttributedDayId()),
      notes: activeSession?.notes || "",
      distractions: activeSession?.distractions || [],
      focusAlertPolicy: activeSession?.focusAlertPolicy,
      breakAlertPolicy: activeSession?.breakAlertPolicy,
      flowAlertIntervalMinutes: activeSession?.flowAlertIntervalMinutes,
      deviceId: CLIENT_DEVICE_ID,
      deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent : "Browser",
      lastHeartbeat: now,
    };

    persistActiveSession(newSession);

    // Request notification permission if not yet decided
    if (settings.notificationsEnabled) {
      void requestFocusNotificationPermission().catch(() => {});
    }
  };

  const pauseTimerAt = (now: number) => {
    const activeSession = getActiveSession();
    if (!activeSession || activeSession.status !== "running") return true;
    const updated = pauseFocusClock(activeSession, now);
    return persistActiveSession(updated, updated.lastTickAt);
  };

  const pauseTimer = () => pauseTimerAt(Date.now());

  const openFocusQueue = async (owner: string) => {
    if (queuePause.current) return false;
    const hold: { owner: string; phase?: string } = { owner };
    queuePause.current = hold;
    try {
      const opened = await withTimerOwnership(() => {
        if (queuePause.current !== hold) return false;
        const session = getActiveSession();
        if (session?.phase !== 'focus' || session.status !== 'running' || remoteFocusRef.current) return true;
        if (!pauseTimerAt(Date.now())) return false;
        hold.phase = focusPhaseIdentity(session);
        try { sessionStorage.setItem(queuePauseKey, hold.phase); }
        catch { /* The current tab still owns the pause until the queue closes. */ }
        return true;
      });
      if (opened && queuePause.current === hold) return true;
    } catch (error) { reportOwnershipError(error); }
    if (queuePause.current === hold) queuePause.current = undefined;
    return false;
  };

  const closeFocusQueue = (owner: string) => {
    const hold = queuePause.current;
    if (!hold || hold.owner !== owner) return;
    queuePause.current = undefined;
    if (hold.phase) releaseQueuePause(hold.phase);
  };

  const releaseQueuePause = (phase: string) => {
    runTimerAction(() => {
      const session = getActiveSession();
      if (queuePause.current) return;
      const resumed = session && !remoteFocusRef.current && !remoteChillRef.current && !getChill()
        ? resumeFocusQueueClock(session, phase, Date.now()) : null;
      if (resumed && !persistActiveSession(resumed, resumed.lastTickAt)) return;
      try { if (sessionStorage.getItem(queuePauseKey) === phase) sessionStorage.removeItem(queuePauseKey); }
      catch { /* A restricted WebView may not provide tab storage. */ }
    });
  };

  useEffect(() => {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type !== 'reload') return;
    try {
      const phase = sessionStorage.getItem(queuePauseKey);
      if (phase) releaseQueuePause(phase);
    } catch { /* Reload recovery is best effort when tab storage is unavailable. */ }
  }, [queuePauseKey]);

  useEffect(() => {
    if (chill) {
      if (activeSessionRef.current?.status === 'running') pauseTimerAt(chill.startedAt);
      setSoundPlaying(false);
    }
  }, [chill?.id, activeSession?.status]);

  const prepareChillAlerts = (options: ChillAlertOptions) => {
    if (!isDesktopApp()) void webAlertAudio.activate();
    if (options.chime && settings.soundEnabled) {
      void focusAudio.resumeFromUserGesture().then(ready => {
        if (!ready) toast.warning('Sound is blocked. Break reminders will still appear in the app.', { id: 'chill-audio-blocked' });
      });
    }
    if (options.notification && settings.notificationsEnabled) {
      void requestFocusNotificationPermission().then(granted => {
        if (!granted) toast.warning('Allow notifications in your browser or system settings to receive Break alerts in the background.', { id: 'chill-notifications-blocked' });
      }).catch(() => {});
    }
  };

  const startChill = (options: ChillOptions) => {
    const error = breakStartBlockedReason(getActiveSession(), remoteFocusRef.current, remoteChillRef.current);
    chillTimer.setBreakStartError(error);
    if (error) {
      toast.warning(error, { id: 'break-start-blocked' });
      return false;
    }
    if (!chillTimer.startChill(options, Date.now())) return false;
    setSoundPlaying(false);
    if (chillTimer.chillSound !== 'none' && !options.chime) void focusAudio.resumeFromUserGesture();
    prepareChillAlerts(options);
    return true;
  };

  const resumeTimer = () => {
    if (queuePause.current || focusBlockedByChill()) return;
    const activeSession = getActiveSession();
    if (!activeSession || activeSession.status === "running" || activeSession.reviewHold) return;
    if (!hasStartedFocus(activeSession)) { startTimer(); return; }
    if (!canRunFocusWithoutTarget(activeSession, settings.allowUnlinkedFocus)) {
      toast.warning('Choose something to focus on first.');
      window.dispatchEvent(new Event('karmyatra:choose-focus-task'));
      return;
    }
    if (settings.notificationsEnabled) void requestFocusNotificationPermission().catch(() => {});
    if (activeSession.phase === "focus") {
      if (shouldStartAmbient(currentSound, settings.soundEnabled, ambientMutedRef.current)) setSoundPlaying(true);
      activateSessionAmbientFromGesture();
    }
    const now = Date.now();
    const prepared = !hasStartedFocus(activeSession);
    const isUnlinkedFocus = activeSession.phase === 'focus' && !hasFocusTarget(activeSession);
    const updated: ActiveFocusSession = {
      ...activeSession,
      ...(isUnlinkedFocus ? unlinkedFocusCategoryFields() : {}),
      status: "running",
      startedAt: prepared ? now : activeSession.startedAt,
      phaseStartedAt: prepared ? now : (activeSession.phaseStartedAt ?? activeSession.startedAt),
      attributedDayId: focusStartDay(activeSession, getAttributedDayId()),
      lastTickAt: now,
    };
    persistActiveSession(updated);
  };

  const setTargetDuration = (targetMins: number, breakMins?: number) => {
    if (!Number.isFinite(targetMins) || targetMins <= 0) return;
    if (breakMins !== undefined && (!Number.isFinite(breakMins) || breakMins <= 0)) return;
    const selectedMode = activeSession?.mode || lastFocusMode;
    const now = Date.now();
    const base: ActiveFocusSession = activeSession ?? {
      schemaVersion: 1,
      sessionId: `sess_${now}_${Math.random().toString(36).substring(2, 7)}`,
      mode: selectedMode,
      phase: "focus",
      status: "paused",
      startedAt: now,
      phaseStartedAt: now,
      taskWork: [],
      habitWork: [],
      habitElapsedAtLink: 0,
      taskElapsedAtLink: 0,
      targetDurationSeconds: targetMins * 60,
      elapsedSeconds: 0,
      lastTickAt: now,
      round: 1,
      completedFocusCycles: 0,
      completedBreakCycles: 0,
      taskId: null,
      taskTitle: null,
      segmentId: null,
      segmentName: null,
      ...unlinkedFocusCategoryFields(),
      notes: "",
      distractions: [],
      deviceId: CLIENT_DEVICE_ID,
      deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent : "Browser",
      lastHeartbeat: now,
    };
    const updated: ActiveFocusSession = {
      ...base,
      taskRunTotals: accumulateTaskRun(base, getElapsedSeconds(base, now)),
      startedAt: now,
      phaseStartedAt: now,
      taskWork: [],
      habitWork: [],
      habitElapsedAtLink: 0,
      taskElapsedAtLink: 0,
      targetDurationSeconds: targetMins * 60,
      elapsedSeconds: 0,
      lastTickAt: now,
      status: "paused",
      durationOverride: true,
      focusDurationOverrideSeconds: base.mode === "flow" ? undefined : targetMins * 60,
      breakDurationOverrideSeconds: breakMins === undefined ? base.breakDurationOverrideSeconds : breakMins * 60,
    };
    if (!persistActiveSession(updated)) return;
    setRemainingSeconds(updated.phase === 'focus' ? 0 : targetMins * 60);
  };

  const restartPhase = () => {
    if (!activeSession || focusBlockedByChill()) return;
    if (activeSession.phase !== 'focus') void acknowledgeAlert(cycleBreakEndAlertId(activeSession));
    const updated: ActiveFocusSession = {
      ...activeSession,
      taskRunTotals: accumulateTaskRun(activeSession, getElapsedSeconds(activeSession)),
      elapsedSeconds: 0,
      lastTickAt: Date.now(),
      startedAt: Date.now(),
      phaseStartedAt: Date.now(),
      taskWork: [],
      habitWork: [],
      habitElapsedAtLink: 0,
      taskElapsedAtLink: 0,
    };
    if (!persistActiveSession(updated)) return;
    setRemainingSeconds(activeSession.phase === 'focus' ? 0 : activeSession.targetDurationSeconds);
  };

  const addFiveMinutes = () => {
    if (!activeSession) return;
    const elapsed = getElapsedSeconds(activeSession);
    const updated: ActiveFocusSession = {
      ...activeSession,
      targetDurationSeconds: adjustedPhaseTarget(activeSession.targetDurationSeconds, elapsed, 300),
      durationOverride: true,
    };
    persistActiveSession(updated);
    if (activeSession.phase !== 'focus') {
      setRemainingSeconds(breakDisplayValue(updated.targetDurationSeconds, elapsed, !settings.autoAdvanceTimer));
    }
    toast.success("+5 minutes added to timer");
  };

  const removeFiveMinutes = () => {
    if (!activeSession || activeSession.mode === "flow" || focusBlockedByChill()) return;
    const elapsed = getElapsedSeconds(activeSession);
    const targetDurationSeconds = adjustedPhaseTarget(activeSession.targetDurationSeconds, elapsed, -300);
    if (targetDurationSeconds >= activeSession.targetDurationSeconds) return;
    persistActiveSession({ ...activeSession, targetDurationSeconds, durationOverride: true });
    setRemainingSeconds(activeSession.phase === 'focus' ? Math.round(elapsed) : Math.max(1, Math.ceil(targetDurationSeconds - elapsed)));
    toast.success("Up to 5 minutes removed from timer");
  };

  const skipPhase = () => {
    const current = getActiveSession();
    if (current) handlePhaseComplete(focusPhaseIdentity(current), false);
  };

  const endEarly = () => {
    const activeSession = getActiveSession();
    if (!activeSession || activeSession.reviewHold) return;
    const now = Date.now();
    const actualSeconds = Math.round(getElapsedSeconds(activeSession, now));

    // Check minimum duration
    if (
      activeSession.phase === "focus" &&
      (actualSeconds >= settings.minSessionDurationSeconds || (actualSeconds > 0 && finalizeHabitWork(activeSession, actualSeconds).length > 0))
    ) {
      const record: NewFocusSessionInput = {
        recordId: `focus_${activeSession.sessionId}_${activeSession.startedAt}`,
        focusRunId: activeSession.sessionId,
        mode: activeSession.mode,
        phase: "focus",
        startedAt: new Date(activeSession.startedAt).toISOString(),
        endedAt: new Date().toISOString(),
        durationSeconds: actualSeconds,
        targetDurationSeconds: activeSession.targetDurationSeconds,
        completed: activeSession.mode !== 'flow' && actualSeconds >= activeSession.targetDurationSeconds,
        taskId: activeSession.taskId,
        taskTitle: activeSession.taskTitle,
        segmentId: activeSession.segmentId,
        segmentName: activeSession.segmentName,
        subject: activeSession.subject,
        categoryId: activeSession.categoryId ?? null,
        attributedDayId: activeSession.attributedDayId || getAttributedDayId(),
        notes: activeSession.notes,
        distractions: activeSession.distractions,
      };
      setPendingRatingSession(record);
    } else if (activeSession.phase === "focus") {
      toast.info(
        `Session under ${settings.minSessionDurationSeconds}s was not recorded.`
      );
    }

    const focusQueue = normalizeFocusQueue(activeSession.focusQueue);
    const target = focusQueue.find(item => item.taskId === activeSession.taskId && isPendingFocusTarget(item));
    const draft = focusQueue.length ? {
      ...getSessionForNotes(true), ...focusTaskFields(target), focusQueue, focusQueueAtEnd: activeSession.focusQueueAtEnd,
      mode: activeSession.mode,
      targetDurationSeconds: activeSession.mode === 'flow' ? 0 : focusCycleSeconds(activeSession, settings),
      focusDurationOverrideSeconds: activeSession.focusDurationOverrideSeconds,
      breakDurationOverrideSeconds: activeSession.breakDurationOverrideSeconds,
      queuePriorTaskSeconds: rolloverFocusQueueProgress(activeSession, focusQueue, actualSeconds),
    } : null;
    if (activeSession.phase !== 'focus') void acknowledgeAlert(cycleBreakEndAlertId(activeSession));
    if (persistActiveSession(draft, now)) {
      setSoundPlaying(false);
      window.dispatchEvent(new Event('karmyatra:focus-session-ended'));
    }
  };

  const switchMode = (newMode: FocusMode) => {
    const now = Date.now();

    if (!activeSession) {
      const targetMins =
        newMode === "flow"
          ? 0
          : newMode === "ultradian"
          ? settings.ultradianFocusDuration
          : settings.pomodoroFocusDuration;

      const fresh: ActiveFocusSession = {
        schemaVersion: 1,
        sessionId: `sess_${now}_${Math.random().toString(36).substring(2, 7)}`,
        mode: newMode,
        phase: "focus",
        status: "paused",
        startedAt: now,
      phaseStartedAt: now,
      taskWork: [],
      habitWork: [],
      habitElapsedAtLink: 0,
      taskElapsedAtLink: 0,
        targetDurationSeconds: targetMins * 60,
        elapsedSeconds: 0,
        lastTickAt: now,
        round: 1,
        completedFocusCycles: 0,
        completedBreakCycles: 0,
        taskId: null,
        taskTitle: null,
        segmentId: null,
        segmentName: null,
        ...unlinkedFocusCategoryFields(),
        attributedDayId: getAttributedDayId(),
        notes: "",
        distractions: [],
        deviceId: CLIENT_DEVICE_ID,
        deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent : "Browser",
        lastHeartbeat: now,
      };
      persistActiveSession(fresh);
      toast.info(`Switched to ${newMode === "flow" ? "Flow State" : newMode} mode`);
      return;
    }

    if (activeSession.mode === newMode) return;
    // A paused initial configuration can change technique; an ongoing cycle cannot.
    if (!canChangeFocusMode(activeSession)) {
      toast.info("End the current session before changing technique.");
      return;
    }

    // If session has elapsed focus time, record it before switching
    const actualSeconds = Math.round(getElapsedSeconds(activeSession, now));

    if (
      activeSession.phase === "focus" &&
      (actualSeconds >= settings.minSessionDurationSeconds || (actualSeconds > 0 && finalizeHabitWork(activeSession, actualSeconds).length > 0))
    ) {
      const record: NewFocusSessionInput = {
        recordId: `focus_${activeSession.sessionId}_${activeSession.startedAt}`,
        focusRunId: activeSession.sessionId,
        mode: activeSession.mode,
        phase: "focus",
        startedAt: new Date(activeSession.startedAt).toISOString(),
        endedAt: new Date().toISOString(),
        durationSeconds: actualSeconds,
        targetDurationSeconds: activeSession.targetDurationSeconds,
        completed: false,
        taskId: activeSession.taskId,
        taskTitle: activeSession.taskTitle,
        segmentId: activeSession.segmentId,
        segmentName: activeSession.segmentName,
        subject: activeSession.subject,
        categoryId: activeSession.categoryId ?? null,
        attributedDayId: activeSession.attributedDayId || getAttributedDayId(),
        notes: activeSession.notes,
        distractions: activeSession.distractions,
      };
      setPendingRatingSession(record);
      toast.info(`Saved ${Math.round(actualSeconds / 60)}m from prior mode.`);
    }

    const targetMins =
      newMode === "flow"
        ? 0
        : newMode === "ultradian"
        ? settings.ultradianFocusDuration
        : settings.pomodoroFocusDuration;

    const next: ActiveFocusSession = {
      ...activeSession,
      mode: newMode,
      taskRunTotals: accumulateTaskRun(activeSession, actualSeconds),
      startedAt: now,
      phaseStartedAt: now,
      taskWork: [],
      habitWork: [],
      habitElapsedAtLink: 0,
      taskElapsedAtLink: 0,
      phase: "focus",
      status: "paused",
      targetDurationSeconds: targetMins * 60,
      elapsedSeconds: 0,
      lastTickAt: now,
      round: 1,
      completedFocusCycles: 0,
      completedBreakCycles: 0,
      durationOverride: false,
      focusDurationOverrideSeconds: undefined,
      breakDurationOverrideSeconds: undefined,
    };
    persistActiveSession(next);
  };

  const setLinkedTask = (
    taskId: string | null,
    taskTitle: string | null,
    segmentId: string | null = null,
    segmentName: string | null = null,
    categoryId: string | null = null,
    focusQueue?: FocusTaskTarget[]
  ) => {
    const activeSession = getActiveSession();
    if (!taskId && activeSession?.phase === 'focus' && activeSession.status === 'running' && !activeSession.focusHabit && !settings.allowUnlinkedFocus) {
      toast.warning('Choose another task before continuing focus.');
      return false;
    }
    const base: ActiveFocusSession = activeSession ?? {
      schemaVersion: 1,
      sessionId: `sess_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      mode: lastFocusMode,
      phase: "focus",
      status: "paused",
      startedAt: Date.now(),
      phaseStartedAt: Date.now(),
      taskWork: [],
      habitWork: [],
      habitElapsedAtLink: 0,
      taskElapsedAtLink: 0,
      targetDurationSeconds: lastFocusMode === 'flow' ? 0 : (lastFocusMode === 'ultradian' ? settings.ultradianFocusDuration : settings.pomodoroFocusDuration) * 60,
      elapsedSeconds: 0,
      lastTickAt: Date.now(),
      round: 1,
      completedFocusCycles: 0,
      completedBreakCycles: 0,
      taskId: null,
      taskTitle: null,
      segmentId: null,
      segmentName: null,
      ...unlinkedFocusCategoryFields(),
      attributedDayId: getAttributedDayId(),
      notes: "",
      distractions: [],
      deviceId: CLIENT_DEVICE_ID,
      deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent : "Browser",
      lastHeartbeat: Date.now(),
    };
    const now = Date.now();
    const linkedCategory = categoryId
      ? (allCategoriesRef.current.find((c) => c.id === categoryId) ?? activeCategoriesRef.current.find((c) => c.id === categoryId) ?? null)
      : null;
    const unlinkingToUncategorized = !taskId && !base.focusHabit;
    const updated: ActiveFocusSession = {
      ...base,
      ...(base.taskId !== taskId && base.phase === 'focus' ? { ...rebaseTaskSwitch(base, getElapsedSeconds(base, now), now), activeIntervals: activeFocusIntervals(base, now) } : {}),
      ...(focusQueue ? { focusQueue: normalizeFocusQueue(focusQueue) } : {}),
      taskId,
      focusQueueAtEnd: false,
      taskTitle,
      segmentId,
      segmentName,
      ...(unlinkingToUncategorized
        ? unlinkedFocusCategoryFields()
        : categoryId !== undefined
          ? { categoryId, subject: (linkedCategory?.name ?? null) as FocusSubject | null }
          : {}),
    };
    if (!persistActiveSession(updated)) return false;
    toast.success(taskId ? `Linked to "${taskTitle}"` : "Task unlinked");
    return true;
  };

  const startFocusTask = (target: FocusTaskTarget) => withTimerOwnership(() => {
    const active = getActiveSession();
    if (queuePause.current || focusBlockedByChill() || remoteFocusRef.current ||
      active?.status === 'running' || (active && active.phase !== 'focus')) {
      throw new Error('Finish or pause the current timer before starting this task.');
    }
    if (!isPendingFocusTarget(target)) throw new Error('This task is no longer available.');
    if (!setLinkedTask(target.taskId, target.taskTitle, target.segmentId, target.segmentName, target.categoryId)) {
      throw new Error('Could not link this task to Focus.');
    }
    startTimer();
    return getActiveSession()?.status === 'running';
  });

  const toggleFocusTask = (target: FocusTaskTarget) => runTimerAction(() => {
    const active = getActiveSession();
    if (active?.taskId === target.taskId && active.phase === 'focus' && active.status === 'running') {
      pauseTimerAt(Date.now());
      return;
    }
    if (queuePause.current) {
      toast.warning('Close the focus queue before starting focus.');
      return;
    }
    if (focusBlockedByChill()) return;
    if (remoteFocusRef.current) {
      toast.warning('Finish or pause the timer on your other device before starting this task.');
      return;
    }
    if (active && active.phase !== 'focus') {
      toast.warning('Finish or skip your current break before focusing on a task.');
      return;
    }
    if (active?.reviewHold) {
      toast.warning('Complete the pending focus review before starting this task.');
      return;
    }
    if (!isPendingFocusTarget(target)) {
      toast.warning('This task is no longer available.');
      return;
    }
    if (!active || active.taskId !== target.taskId) {
      if (!setLinkedTask(target.taskId, target.taskTitle, target.segmentId, target.segmentName, target.categoryId)) return;
    }
    const updated = getActiveSession();
    if (updated?.status !== 'running') {
      if (hasStartedFocus(updated)) resumeTimer();
      else startTimer();
    }
  });

  const setFocusQueue = (queue: FocusTaskTarget[], currentId?: string | null) => {
    const clean = normalizeFocusQueue(queue);
    const target = clean.find(task => task.taskId === currentId) ?? clean.find(isPendingFocusTarget);
    return setLinkedTask(target?.taskId ?? null, target?.taskTitle ?? null, target?.segmentId, target?.segmentName, target?.categoryId ?? null, clean);
  };

  const saveFocusQueueDraft = (owner: string, base: FocusTaskTarget[], draft: FocusTaskTarget[], chooseId?: string) => withTimerOwnership(() => {
    if (queuePause.current?.owner !== owner) return false;
    const session = getActiveSession() ?? getSessionForNotes();
    const focusQueue = mergeFocusQueueDraft(base, draft, normalizeFocusQueue(session.focusQueue));
    if (chooseId && !focusQueue.some(target => target.taskId === chooseId && isPendingFocusTarget(target))) {
      toast.error('That task is no longer in the queue.');
      return false;
    }
    if (focusQueue.length >= FOCUS_QUEUE_LIMIT && draft.some(target =>
        !base.some(previous => previous.taskId === target.taskId) && !focusQueue.some(item => item.taskId === target.taskId))) {
      toast.warning('The Focus queue is full. Remove an item before saving.');
      return false;
    }
    if (chooseId || (!hasStartedFocus(session) && !session.taskId && !session.focusHabit && focusQueue.some(isPendingFocusTarget))) {
      return setFocusQueue(focusQueue, chooseId) === true;
    }
    return persistActiveSession({ ...session, focusQueue });
  });

  const appendFocusQueueTask = (target: FocusTaskTarget) => withTimerOwnership(() => {
    const session = getActiveSession() ?? getSessionForNotes();
    const queue = normalizeFocusQueue(session.focusQueue);
    if (queue.some(item => item.taskId === target.taskId) || session.taskId === target.taskId) return 'queued';
    if (queue.length >= FOCUS_QUEUE_LIMIT) return 'full';
    return persistActiveSession({ ...session, focusQueue: normalizeFocusQueue([...queue, target]), focusQueueAtEnd: false }) ? 'queued' : 'error';
  });

  const selectFocusQueueTarget = (taskId: string) => runTimerAction(() => {
    const target = getActiveSession()?.focusQueue?.find(item => item.taskId === taskId && isPendingFocusTarget(item));
    if (target) setLinkedTask(target.taskId, target.taskTitle, target.segmentId, target.segmentName, target.categoryId);
  });

  const taskId = activeSession?.taskId;
  const isGoalTarget = Boolean(taskId?.startsWith('goal:'));
  const linkedTask = taskId && !isGoalTarget && !taskId.startsWith('habit:') ? getTaskById(taskId) : undefined;
  const linkedGoal = isGoalTarget ? goals.find((goal) => goal.id === taskId!.slice(5)) : undefined;
  const targetUnavailable = Boolean(
    taskId && (
      isGoalTarget
        ? (!goalsLoading && (!linkedGoal || linkedGoal.status !== 'active'))
        : (!tasksLoading && !taskId.startsWith('habit:') && (
            linkedTask?.status === 'finished' ||
            linkedTask?.status === 'dropped' ||
            (!linkedTask && activeSession?.status === 'running')
          ))
    )
  );
  useEffect(() => {
    if (!taskId || !targetUnavailable) return;
    runTimerAction(() => {
      const session = getActiveSession();
      if (session?.taskId !== taskId || remoteFocusRef.current) return;
      const isGoal = taskId.startsWith('goal:');
      const currentTask = !isGoal && !taskId.startsWith('habit:') ? getTaskById(taskId) : undefined;
      const currentGoal = isGoal ? goals.find((goal) => goal.id === taskId.slice(5)) : undefined;
      const stillActive = isGoal
        ? Boolean(currentGoal && currentGoal.status === 'active')
        : Boolean(currentTask && currentTask.status === 'pending');
      if (stillActive) return;

      const currentStatus = isGoal ? currentGoal?.status : currentTask?.status;
      const reason: ActiveTaskUnavailableReason = isGoal
        ? (currentStatus === 'completed' ? 'completed' : 'removed')
        : (currentStatus === 'finished' ? 'completed' : currentStatus === 'dropped' ? 'dropped' : 'removed');

      const { queue, next } = completeFocusQueueTarget(normalizeFocusQueue(session.focusQueue), taskId, isPendingFocusTarget);
      const now = Date.now();
      const transition = planActiveTaskUnavailable(
        session,
        next,
        queue,
        settings.allowUnlinkedFocus,
        now,
        resolveCategoryName(next?.categoryId),
        reason,
      );
      if (persistActiveSession(transition.nextSession, now)) {
        if (next && transition.pausedForTarget) {
          toast.info(`Task completed. Focus paused — "${next.taskTitle}" is ready next.`);
        } else if (next) {
          toast.info(`Up next: ${next.taskTitle}`);
        } else if (transition.pausedForTarget) {
          toast.info('Task completed. Focus paused — choose another item to continue.');
          window.dispatchEvent(new Event('karmyatra:choose-focus-task'));
        } else if (session.phase === 'focus' && settings.allowUnlinkedFocus && !session.focusHabit) {
          toast.info('Task completed. Continuing unattached focus under Uncategorized.');
        } else {
          toast.info('No later tasks in the Focus queue.');
        }
      }
    });
  }, [taskId, targetUnavailable, getActiveSession, getTaskById, goals, isPendingFocusTarget, persistActiveSession, remoteConflict, resolveCategoryName, settings.allowUnlinkedFocus]);

  // If unattached focus is turned off while a running focus timer has no linked item,
  // pause immediately so unlinked work cannot keep ticking past the policy change.
  const runningUnlinkedFocus = Boolean(
    activeSession?.phase === 'focus' &&
    activeSession.status === 'running' &&
    !hasFocusTarget(activeSession),
  );
  useEffect(() => {
    if (settings.allowUnlinkedFocus || !runningUnlinkedFocus || remoteFocusRef.current) return;
    runTimerAction(() => {
      const session = getActiveSession();
      const paused = pauseUnlinkedFocusIfDisallowed(session, settings.allowUnlinkedFocus, Date.now());
      if (paused && persistActiveSession(paused, paused.lastTickAt)) {
        toast.info('Unattached focus is off. Focus paused — choose an item to continue.');
        window.dispatchEvent(new Event('karmyatra:choose-focus-task'));
      }
    });
  }, [settings.allowUnlinkedFocus, runningUnlinkedFocus, getActiveSession, persistActiveSession]);

  // Register lifecycle handlers with DayCycleProvider so Day Closure/Reopen/Start Day
  // keep the focus queue consistent across every entry point without duplicate owners.
  const latestQueueLifecycle = useRef({
    getActiveSession,
    persistActiveSession,
    resolveCategoryName,
    settings,
    lastFocusMode,
  });
  latestQueueLifecycle.current = {
    getActiveSession,
    persistActiveSession,
    resolveCategoryName,
    settings,
    lastFocusMode,
  };
  useEffect(() => {
    const restoreQueue = (snapshot: SavedFocusQueueSnapshot | null | undefined, dateId: string) => {
      const ctx = latestQueueLifecycle.current;
      const session = ctx.getActiveSession();
      if (!shouldRestoreFocusQueue(session, snapshot) || !snapshot) return;
      const mode = ctx.lastFocusMode;
      const durationSeconds = mode === 'flow'
        ? 0
        : (mode === 'ultradian' ? ctx.settings.ultradianFocusDuration : ctx.settings.pomodoroFocusDuration) * 60;
      const nextSession = applyRestoredFocusQueue(session, snapshot, () =>
        createPreparedFocusSession({
          now: Date.now(),
          sessionId: `sess_${Date.now()}`,
          durationSeconds,
          subject: null,
          categoryId: null,
          mode,
          attributedDayId: dateId,
          deviceId: CLIENT_DEVICE_ID,
          deviceLabel: typeof navigator !== 'undefined' ? navigator.userAgent : 'Browser',
        }),
      );
      if (nextSession.categoryId) {
        nextSession.subject = ctx.resolveCategoryName(nextSession.categoryId);
      }
      if (ctx.persistActiveSession(nextSession)) {
        const count = nextSession.focusQueue?.length ?? 0;
        toast.info(`Day reopened — restored ${count} queued task${count === 1 ? '' : 's'}.`);
      }
    };
    const clearPreviousDayQueue = (startingDateId: string) => {
      const ctx = latestQueueLifecycle.current;
      const session = ctx.getActiveSession();
      if (!session || !shouldClearQueueOnStartDay(session, startingDateId)) return;
      const cleared = applyStartDayQueueClear(session, startingDateId);
      ctx.persistActiveSession(cleared);
    };
    registerFocusQueueLifecycle({ restoreQueue, clearPreviousDayQueue });
    return () => registerFocusQueueLifecycle(null);
  }, [registerFocusQueueLifecycle]);

  const setCategory = (categoryId: string | null) => {
    if (!activeSession) return;
    const matched = categoryId
      ? (allCategoriesRef.current.find((c) => c.id === categoryId) ?? activeCategoriesRef.current.find((c) => c.id === categoryId) ?? null)
      : null;
    const updated: ActiveFocusSession = {
      ...activeSession,
      categoryId,
      subject: (matched?.name ?? null) as FocusSubject | null,
    };
    persistActiveSession(updated);
  };

  const setSubject = (subject: FocusSubject | null) => {
    if (!activeSession) return;
    const updated: ActiveFocusSession = {
      ...activeSession,
      subject,
    };
    persistActiveSession(updated);
  };

  const getSessionForNotes = (fresh = false) => {
    const stored = fresh ? null : getActiveSession();
    if (stored) return stored;
    const now = Date.now();
    return createPreparedFocusSession({
      now,
      sessionId: `sess_${now}_${Math.random().toString(36).substring(2, 7)}`,
      mode: lastFocusMode,
      durationSeconds: lastFocusMode === 'flow' ? 0 : (lastFocusMode === 'ultradian' ? settings.ultradianFocusDuration : settings.pomodoroFocusDuration) * 60,
      ...unlinkedFocusCategoryFields(),
      attributedDayId: getAttributedDayId(),
      deviceId: CLIENT_DEVICE_ID,
      deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent : "Browser",
    });
  };

  const setFocusHabit = (target: FocusHabitTarget | null) => {
    const session = getSessionForNotes();
    if (target ? session.focusHabit?.habitId === target.habitId : session.focusHabit === null) return;
    const elapsed = session.phase === 'focus' ? getElapsedSeconds(session) : 0;
    persistActiveSession({
      ...session,
      focusHabit: target,
      habitWork: finalizeHabitWork(session, elapsed),
      habitElapsedAtLink: elapsed,
    });
  };

  const updateNotes = (notes: string) => {
    if (!activeSessionRef.current && !notes) return;
    persistActiveSession({ ...getSessionForNotes(), notes });
  };

  const addDistraction = (thought: string) => {
    if (!thought.trim()) return;
    const session = getSessionForNotes();
    persistActiveSession({ ...session, distractions: [...(session.distractions || []), thought.trim()] });
    toast.success("Thought parked! Keep focusing.");
  };

  const removeDistraction = (idx: number) => {
    const session = activeSessionRef.current;
    if (!session || !Number.isInteger(idx) || idx < 0 || idx >= session.distractions.length) return;
    persistActiveSession({ ...session, distractions: session.distractions.filter((_, index) => index !== idx) });
  };

  // Conflict resolution
  const resolveConflictOverride = () => {
    if (focusBlockedByChill()) return;
    forceFocusTakeover.current = true;
    remoteFocusRef.current = null;
    setRemoteConflict(null);
    if (activeSession) {
      persistActiveSession({
        ...activeSession,
        deviceId: CLIENT_DEVICE_ID,
        lastHeartbeat: Date.now(),
      });
    }
  };

  const resolveConflictAdoptRemote = () => {
    if (focusBlockedByChill()) return;
    if (remoteConflict) {
      forceFocusTakeover.current = true;
      if (persistActiveSession({ ...remoteConflict, deviceId: CLIENT_DEVICE_ID, lastHeartbeat: Date.now() })) {
        remoteFocusRef.current = null;
        setRemoteConflict(null);
      }
    }
  };

  const runTimerAction = (action: () => void) => {
    try {
      void Promise.resolve(withTimerOwnership(action)).catch(reportOwnershipError);
    } catch (error) {
      reportOwnershipError(error);
    }
  };
  function reportOwnershipError(error: unknown) {
    console.error('Could not acquire timer ownership', error);
    toast.error('Could not change the timer. Please try again.', { id: 'timer-ownership-error' });
  }

  return {
    ...breakTimer,
    chill,
    getChill,
    startChill: (options: ChillOptions) => runTimerAction(() => { startChill(options); }),
    breakStartBlockedReason: breakStartBlockedReason(activeSession, remoteConflict, remoteChill),
    focusBlockedByChill,
    startQuickChill: () => runTimerAction(() => { startChill({ ...chillTimer.chillPreferences, mode: 'count-up' }); }),
    updateChillAlerts: (options: Partial<ChillAlertOptions>) => {
      void Promise.resolve(chillTimer.updateChillAlerts(options)).then(updated => {
        if (updated && (options.chime === true || options.notification === true || 'reminderSeconds' in options)) {
          prepareChillAlerts({ chime: updated.chime, notification: options.notification === true && updated.notification });
        }
      }).catch(reportOwnershipError);
    },
    activeSession,
    getActiveSession,
    lastFocusMode,
    assertPausedTimerForDayReview,
    releasePausedTimerForDayReview,
    assertActiveFocusForDayReview,
    releaseActiveFocusForDayReview,
    clearFocusQueue: () => {
      const session = getActiveSession();
      const cleared = clearFocusQueueFromSession(session);
      if (cleared && cleared !== session) {
        persistActiveSession(cleared);
      }
    },
    clockStore,
    getRemainingSeconds: clockStore.getSnapshot,
    currentSound,
    currentMix,
    soundPlaying,
    pendingRatingSession,
    pendingFocusRecords: pendingRatings,
    remoteConflict,
    remoteChill,
    remoteTimerAlerts,
    setCurrentSound: setCurrentSoundFromUser,
    setCurrentMix: setCurrentMixFromUser,
    setSoundPlaying: setSoundPlayingFromUser,
    startTimer: (mode?: FocusMode, targetMins?: number) => runTimerAction(() => startTimer(mode, targetMins)),
    pauseTimer: () => runTimerAction(pauseTimer),
    resumeTimer: () => runTimerAction(resumeTimer),
    setTargetDuration,
    updateSessionAlertPolicy: (kind: 'focus' | 'break', policy: AlertPolicyOverride) => {
      const session = activeSessionRef.current;
      if (session) persistActiveSession({ ...session, [kind === 'focus' ? 'focusAlertPolicy' : 'breakAlertPolicy']: policy });
    },
    restartPhase,
    addFiveMinutes,
    removeFiveMinutes,
    skipPhase: () => runTimerAction(skipPhase),
    endEarly: () => runTimerAction(endEarly),
    switchMode,
    setLinkedTask,
    startFocusTask,
    toggleFocusTask,
    saveFocusQueueDraft,
    appendFocusQueueTask,
    selectFocusQueueTarget,
    openFocusQueue,
    closeFocusQueue,
    setSubject,
    setCategory,
    setFocusHabit,
    adoptLegacyFocusHabit: (target: FocusHabitTarget) => {
      const session = activeSessionRef.current;
      if (!session || session.focusHabit !== undefined || session.taskId !== `habit:${target.habitId}`) return;
      persistActiveSession({ ...session, focusHabit: target, habitElapsedAtLink: session.taskElapsedAtLink ?? 0 });
    },
    updateNotes,
    addDistraction,
    removeDistraction,
    setPendingRatingSession,
    resolveConflictOverride: () => runTimerAction(resolveConflictOverride),
    resolveConflictAdoptRemote: () => runTimerAction(resolveConflictAdoptRemote),
  };
}

type FocusTimerEngine = ReturnType<typeof useFocusTimerEngine>;
type FocusTimerValue = Omit<FocusTimerEngine, 'clockStore'>;
const FocusTimerContext = createContext<FocusTimerValue | null>(null);
const FocusClockContext = createContext<FocusClockStore | null>(null);

export function FocusTimerProvider({ children }: { children: ReactNode }) {
  const engine = useFocusTimerEngine();
  const engineRef = useRef(engine);
  engineRef.current = engine;
  const [getAction] = useState(() => createLatestActionMap(() => engineRef.current));
  const next = Object.fromEntries(Object.entries(engine).filter(([key]) => key !== 'clockStore').map(([key, item]) => {
    if (typeof item !== 'function') return [key, item];
    return [key, getAction(key)];
  })) as FocusTimerValue;
  const value = useRef(next);
  if ((Object.keys(next) as Array<keyof FocusTimerValue>).some(key => !Object.is(value.current[key], next[key]))) value.current = next;
  return createElement(FocusClockContext.Provider, { value: engine.clockStore },
    createElement(FocusTimerContext.Provider, { value: value.current }, children));
}

/** Session state and actions update only when the session or its settings change. */
export function useFocusTimer() {
  const timer = useContext(FocusTimerContext);
  if (!timer) throw new Error("useFocusTimer requires FocusTimerProvider");
  return timer;
}

/** Subscribe only a countdown display to second-by-second updates. */
export function useFocusTimerDisplay(keepRunningDuringImmersion = false) {
  const clock = useContext(FocusClockContext);
  if (!clock) throw new Error("useFocusTimerDisplay requires FocusTimerProvider");
  const immersiveActive = useImmersiveActive();
  const enabled = !immersiveActive || keepRunningDuringImmersion;
  const subscribe = useCallback((listener: () => void) => enabled ? clock.subscribe(listener) : () => {}, [clock, enabled]);
  return useSyncExternalStore(subscribe, clock.getSnapshot, clock.getSnapshot);
}
