import { finalizeHabitWork } from '@/utils/focusHabitWork';
import type { FocusHabitTarget } from '@/types/focus';
import type { AlertPolicyOverride } from '@/lib/alerts/policy';
import { createTimerAlertSnapshot, receiveRemoteTimerAlerts, retainedTimerAlert, completedChillForAlerts, type RemoteTimerAlerts } from '@/utils/timerAlertReplication';
import { readActiveChill } from '@/utils/chillTime';
import { useChillTimer } from './useChillTimer';
import { useChillSessions } from './useChillSessions';
import { cycleBreakRecords, leavesCycleBreak } from '@/utils/cycleBreaks';
import type { ActiveChill, ChillAlertOptions, ChillOptions } from '@/types/chill';
import { activeFocusIntervals } from '@/utils/focusIntervals';
import { accumulateTaskRun } from '@/utils/taskFocusProgress';
import { advanceUntrackedIdleSince } from '@/utils/untrackedIdleSince';
import { normalizeFocusQueue, rebaseTaskSwitch, finalizeTaskWork } from '@/utils/focusQueue';
import type { FocusTaskTarget } from '@/types/focus';
import { LOCAL_WORKSPACE_UID } from "@/lib/storage/localDatabase";
import { useState, useEffect, useRef, useCallback, useSyncExternalStore, createContext, createElement, useContext, type ReactNode } from "react";
import { ActiveFocusSession, FocusMode, FocusPhase, FocusSubject } from "../types/focus";
import { useSettings } from "../context/SettingsContext";
import { useAuth } from "../context/AuthContext";
import { focusAudio } from "../utils/focusSound";
import { formatDigitalTimer } from "../utils/focusTime";
import { doc, onSnapshot, runTransaction } from "@/lib/dataStore";
import { getFirestoreNetworkPaused, isTransientNetworkError, subscribeFirestoreNetwork } from "@/lib/firebaseNetwork";
import { db } from "../lib/firebase";
import { toast } from "@/lib/toast";
import { NewFocusSessionInput } from "./useFocusSessions";
import { readActiveSession, getElapsedSeconds, createPreparedFocusSession } from "../utils/activeFocusSession";
import { useDayCycle } from "./useDayCycle";
import { requestFocusNotificationPermission } from "@/lib/platform/notifications";
import { isDesktopApp } from "@/lib/platform/runtime";
import { webAlertAudio } from "@/lib/alerts/web/audio";
import { samePausedTimer } from '@/utils/dayReviewTimer';
import { createFocusClockStore, type FocusClockStore } from '@/utils/focusClockStore';
import { createLatestActionMap } from '@/utils/focusLatestActions';
import { adjustedPhaseTarget, canChangeFocusMode, focusStartDay, shouldStartAmbient, shouldStartAmbientInitially } from '@/utils/focusTimerRules';

const STORAGE_KEY = "lumina:focusActiveSession";
const PENDING_RATING_KEY = "lumina:pendingFocusRating";
const LEGACY_OWNER_UID = (() => {
  try { return localStorage.getItem("lumina:cachedUid"); } catch { return null; }
})();
const CLIENT_DEVICE_ID = (() => {
  const fallback = `dev_${Math.random().toString(36).slice(2)}`;
  try {
    const existing = localStorage.getItem("lumina:deviceId");
    if (existing) return existing;
    localStorage.setItem("lumina:deviceId", fallback);
  } catch { /* A restricted WebView can still run the timer in memory. */ }
  return fallback;
})();

function useFocusTimerEngine() {
  const { settings } = useSettings();
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const { getAttributedDayId } = useDayCycle();
  const chillTimer = useChillTimer(uid);
  const { save: saveBreakSession } = useChillSessions();
  const { chill, getChill } = chillTimer;

  const storageKey = `${STORAGE_KEY}:${uid}`;
  const lastModeKey = `lumina:lastFocusMode:${uid}`;
  const [lastFocusMode, setLastFocusMode] = useState<FocusMode>(() => {
    try {
      const mode = localStorage.getItem(lastModeKey);
      return mode === 'flow' || mode === 'ultradian' ? mode : 'pomodoro';
    } catch { return 'pomodoro'; }
  });
  // The provider is keyed by authenticated uid; state never crosses accounts.
  const [activeSession, setActiveSession] = useState<ActiveFocusSession | null>(() => {
    try {
      const current = readActiveSession(localStorage.getItem(storageKey));
      if (current) return current;
      if (uid && uid !== LOCAL_WORKSPACE_UID && LEGACY_OWNER_UID === uid) {
        const legacy = readActiveSession(localStorage.getItem(STORAGE_KEY));
        if (legacy) {
          try {
            localStorage.setItem(storageKey, JSON.stringify(legacy));
            localStorage.removeItem(STORAGE_KEY);
          } catch { /* Keep using the recoverable legacy clock when storage is full. */ }
          return legacy;
        }
      }
      return null;
    }
    catch { return null; }
  });

  const activeSessionRef = useRef(activeSession);
  useEffect(() => {
    if (!activeSession) return;
    setLastFocusMode(activeSession.mode);
    try { localStorage.setItem(lastModeKey, activeSession.mode); } catch { /* Remember in memory when storage is unavailable. */ }
  }, [activeSession?.mode, lastModeKey]);

  // Displayed countdown ticks
  const [clockStore] = useState(() => createFocusClockStore((() => {
    if (!activeSession) return 0;
    if (activeSession.status === "running") {
      const elapsedSinceTick = (Date.now() - activeSession.lastTickAt) / 1000;
      const totalElapsed = activeSession.elapsedSeconds + elapsedSinceTick;
      return activeSession.phase === 'focus' ? Math.round(totalElapsed) : Math.max(0, Math.ceil(activeSession.targetDurationSeconds - totalElapsed));
    }
    return activeSession.phase === 'focus' ? Math.round(activeSession.elapsedSeconds) : Math.max(0, Math.round(activeSession.targetDurationSeconds - activeSession.elapsedSeconds));
  })()));
  const setRemainingSeconds = clockStore.set;

  // Selected ambient sound
  const [currentSound, setCurrentSound] = useState<string>(settings.soundDefault);
  const [soundPlaying, setSoundPlaying] = useState<boolean>(() =>
    shouldStartAmbientInitially(settings.soundDefault, settings.soundEnabled, settings.playAmbientOnlyInSession, activeSession)
  );
  // Once this window has made an explicit selection, late account snapshots
  // must not replace it with an older value while that selection is saving.
  const hasLocalSoundSelectionRef = useRef(false);
  const setCurrentSoundFromUser = (sound: string) => {
    hasLocalSoundSelectionRef.current = true;
    setCurrentSound(sound);
  };
  const ambientMutedRef = useRef(false);
  const setSoundPlayingFromUser = (playing: boolean) => {
    ambientMutedRef.current = !playing;
    setSoundPlaying(playing);
  };

  // Queue completed records so auto-advance cannot overwrite unrated work.
  const ratingKey = `${PENDING_RATING_KEY}:${uid}`;
  const [pendingRatings, setPendingRatings] = useState<NewFocusSessionInput[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(ratingKey) || "null");
      return saved ? (Array.isArray(saved) ? saved : [saved]) : [];
    } catch { return []; }
  });
  const pendingRatingsRef = useRef(pendingRatings);
  const pendingRatingSession = pendingRatings[0] ?? null;
  const setPendingRatingSession = useCallback((record: NewFocusSessionInput | null) => {
    const active = activeSessionRef.current;
    const enriched = record && active && record.focusRunId === active.sessionId && record.startedAt === new Date(active.startedAt).toISOString()
      ? { ...record, activeIntervals: activeFocusIntervals(active, Date.parse(record.endedAt)),
          taskAttributions: record.taskAttributions ?? finalizeTaskWork(active, record.durationSeconds),
          habitAttributions: record.habitAttributions ?? finalizeHabitWork(active, record.durationSeconds) } : record;
    const next = enriched ? [...pendingRatingsRef.current, enriched] : pendingRatingsRef.current.slice(1);
    pendingRatingsRef.current = next;
    setPendingRatings(next);
    try {
      if (next.length) localStorage.setItem(ratingKey, JSON.stringify(next));
      else localStorage.removeItem(ratingKey);
    } catch {
      toast.error("Completed focus time could not be saved on this device. Keep this window open and export your data.");
    }
  }, [ratingKey]);

  // Conflict detection
  const [remoteConflict, setRemoteConflict] = useState<ActiveFocusSession | null>(null);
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
  const originalTitleRef = useRef<string>(typeof document !== "undefined" ? document.title : "Karmyatra");

  const clockStorageWarningRef = useRef(false);

  // Save active session to localStorage and emit cross-tab event
  const persistActiveSession = useCallback((sess: ActiveFocusSession | null, now = Date.now()) => {
    if (sess?.status === 'running' && (getChill() || remoteChillRef.current)) return false;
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
        if (sess) localStorage.setItem(storageKey, JSON.stringify(sess));
        else localStorage.removeItem(storageKey);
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

  const assertPausedTimerForDayReview = (expected: ActiveFocusSession | null) => {
    let current = activeSessionRef.current;
    try {
      const saved = localStorage.getItem(storageKey);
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
          raw: data?.alertSnapshot, localDeviceId: CLIENT_DEVICE_ID, localRuntime: isDesktopApp() ? 'desktop' : 'web', hasDocument: !!data,
          fromCache: snapshot.metadata.fromCache, online: navigator.onLine,
          heartbeatFresh: data?.status !== 'running' || Date.now() - data.lastHeartbeat < 90_000,
        }) }));
      const remote = data && data.deviceId !== CLIENT_DEVICE_ID && data.status === 'running' && Date.now() - data.lastHeartbeat < 90_000;
      const otherChill = remote && data.timerKind === 'chill' ? readActiveChill(JSON.stringify(data.chill)) : null;
      remoteChillRef.current = otherChill;
      setRemoteChill(otherChill);
      setRemoteConflict(remote && data.timerKind !== 'chill' ? data as ActiveFocusSession : null);
      if (remote) expiration = window.setTimeout(clearConflict, Math.max(0, data.lastHeartbeat + 90_000 - Date.now()));

      // Only schedule cleanup when this device actually owns a stale/expired doc,
      // rather than polling BatchGetDocuments every 15s while completely idle.
      if (!snapshot.metadata.fromCache && data?.deviceId === CLIENT_DEVICE_ID) {
        const hasLocalRun = Boolean(getChill() || activeSessionRef.current?.status === 'running');
        if (!hasLocalRun && data.status === 'running') {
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
  }, [uid]);

  const persistActiveSessionRef = useRef(persistActiveSession);
  persistActiveSessionRef.current = persistActiveSession;
  const flowAlertIntervalMinutesRef = useRef(settings.flowAlertIntervalMinutes);
  flowAlertIntervalMinutesRef.current = settings.flowAlertIntervalMinutes;
  const getChillForAlarmRef = useRef(chillTimer.getChillForAlarm);
  getChillForAlarmRef.current = chillTimer.getChillForAlarm;
  const stopChillRef = useRef(chillTimer.stopChill);
  stopChillRef.current = chillTimer.stopChill;

  const activeCloudRun = chill?.id ?? (activeSession?.status === 'running' ? `${activeSession.sessionId}:${activeSession.startedAt}` : null);
  const activeSyncSignature = chill
    ? `chill:${chill.id}:${chill.startedAt}:${chill.durationSeconds ?? ''}:${chill.mode ?? ''}`
    : activeSession?.status === 'running'
      ? `focus:${activeSession.sessionId}:${activeSession.startedAt}:${activeSession.phase}:${activeSession.targetDurationSeconds}:${activeSession.taskId ?? ''}`
      : null;

  useEffect(() => {
    if (!uid || uid === LOCAL_WORKSPACE_UID) {
      requestLeaseCleanupRef.current = null;
      return;
    }
    const activeDoc = doc(db, 'users', uid, 'focusActive', 'current');
    const previous = lastCloudRun.current;
    lastCloudRun.current = activeCloudRun;
    const sameCurrentRun = () => {
      const currentChill = getChill();
      const focus = activeSessionRef.current;
      return activeCloudRun === (currentChill?.id ?? (focus?.status === 'running' ? `${focus.sessionId}:${focus.startedAt}` : null));
    };
    let disposed = false;
    let syncing = false;
    let retryMs = 15_000;
    let nextTimer: number | undefined;
    let transitionPending = !activeCloudRun && previous !== null;

    const scheduleNext = (delayMs: number) => {
      window.clearTimeout(nextTimer);
      if (disposed || !activeCloudRun) return;
      nextTimer = window.setTimeout(() => { void synchronize(); }, delayMs);
    };

    const synchronize = async () => {
      window.clearTimeout(nextTimer);
      if (disposed || syncing || !sameCurrentRun()) return;
      if (!navigator.onLine || getFirestoreNetworkPaused()) {
        if (activeCloudRun) scheduleNext(retryMs);
        return;
      }
      syncing = true;
      try {
        const other = await runTransaction(db, async transaction => {
          const existing = (await transaction.get(activeDoc)).data();
          if (disposed || !sameCurrentRun()) return null;
          if (!activeCloudRun) {
            if (existing?.deviceId === CLIENT_DEVICE_ID && (existing.status === 'running' || previous) &&
                (!previous || existing.timerRunId === previous || `${existing.sessionId}:${existing.startedAt}` === previous)) {
              const completedRunId = previous ?? existing.timerRunId ?? `${existing.sessionId}:${existing.startedAt}`;
              const completedCandidate = completedChillForAlerts(getChillForAlarmRef.current(), Date.now());
              const completedChill = completedCandidate?.id === completedRunId ? completedCandidate : null;
              const completedFocus = retainedTimerAlert(completedFocusAlertRef.current, Date.now());
              if (completedChill || completedFocus) {
                transaction.set(activeDoc, { timerRunId: completedRunId, status: 'idle', deviceId: CLIENT_DEVICE_ID,
                  lastHeartbeat: Date.now(), alertSnapshot: createTimerAlertSnapshot({ ownerDeviceId: CLIENT_DEVICE_ID, ownerRuntime: isDesktopApp() ? 'desktop' : 'web',
                    runId: completedRunId, focus: null, chill: completedChill, completedFocus,
                    flowAlertIntervalMinutes: flowAlertIntervalMinutesRef.current, now: Date.now() }) });
              } else transaction.delete(activeDoc);
            }
            // A completed occurrence remains available briefly to installations
            // reconnecting around the deadline, then the owner removes it.
            if (existing?.deviceId === CLIENT_DEVICE_ID && existing.status === 'idle' &&
                existing.alertSnapshot?.updatedAt < Date.now() - 5 * 60_000) transaction.delete(activeDoc);
            return null;
          }
          const localChill = getChill();
          const force = !localChill && forceFocusTakeover.current && existing?.timerKind !== 'chill';
          if (!force && existing?.deviceId && existing.deviceId !== CLIENT_DEVICE_ID && existing.status === 'running' && Date.now() - existing.lastHeartbeat < 90_000) return existing;
          const lease = { timerRunId: activeCloudRun, status: 'running', deviceId: CLIENT_DEVICE_ID, lastHeartbeat: Date.now() };
          const focus = activeSessionRef.current;
          const alertSnapshot = createTimerAlertSnapshot({ ownerDeviceId: CLIENT_DEVICE_ID, ownerRuntime: isDesktopApp() ? 'desktop' : 'web', runId: activeCloudRun,
            focus: localChill ? null : focus, chill: localChill,
            completedFocus: completedFocusAlertRef.current,
            flowAlertIntervalMinutes: flowAlertIntervalMinutesRef.current, now: Date.now() });
          if (localChill) transaction.set(activeDoc, { ...lease, timerKind: 'chill', chill: JSON.parse(JSON.stringify({ ...localChill, notes: '' })), alertSnapshot });
          else if (focus) transaction.set(activeDoc, { ...JSON.parse(JSON.stringify(focus)), ...lease, timerKind: 'focus', alertSnapshot });
          return null;
        });
        if (disposed || !sameCurrentRun()) return;
        retryMs = 15_000;
        transitionPending = false;
        forceFocusTakeover.current = false;
        if (other) {
          const localChill = getChill();
          const otherStart = other.timerKind === 'chill' ? other.chill?.startedAt : other.lastTickAt;
          const conflictAt = Number.isFinite(otherStart) ? Math.min(Date.now(), otherStart) : Date.now();
          if (localChill) stopChillRef.current(Math.max(localChill.startedAt, conflictAt), localChill.id);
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
      } catch {
        // Offline timers remain recoverable locally; back off up to 2 minutes before retrying.
        retryMs = Math.min(120_000, retryMs * 2);
      } finally {
        syncing = false;
        if (!disposed && activeCloudRun) scheduleNext(retryMs);
      }
    };

    requestLeaseCleanupRef.current = () => {
      if (!disposed && !activeCloudRun) void synchronize();
    };

    if (activeCloudRun || transitionPending) {
      void synchronize();
    }

    const handleOnline = () => {
      retryMs = 15_000;
      if (activeCloudRun || transitionPending) void synchronize();
    };
    const unsubscribeNetwork = subscribeFirestoreNetwork((paused) => {
      if (!paused && (activeCloudRun || transitionPending)) {
        retryMs = 15_000;
        void synchronize();
      }
    });
    window.addEventListener('online', handleOnline);
    return () => {
      disposed = true;
      requestLeaseCleanupRef.current = null;
      window.clearTimeout(nextTimer);
      window.removeEventListener('online', handleOnline);
      unsubscribeNetwork();
    };
  }, [uid, activeCloudRun, activeSyncSignature, chillTimer.completedChill, getChill]);

  // Cross-tab synchronization via storage event
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === storageKey) {
        try {
          if (e.newValue) {
            const updated = readActiveSession(e.newValue);
            activeSessionRef.current = updated;
            setActiveSession(updated);
          } else {
            activeSessionRef.current = null;
            setActiveSession(null);
          }
        } catch {}
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [storageKey]);

  // Main countdown timer interval loop
  // Ref to track fade-out trigger so it runs once per completion cycle
  const fadeOutTriggeredRef = useRef<boolean>(false);
  // Ref to track flow milestone alerts
  const lastFlowMilestoneRef = useRef<number>(0);

  // Main countdown timer interval loop
  useEffect(() => {
    if (!activeSession) {
      setRemainingSeconds(0);
      if (typeof document !== "undefined") {
        document.title = originalTitleRef.current;
      }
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
        const updated = { ...activeSession, targetDurationSeconds: defaultSeconds };
        activeSessionRef.current = updated;
        setActiveSession(updated);
      }
    }

    if (activeSession.status !== "running") {
      fadeOutTriggeredRef.current = false;
      const displaySeconds = isFlowMode || activeSession.phase === 'focus'
        ? Math.round(activeSession.elapsedSeconds)
        : Math.max(0, Math.round(activeSession.targetDurationSeconds - activeSession.elapsedSeconds));
      setRemainingSeconds(displaySeconds);
      if (typeof document !== "undefined") {
        document.title = isFlowMode
          ? `(${formatDigitalTimer(displaySeconds)}) Flow State | Karmyatra`
          : `(${formatDigitalTimer(displaySeconds)}) Karmyatra Focus`;
      }
      return;
    }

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

        if (settings.alertTabCountdown && typeof document !== "undefined") {
          document.title = `🌊 ${formatDigitalTimer(currentElapsedSec)} Flow State | Karmyatra`;
        }
      } else {
        const rem = Math.max(0, Math.ceil(activeSession.targetDurationSeconds - totalElapsed));
        setRemainingSeconds(activeSession.phase === 'focus' ? Math.round(totalElapsed) : rem);

        // Smooth ambient audio fade-out when 4 seconds remain
        if (activeSession.phase !== 'focus' && rem <= 4 && rem > 0 && !fadeOutTriggeredRef.current && soundPlaying) {
          fadeOutTriggeredRef.current = true;
          focusAudio.fadeAmbientSound(3);
        }

        // Tab countdown title
        if (settings.alertTabCountdown && typeof document !== "undefined") {
          const phaseName =
            activeSession.phase === "focus"
              ? "Focus"
              : activeSession.phase === "shortBreak"
              ? "Short Break"
              : "Break";
          document.title = `${formatDigitalTimer(activeSession.phase === 'focus' ? Math.round(totalElapsed) : rem)} ⏳ ${phaseName} | Karmyatra`;
        }

        // Check if finished
        if (rem <= 0 && activeSession.phase !== 'focus') {
          if (handlePhaseComplete()) clearInterval(interval);
        }
      }
    }, 1000);

    return () => {
      clearInterval(interval);
    };
  }, [activeSession, settings, soundPlaying]);

  // Account settings can arrive after the provider mounts. Apply the saved
  // default until this window makes its own selection, without undoing Stop.
  useEffect(() => {
    if (hasLocalSoundSelectionRef.current) return;
    setCurrentSound(settings.soundDefault);
    setSoundPlaying(shouldStartAmbient(settings.soundDefault, settings.soundEnabled, ambientMutedRef.current) &&
      (!settings.playAmbientOnlyInSession || (activeSessionRef.current?.status === "running" && activeSessionRef.current.phase === "focus")));
  }, [settings.soundDefault, settings.soundEnabled, settings.playAmbientOnlyInSession]);

  // Ambient sound automatic control based on playAmbientOnlyInSession setting
  useEffect(() => {
    if (settings.playAmbientOnlyInSession) {
      const isRunningFocus = activeSession?.status === "running" && activeSession?.phase === "focus";
      if (isRunningFocus && shouldStartAmbient(currentSound, settings.soundEnabled, ambientMutedRef.current)) {
        setSoundPlaying(true);
      } else {
        setSoundPlaying(false);
      }
    }
  }, [activeSession?.status, activeSession?.phase, settings.playAmbientOnlyInSession, settings.soundEnabled, currentSound]);

  useEffect(() => () => { focusAudio.stop(); document.title = originalTitleRef.current; }, []);

  // Audio player synchronization
  useEffect(() => {
    if (chill) {
      if (chillTimer.chillOwnedHere && chillTimer.chillSoundPlaying && chillTimer.chillSound !== 'none' && settings.soundEnabled) {
        void focusAudio.playSound(chillTimer.chillSound, settings.soundVolume);
      } else { focusAudio.stop(); }
      return;
    }
    if (!soundPlaying || currentSound === "none" || !settings.soundEnabled) {
      focusAudio.stop();
      return;
    }

    // Check if break and should silence
    const isBreak =
      activeSession &&
      (activeSession.phase === "shortBreak" ||
        activeSession.phase === "longBreak" ||
        activeSession.phase === "recovery");

    if (isBreak && settings.soundFollowsTimer) {
      focusAudio.stop();
    } else {
      focusAudio.playSound(currentSound, settings.soundVolume);
    }
  }, [soundPlaying, currentSound, activeSession?.phase, settings.soundFollowsTimer, settings.soundVolume, settings.soundEnabled,
    chill?.id, chillTimer.chillSound, chillTimer.chillSoundPlaying, chillTimer.chillOwnedHere]);

  // Phase completion logic
  const handlePhaseComplete = useCallback(() => {
    if (!activeSession || getChill() || activeSessionRef.current !== activeSession) return false;
    fadeOutTriggeredRef.current = false;

    const wasFocus = activeSession.phase === "focus";
    const actualSeconds = activeSession.targetDurationSeconds;

    // Create session record if focus phase completed
    if (wasFocus) {
      const sessionRecord: NewFocusSessionInput = {
        recordId: `focus_${activeSession.sessionId}_${activeSession.startedAt}`,
        focusRunId: activeSession.sessionId,
        mode: activeSession.mode,
        phase: "focus",
        startedAt: new Date(activeSession.startedAt).toISOString(),
        endedAt: new Date().toISOString(),
        durationSeconds: actualSeconds,
        targetDurationSeconds: activeSession.targetDurationSeconds,
        completed: true,
        focusCyclesCompleted: 1,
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

    if (activeSession.mode === "pomodoro") {
      if (wasFocus) {
        if (activeSession.round >= settings.pomodoroRoundsBeforeLongBreak) {
          nextPhase = "longBreak";
          nextTargetSeconds = settings.pomodoroLongBreakDuration * 60;
          nextRound = 1; // reset rounds
        } else {
          nextPhase = "shortBreak";
          nextTargetSeconds = activeSession.breakDurationOverrideSeconds ?? settings.pomodoroShortBreakDuration * 60;
          nextRound = activeSession.round + 1;
        }
      } else {
        nextPhase = "focus";
        nextTargetSeconds = activeSession.focusDurationOverrideSeconds ?? settings.pomodoroFocusDuration * 60;
        if (activeSession.phase === "longBreak") {
          completedFocusCycles = 0;
          completedBreakCycles = 0;
        }
      }
    } else {
      // Ultradian
      if (wasFocus) {
        nextPhase = "recovery";
        nextTargetSeconds = activeSession.breakDurationOverrideSeconds ?? settings.ultradianBreakDuration * 60;
      } else {
        nextPhase = "focus";
        nextTargetSeconds = activeSession.focusDurationOverrideSeconds ?? settings.ultradianFocusDuration * 60;
      }
    }

    const nextStatus = settings.autoAdvanceTimer && (nextPhase !== 'focus' || activeSession.taskId || activeSession.focusHabit) ? "running" : "paused";
    const nextSession: ActiveFocusSession = {
      ...activeSession,
      taskRunTotals: accumulateTaskRun(activeSession, actualSeconds),
      phase: nextPhase,
      startedAt: Date.now(),
      phaseStartedAt: Date.now(),
      taskWork: [],
      habitWork: [],
      habitElapsedAtLink: 0,
      taskElapsedAtLink: 0,
      status: nextStatus,
      targetDurationSeconds: nextTargetSeconds,
      elapsedSeconds: 0,
      lastTickAt: Date.now(),
      round: nextRound,
      completedFocusCycles,
      completedBreakCycles,
      durationOverride: false,
    };

    if (!persistActiveSession(nextSession)) return false;
    if (typeof window !== "undefined") {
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
  }, [activeSession, settings, persistActiveSession, getChill]);

  // User actions
  const activateSessionAmbientFromGesture = () => {
    if (!isDesktopApp()) void webAlertAudio.activate();
    if (!shouldStartAmbient(currentSound, settings.soundEnabled, ambientMutedRef.current)) return;
    void focusAudio.resumeFromUserGesture().then((ready) => {
      if (ready && shouldStartAmbient(currentSound, settings.soundEnabled, ambientMutedRef.current)) {
        focusAudio.playSound(currentSound, settings.soundVolume);
      }
    });
  };

  const focusBlockedByChill = () => {
    if (!getChill() && !remoteChillRef.current) return false;
    toast.warning('End Break before starting Focus.', { id: 'focus-blocked-by-chill' });
    return true;
  };

  const startTimer = (mode?: FocusMode, targetMins?: number) => {
    if (focusBlockedByChill()) return;
    if (!activeSession?.taskId && !activeSession?.focusHabit) {
      toast.warning('Choose something to focus on first.');
      window.dispatchEvent(new Event('karmyatra:choose-focus-task'));
      return;
    }
    if (targetMins !== undefined && (!Number.isFinite(targetMins) || targetMins <= 0)) return;
    if (shouldStartAmbient(currentSound, settings.soundEnabled, ambientMutedRef.current)) setSoundPlaying(true);
    activateSessionAmbientFromGesture();
    const selectedMode = mode || activeSession?.mode || lastFocusMode;
    const durationMins =
      targetMins ||
      (activeSession && activeSession.targetDurationSeconds > 0
        ? activeSession.targetDurationSeconds / 60
        : selectedMode === "ultradian"
        ? settings.ultradianFocusDuration
        : settings.pomodoroFocusDuration);

    const now = Date.now();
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
      targetDurationSeconds: durationMins * 60,
      elapsedSeconds: 0,
      lastTickAt: now,
      round: 1,
      completedFocusCycles: activeSession?.completedFocusCycles ?? 0,
      completedBreakCycles: activeSession?.completedBreakCycles ?? 0,
      focusQueue: activeSession?.focusQueue ?? [],
      focusHabit: activeSession?.focusHabit ?? null,
      taskId: activeSession?.taskId ?? null,
      taskTitle: activeSession?.taskTitle ?? null,
      segmentId: activeSession?.segmentId ?? null,
      segmentName: activeSession?.segmentName ?? null,
      subject: activeSession?.subject || (settings.defaultSubject as FocusSubject),
      categoryId: activeSession?.categoryId ?? null,
      attributedDayId: focusStartDay(activeSession, getAttributedDayId()),
      notes: activeSession?.notes || "",
      distractions: activeSession?.distractions || [],
      durationOverride: activeSession?.durationOverride ?? false,
      focusDurationOverrideSeconds: activeSession?.focusDurationOverrideSeconds,
      breakDurationOverrideSeconds: activeSession?.breakDurationOverrideSeconds,
      deviceId: CLIENT_DEVICE_ID,
      deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent : "Browser",
      lastHeartbeat: now,
    };

    persistActiveSession(newSession);

    // Request notification permission if not yet decided
    if (settings.alertSystemNotification && settings.notificationsEnabled) {
      void requestFocusNotificationPermission().catch(() => {});
    }
  };

  const pauseTimerAt = (now: number) => {
    const activeSession = activeSessionRef.current;
    if (!activeSession || activeSession.status !== "running") return true;
    now = Math.max(now, activeSession.lastTickAt);
    const updated: ActiveFocusSession = {
      ...activeSession,
      status: "paused",
      activeIntervals: activeFocusIntervals(activeSession, now),
      elapsedSeconds: getElapsedSeconds(activeSession, now),
      lastTickAt: now,
    };
    return persistActiveSession(updated, now);
  };

  const pauseTimer = () => pauseTimerAt(Date.now());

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
    const now = Date.now();
    if (remoteConflict || remoteChillRef.current) {
      const error = 'Stop the timer on your other device before starting Break.';
      chillTimer.setBreakStartError(error);
      toast.warning(error);
      return false;
    }
    if (!chillTimer.startChill(options, now)) return false;
    if (!pauseTimerAt(now)) {
      chillTimer.stopChill(now);
      chillTimer.setBreakStartError('Your current cycle Break could not be saved. Retry before starting another Break.');
      return false;
    }
    setSoundPlaying(false);
    if (chillTimer.chillSound !== 'none' && !options.chime) void focusAudio.resumeFromUserGesture();
    prepareChillAlerts(options);
    return true;
  };

  const resumeTimer = () => {
    if (focusBlockedByChill()) return;
    const activeSession = activeSessionRef.current;
    if (!activeSession || activeSession.status === "running") return;
    if (activeSession.phase === 'focus' && !activeSession.taskId && !activeSession.focusHabit) {
      toast.warning('Choose something to focus on first.');
      window.dispatchEvent(new Event('karmyatra:choose-focus-task'));
      return;
    }
    if (settings.alertSystemNotification && settings.notificationsEnabled) void requestFocusNotificationPermission().catch(() => {});
    if (activeSession.phase === "focus") {
      if (shouldStartAmbient(currentSound, settings.soundEnabled, ambientMutedRef.current)) setSoundPlaying(true);
      activateSessionAmbientFromGesture();
    }
    const now = Date.now();
    const updated: ActiveFocusSession = {
      ...activeSession,
      status: "running",
      startedAt: activeSession.elapsedSeconds === 0 ? now : activeSession.startedAt,
      phaseStartedAt: activeSession.elapsedSeconds === 0 ? now : (activeSession.phaseStartedAt ?? activeSession.startedAt),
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
      subject: settings.defaultSubject as FocusSubject,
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
    const updated: ActiveFocusSession = {
      ...activeSession,
      targetDurationSeconds: adjustedPhaseTarget(activeSession.targetDurationSeconds, getElapsedSeconds(activeSession), 300),
      durationOverride: true,
    };
    persistActiveSession(updated);
    if (activeSession.phase !== 'focus') setRemainingSeconds((prev) => prev + 300);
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
    if (!activeSession || activeSession.mode === "flow" || focusBlockedByChill()) return;
    const wasFocus = activeSession.phase === "focus";
    const now = Date.now();
    const actualSeconds = Math.round(getElapsedSeconds(activeSession, now));

    // If skipping a focus phase and exceeded min duration, prompt rating & log
    if (wasFocus && (actualSeconds >= settings.minSessionDurationSeconds || (actualSeconds > 0 && finalizeHabitWork(activeSession, actualSeconds).length > 0))) {
      const record: NewFocusSessionInput = {
        recordId: `focus_${activeSession.sessionId}_${activeSession.startedAt}`,
        focusRunId: activeSession.sessionId,
        mode: activeSession.mode,
        phase: "focus",
        startedAt: new Date(activeSession.startedAt).toISOString(),
        endedAt: new Date().toISOString(),
        durationSeconds: actualSeconds,
        targetDurationSeconds: activeSession.targetDurationSeconds,
        completed: actualSeconds >= activeSession.targetDurationSeconds,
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
    }

    // Switch to the next phase and keep cycle counts aligned with natural completion.
    let nextPhase: FocusPhase = "focus";
    let nextTargetSeconds = settings.pomodoroFocusDuration * 60;
    let nextRound = activeSession.round;
    let completedFocusCycles = (activeSession.completedFocusCycles ?? 0) + (wasFocus ? 1 : 0);
    let completedBreakCycles = (activeSession.completedBreakCycles ?? 0) + (wasFocus ? 0 : 1);
    if (activeSession.mode === "pomodoro") {
      if (wasFocus) {
        if (activeSession.round >= settings.pomodoroRoundsBeforeLongBreak) {
          nextPhase = "longBreak";
          nextTargetSeconds = settings.pomodoroLongBreakDuration * 60;
          nextRound = 1;
        } else {
          nextPhase = "shortBreak";
          nextTargetSeconds = activeSession.breakDurationOverrideSeconds ?? settings.pomodoroShortBreakDuration * 60;
          nextRound = activeSession.round + 1;
        }
      } else {
        nextPhase = "focus";
        nextTargetSeconds = activeSession.focusDurationOverrideSeconds ?? settings.pomodoroFocusDuration * 60;
        if (activeSession.phase === "longBreak") {
          nextRound = 1;
          completedFocusCycles = 0;
          completedBreakCycles = 0;
        }
      }
    } else {
      if (wasFocus) {
        nextPhase = "recovery";
        nextTargetSeconds = activeSession.breakDurationOverrideSeconds ?? settings.ultradianBreakDuration * 60;
      } else {
        nextPhase = "focus";
        nextTargetSeconds = activeSession.focusDurationOverrideSeconds ?? settings.ultradianFocusDuration * 60;
      }
    }

    const updated: ActiveFocusSession = {
      ...activeSession,
      taskRunTotals: accumulateTaskRun(activeSession, actualSeconds),
      phase: nextPhase,
      startedAt: Date.now(),
      phaseStartedAt: Date.now(),
      taskWork: [],
      habitWork: [],
      habitElapsedAtLink: 0,
      taskElapsedAtLink: 0,
      status: nextPhase === 'focus' && !activeSession.taskId && !activeSession.focusHabit ? 'paused' : activeSession.status,
      targetDurationSeconds: nextTargetSeconds,
      durationOverride: false,
      elapsedSeconds: 0,
      lastTickAt: now,
      round: nextRound,
      completedFocusCycles,
      completedBreakCycles,
    };
    persistActiveSession(updated);
  };

  const endEarly = () => {
    if (!activeSession) return;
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

    // Clear active session
    if (persistActiveSession(null)) window.dispatchEvent(new Event('karmyatra:focus-session-ended'));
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
        subject: settings.defaultSubject as FocusSubject,
        categoryId: null,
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
    if (!taskId && activeSession?.phase === 'focus' && activeSession.status === 'running') {
      toast.warning('Choose another task before continuing focus.');
      return;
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
      subject: settings.defaultSubject as FocusSubject,
      categoryId: null,
      attributedDayId: getAttributedDayId(),
      notes: "",
      distractions: [],
      deviceId: CLIENT_DEVICE_ID,
      deviceLabel: typeof navigator !== "undefined" ? navigator.userAgent : "Browser",
      lastHeartbeat: Date.now(),
    };
    const now = Date.now();
    const updated: ActiveFocusSession = {
      ...base,
      ...(base.taskId !== taskId ? { ...rebaseTaskSwitch(base, getElapsedSeconds(base, now), now), activeIntervals: activeFocusIntervals(base, now) } : {}),
      ...(focusQueue ? { focusQueue: normalizeFocusQueue(focusQueue) } : {}),
      taskId,
      taskTitle,
      segmentId,
      segmentName,
      ...(categoryId !== undefined ? { categoryId } : {}),
    };
    persistActiveSession(updated);
    toast.success(taskId ? `Linked to "${taskTitle}"` : "Task unlinked");
  };

  const setFocusQueue = (queue: FocusTaskTarget[], currentId?: string | null) => {
    const clean = normalizeFocusQueue(queue);
    const target = clean.find(task => task.taskId === currentId) ?? clean[0];
    setLinkedTask(target?.taskId ?? null, target?.taskTitle ?? null, target?.segmentId, target?.segmentName, target?.categoryId ?? null, clean);
  };

  const setCategory = (categoryId: string | null) => {
    if (!activeSession) return;
    const updated: ActiveFocusSession = {
      ...activeSession,
      categoryId,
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

  const getSessionForNotes = () => {
    if (activeSessionRef.current) return activeSessionRef.current;
    const now = Date.now();
    return createPreparedFocusSession({
      now,
      sessionId: `sess_${now}_${Math.random().toString(36).substring(2, 7)}`,
      mode: lastFocusMode,
      durationSeconds: lastFocusMode === 'flow' ? 0 : (lastFocusMode === 'ultradian' ? settings.ultradianFocusDuration : settings.pomodoroFocusDuration) * 60,
      subject: settings.defaultSubject,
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
      persistActiveSession({ ...remoteConflict, deviceId: CLIENT_DEVICE_ID, lastHeartbeat: Date.now() });
      setRemoteConflict(null);
    }
  };

  return {
    ...chillTimer,
    startChill,
    startQuickChill: () => startChill({ ...chillTimer.chillPreferences, mode: 'count-up' }),
    updateChillAlerts: (options: Partial<ChillAlertOptions>) => {
      const updated = chillTimer.updateChillAlerts(options);
      if (!updated) return;
      if (options.chime === true || options.notification === true || 'reminderSeconds' in options) {
        prepareChillAlerts({ chime: updated.chime, notification: options.notification === true && updated.notification });
      }
    },
    activeSession,
    lastFocusMode,
    assertPausedTimerForDayReview,
    releasePausedTimerForDayReview,
    clockStore,
    getRemainingSeconds: clockStore.getSnapshot,
    currentSound,
    soundPlaying,
    pendingRatingSession,
    pendingFocusRecords: pendingRatings,
    remoteConflict,
    remoteChill,
    remoteTimerAlerts,
    setCurrentSound: setCurrentSoundFromUser,
    setSoundPlaying: setSoundPlayingFromUser,
    startTimer,
    pauseTimer,
    resumeTimer,
    setTargetDuration,
    updateSessionAlertPolicy: (kind: 'focus' | 'break', policy: AlertPolicyOverride) => {
      const session = activeSessionRef.current;
      if (session) persistActiveSession({ ...session, [kind === 'focus' ? 'focusAlertPolicy' : 'breakAlertPolicy']: policy });
    },
    restartPhase,
    addFiveMinutes,
    removeFiveMinutes,
    skipPhase,
    endEarly,
    switchMode,
    setLinkedTask,
    setFocusQueue,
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
    resolveConflictOverride,
    resolveConflictAdoptRemote,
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
  const value = Object.fromEntries(Object.entries(engine).filter(([key]) => key !== 'clockStore').map(([key, item]) => {
    if (typeof item !== 'function') return [key, item];
    return [key, getAction(key)];
  })) as FocusTimerValue;
  return createElement(FocusClockContext.Provider, { value: engine.clockStore },
    createElement(FocusTimerContext.Provider, { value }, children));
}

/** Session state and actions update only when the session or its settings change. */
export function useFocusTimer() {
  const timer = useContext(FocusTimerContext);
  if (!timer) throw new Error("useFocusTimer requires FocusTimerProvider");
  return timer;
}

/** Subscribe only a countdown display to second-by-second updates. */
export function useFocusTimerDisplay() {
  const clock = useContext(FocusClockContext);
  if (!clock) throw new Error("useFocusTimerDisplay requires FocusTimerProvider");
  return useSyncExternalStore(clock.subscribe, clock.getSnapshot, clock.getSnapshot);
}
