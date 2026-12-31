import { assertTodayRitual } from '@/utils/goalCalendar';
import { useActivityDay } from "./useActivityDay";
import { createContext, createElement, useContext, type ReactNode } from "react";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  collection,
  doc,
  FieldPath,
  getDoc,
  onSnapshot,
  setDoc,
  Timestamp,
  writeBatch,
  query,
  orderBy,
  limit,
} from "@/lib/dataStore";
import { db } from "../lib/firebase";
import { useAuth } from "../context/AuthContext";
import { useSettings } from "../context/SettingsContext";
import { localCache } from "../lib/localCache";
import { DayRecord, DayState, DaySummarySnapshot, SavedFocusQueueSnapshot } from "../types/dayCycle";
import { deleteClosureRevertChunks, getPendingDayClosures, persistDayClosure, prepareDayClosure, retryDayClosure, revertDayClosure, subscribeDayClosureQueue, type DayReviewInput, type PendingDayClosure } from '@/lib/dayClosure';
import { computeDayTimingStatus, SYS_HABIT_END_ON_TIME_ID, SYS_HABIT_START_ON_TIME_ID } from '@/utils/dayScheduleTiming';
import { reportNonFatal } from '@/lib/diagnostics';
import { createLatestActionMap } from '@/utils/focusLatestActions';
import { acquireHistoryLease, createHistoryLeaseScope, type HistoryLease, type HistoryLeaseScope } from '@/utils/historyLease';
import {
  isOpenDayOverdue,
  resolveStickyActiveDayId,
  selectActiveOpenDay,
  shiftCalendarDateId,
} from '@/utils/dayLifecycle';

export type TaskPriorityPromoter = (
  dateId: string,
  priorityIds: readonly string[],
  options?: { label?: string; recordUndo?: boolean },
) => Promise<boolean>;

export interface FocusQueueLifecycleHooks {
  restoreQueue: (snapshot: SavedFocusQueueSnapshot | null | undefined, dateId: string) => void;
  clearPreviousDayQueue: (startingDateId: string) => void;
}

function sanitizeFirestorePayload<T>(obj: T): T {
  if (obj === undefined) return null as unknown as T;
  if (obj === null || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) {
    return obj.map(sanitizeFirestorePayload) as unknown as T;
  }
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      clean[k] = sanitizeFirestorePayload(v);
    }
  }
  return clean as T;
}

function useDayCycleState() {
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const activeUid = useRef(uid);
  activeUid.current = uid;
  useEffect(() => { activeUid.current = uid; return () => { activeUid.current = ''; }; }, [uid]);
  const { todayId: clockTodayId, boundaryHour } = useActivityDay();
  const { settings } = useSettings();
  const taskPriorityPromoterRef = useRef<TaskPriorityPromoter | null>(null);
  const registerTaskPriorityPromoter = useCallback((promoter: TaskPriorityPromoter | null) => {
    taskPriorityPromoterRef.current = promoter;
  }, []);
  const focusQueueLifecycleRef = useRef<FocusQueueLifecycleHooks | null>(null);
  const registerFocusQueueLifecycle = useCallback((hooks: FocusQueueLifecycleHooks | null) => {
    focusQueueLifecycleRef.current = hooks;
  }, []);
  const [pendingReviews, setPendingReviews] = useState<PendingDayClosure[]>([]);
  const [reviewRecoveryError, setReviewRecoveryError] = useState<string | null>(null);

  const autoLogSystemHabit = useCallback(async (
    habitId: string,
    dateId: string,
    status: 'finished' | 'pending',
    nowIso: string,
  ): Promise<void> => {
    if (!uid) return;
    try {
      const templatesRef = doc(db, 'users', uid, 'habitTemplates', 'main');
      const snap = await getDoc(templatesRef);
      if (!snap.exists()) return;
      const data = snap.data() as {
        habitDefinitions?: Record<string, { archivedAt?: unknown; deletedAt?: unknown; restDays?: string[] }>;
        historyLogs?: Record<string, Record<string, { status?: string }>>;
      } | undefined;
      const def = data?.habitDefinitions?.[habitId];
      if (!def || def.archivedAt || def.deletedAt) return;
      if (Array.isArray(def.restDays) && def.restDays.includes(dateId)) return;
      const existingStatus = data?.historyLogs?.[habitId]?.[dateId]?.status;
      // Preserve an existing finished status on reopen/re-close unless updating to finished.
      if (existingStatus === 'finished' && status !== 'finished') return;

      const batch = writeBatch(db);
      batch.set(templatesRef, {}, { merge: true });
      batch.update(
        templatesRef,
        new FieldPath('historyLogs', habitId, dateId),
        { status, updatedAt: nowIso },
        'updatedAt',
        Timestamp.now(),
      );
      await batch.commit();
    } catch (err) {
      console.warn('[useDayCycle] Could not auto-log lifecycle habit:', habitId, err);
    }
  }, [uid]);

  useEffect(() => {
    let cancelled = false;
    const current = () => !cancelled && activeUid.current === uid;
    const refresh = async (recover = false) => {
      if (!uid) { setPendingReviews([]); return; }
      try {
        const intents = await getPendingDayClosures(uid);
        if (!current()) return;
        setPendingReviews(intents);
        setReviewRecoveryError(null);
        if (recover) {
          for (const intent of intents) {
            if (!current()) break;
            // Conflicts require a fresh review, not an automatic overwrite.
            if (intent.state !== 'conflict') void retryDayClosure(intent, current).catch((err) => reportNonFatal('useDayCycle.retryDayClosure', err));
          }
        }
      } catch {
        if (current()) setReviewRecoveryError('Saved reviews could not be read from this device. Reopen the app to retry.');
      }
    };
    void refresh(true);
    const unsubscribe = subscribeDayClosureQueue(() => { void refresh(); });
    const reconnect = () => { void refresh(true); };
    window.addEventListener('online', reconnect);
    return () => { cancelled = true; unsubscribe(); window.removeEventListener('online', reconnect); };
  }, [uid]);

  const queueDayReview = async (input: DayReviewInput, validateTimer?: () => void): Promise<void> => {
    const owner = uid;
    const current = () => Boolean(owner) && activeUid.current === owner;
    const intent = await prepareDayClosure(owner, {
      ...input,
      dayBoundaryHour: boundaryHour,
      dayStartTime: settings.dayStartTime,
      dayEndTime: settings.dayEndTime,
      dayScheduleGraceMinutes: settings.dayScheduleGraceMinutes,
    }, current);
    if (!current()) throw new Error('Your workspace changed. Open the review again.');
    validateTimer?.();
    if (input.ritual) assertTodayRitual(input.ritual.dateId, new Date(), boundaryHour);
    await persistDayClosure(intent);
    const dayWrite = intent.writes.find(write => write.collection === 'dayRecords');
    const endStatus = dayWrite?.patch?.endStatus;
    if (endStatus === 'on_time' || endStatus === 'late') {
      void autoLogSystemHabit(
        SYS_HABIT_END_ON_TIME_ID,
        input.dateId,
        endStatus === 'on_time' ? 'finished' : 'pending',
        intent.createdAt,
      );
    }
    if (current()) void retryDayClosure(intent, current).catch((err) => reportNonFatal('useDayCycle.retryDayClosure', err));
  };

  const retryPendingReview = async (intent: PendingDayClosure): Promise<void> => {
    if (intent.uid !== uid || activeUid.current !== uid) throw new Error('This review belongs to another workspace.');
    await retryDayClosure(intent, () => activeUid.current === intent.uid);
  };

  const cached = uid ? localCache.get<DayRecord[]>(uid, "dayRecords") : null;
  const [dayRecords, setDayRecords] = useState<DayRecord[]>(cached || []);
  const [loading, setLoading] = useState<boolean>(cached === null);
  const [hasFullHistory, setHasFullHistory] = useState(false);
  const hasFullHistoryRef = useRef(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const historyLeaseScopeRef = useRef<HistoryLeaseScope | null>(null);
  const historyWaitersRef = useRef<Array<() => void>>([]);
  const [historyLeaseActive, setHistoryLeaseActive] = useState(false);

  useEffect(() => {
    setHasFullHistory(false);
    hasFullHistoryRef.current = false;
    setLoadingHistory(false);
    setHistoryLeaseActive(false);
    const scope = createHistoryLeaseScope(uid);
    historyLeaseScopeRef.current = scope;
    const waiters = historyWaitersRef.current;
    waiters.splice(0).forEach((resolve) => resolve());
    return () => {
      if (historyLeaseScopeRef.current === scope) historyLeaseScopeRef.current = null;
      waiters.splice(0).forEach((resolve) => resolve());
    };
  }, [uid]);

  const acquireFullHistory = useCallback((): HistoryLease<void> => {
    const scope = historyLeaseScopeRef.current;
    if (!uid || !scope) {
      return { promise: Promise.resolve(), release: () => {} };
    }
    const onLastRelease = () => {
      if (historyLeaseScopeRef.current === scope) {
        setHistoryLeaseActive(false);
        setHasFullHistory(false);
        hasFullHistoryRef.current = false;
        setLoadingHistory(false);
      }
    };
    return acquireHistoryLease(
      scope,
      () => {
        if (hasFullHistoryRef.current) return Promise.resolve();
        setLoadingHistory(true);
        setHistoryLeaseActive(true);
        return new Promise<void>((resolve) => {
          historyWaitersRef.current.push(resolve);
        });
      },
      onLastRelease,
    );
  }, [uid]);

  useEffect(() => {
    if (!uid) {
      setDayRecords([]);
      setLoading(false);
      return;
    }

    const recordsRef = collection(db, "users", uid, "dayRecords");
    const q = historyLeaseActive
      ? query(recordsRef, orderBy("dateId", "desc"))
      : query(recordsRef, orderBy("dateId", "desc"), limit(60));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetched: DayRecord[] = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<DayRecord, "id">),
        }));
        setDayRecords(fetched);
        localCache.set(uid, "dayRecords", fetched.slice(0, 60));
        setLoading(false);
        if (historyLeaseActive) {
          hasFullHistoryRef.current = true;
          setHasFullHistory(true);
          setLoadingHistory(false);
          historyWaitersRef.current.splice(0).forEach((resolve) => resolve());
        }
      },
      (err) => {
        console.warn("[useDayCycle] Firestore error:", err);
        setLoading(false);
        setLoadingHistory(false);
        historyWaitersRef.current.splice(0).forEach((resolve) => resolve());
      }
    );

    return () => unsubscribe();
  }, [uid, historyLeaseActive]);

  // Find currently open day record (if any)
  const openDay = useMemo(() => {
    return selectActiveOpenDay(dayRecords, clockTodayId);
  }, [dayRecords, clockTodayId]);

  // Keep the active workspace pinned to the open day until it is manually closed.
  const activeDayId = useMemo(
    () => resolveStickyActiveDayId(clockTodayId, openDay),
    [clockTodayId, openDay],
  );

  // Find yesterday's dateId relative to the wall-clock activity day.
  const yesterdayId = useMemo(() => shiftCalendarDateId(clockTodayId, -1), [clockTodayId]);

  // Wall-clock Today's record
  const todayRecord = useMemo(() => {
    return dayRecords.find((r) => r.dateId === clockTodayId);
  }, [dayRecords, clockTodayId]);

  // Sticky active day's record
  const activeDayRecord = useMemo(() => {
    return openDay ?? dayRecords.find((r) => r.dateId === activeDayId);
  }, [openDay, dayRecords, activeDayId]);

  // Yesterday's record
  const yesterdayRecord = useMemo(() => {
    return dayRecords.find((r) => r.dateId === yesterdayId);
  }, [dayRecords, yesterdayId]);

  // True when an earlier day is still open past the wall-clock day boundary.
  const isYesterdayOpen = useMemo(() => {
    return isOpenDayOverdue(clockTodayId, openDay);
  }, [openDay, clockTodayId]);

  // Current day state
  const currentDayState: DayState = useMemo(() => {
    if (openDay) {
      return "open";
    }
    if (todayRecord) {
      return todayRecord.status;
    }
    return "not_started";
  }, [openDay, todayRecord]);

  // Attributed day ID for focus sessions and task completions
  const getAttributedDayId = useCallback((): string => {
    if (openDay) return openDay.dateId;
    if (todayRecord && todayRecord.status === "open") return todayRecord.dateId;
    return clockTodayId;
  }, [openDay, todayRecord, clockTodayId]);

  // Start Day
  const startDay = async (options?: {
    dateId?: string;
    topPriorities?: string[];
  }): Promise<DayRecord> => {
    if (!uid) throw new Error('Open a workspace before starting your day.');
    const targetDateId = options?.dateId || clockTodayId;
    const now = new Date().toISOString();
    const startTiming = computeDayTimingStatus({
      dateId: targetDateId,
      timestampIso: now,
      expectedTime: settings.dayStartTime,
      dayStartTime: settings.dayStartTime,
      graceMinutes: settings.dayScheduleGraceMinutes,
      kind: 'start',
    });

    const existing = dayRecords.find((r) => r.dateId === targetDateId);
    const newRecord: DayRecord = {
      id: targetDateId,
      dateId: targetDateId,
      status: "open",
      startedAt: now,
      expectedStartTime: startTiming.expectedTime,
      graceMinutesApplied: startTiming.graceMinutes,
      startVarianceMinutes: startTiming.varianceMinutes,
      startStatus: startTiming.status,
      topPriorities: options?.topPriorities ?? existing?.topPriorities ?? [],
      savedFocusQueue: null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await setDoc(doc(db, "users", uid, "dayRecords", targetDateId), sanitizeFirestorePayload(newRecord), { merge: true });
    // Permanently delete any previous day's temporarily saved focus queue snapshot once the new day starts.
    const priorSnapshots = dayRecords.filter((record) => record.dateId !== targetDateId && (record.savedFocusQueue || record.lastClosureId));
    if (priorSnapshots.length > 0) {
      const cleanupBatch = writeBatch(db);
      for (const record of priorSnapshots) {
        if (record.savedFocusQueue) {
          cleanupBatch.update(doc(db, "users", uid, "dayRecords", record.dateId), {
            savedFocusQueue: null,
            updatedAt: now,
          });
        }
        if (record.lastClosureId) {
          void deleteClosureRevertChunks(uid, record.dateId, db).catch((err) => reportNonFatal('useDayCycle.clearClosureRevertChunks', err));
        }
      }
      if (priorSnapshots.some((record) => record.savedFocusQueue)) {
        void cleanupBatch.commit().catch((err) => reportNonFatal('useDayCycle.clearSavedFocusQueues', err));
      }
    }
    focusQueueLifecycleRef.current?.clearPreviousDayQueue(targetDateId);
    if (settings.prioritizeTopTasksOnTop && newRecord.topPriorities?.length && taskPriorityPromoterRef.current) {
      void taskPriorityPromoterRef.current(targetDateId, newRecord.topPriorities, { recordUndo: false }).catch((err) => reportNonFatal('useDayCycle.promoteStartPriorities', err));
    }
    void autoLogSystemHabit(
      SYS_HABIT_START_ON_TIME_ID,
      targetDateId,
      startTiming.status === 'on_time' ? 'finished' : 'pending',
      now,
    );

    return newRecord;
  };

  // End Day
  const endDay = async (options?: {
    dateId?: string;
    intentionsForTomorrow?: string;
    snapshot?: DaySummarySnapshot;
  }): Promise<void> => {
    if (!uid) throw new Error('Open a workspace before closing your day.');
    const targetDateId = options?.dateId || openDay?.dateId || clockTodayId;
    const now = new Date().toISOString();
    const endTiming = computeDayTimingStatus({
      dateId: targetDateId,
      timestampIso: now,
      expectedTime: settings.dayEndTime,
      dayStartTime: settings.dayStartTime,
      graceMinutes: settings.dayScheduleGraceMinutes,
      kind: 'end',
    });

    const existing = dayRecords.find((r) => r.dateId === targetDateId);
    const updatedRecord: DayRecord = {
      ...(existing || {
        id: targetDateId,
        dateId: targetDateId,
        createdAt: now,
      }),
      status: "closed",
      endedAt: now,
      expectedEndTime: endTiming.expectedTime,
      graceMinutesApplied: endTiming.graceMinutes,
      endVarianceMinutes: endTiming.varianceMinutes,
      endStatus: endTiming.status,
      intentionsForTomorrow:
        options?.intentionsForTomorrow ?? existing?.intentionsForTomorrow,
      summarySnapshot: options?.snapshot ?? existing?.summarySnapshot,
      updatedAt: now,
    };

    await setDoc(doc(db, "users", uid, "dayRecords", targetDateId), sanitizeFirestorePayload(existing ? {
      status: updatedRecord.status,
      endedAt: now,
      expectedEndTime: endTiming.expectedTime,
      graceMinutesApplied: endTiming.graceMinutes,
      endVarianceMinutes: endTiming.varianceMinutes,
      endStatus: endTiming.status,
      updatedAt: now,
      ...(options?.intentionsForTomorrow !== undefined ? { intentionsForTomorrow: options.intentionsForTomorrow } : {}),
      ...(options?.snapshot !== undefined ? { summarySnapshot: options.snapshot } : {}),
    } : updatedRecord), { merge: true });
    void autoLogSystemHabit(
      SYS_HABIT_END_ON_TIME_ID,
      targetDateId,
      endTiming.status === 'on_time' ? 'finished' : 'pending',
      now,
    );
  };

  // Reopen Day
  const reopenDay = async (dateId: string): Promise<void> => {
    if (!uid) throw new Error('Open a workspace before reopening your day.');
    const targetRecord = dayRecords.find((record) => record.dateId === dateId);
    const savedQueue = targetRecord?.savedFocusQueue ?? null;
    await revertDayClosure(uid, dateId, db, targetRecord?.lastClosureId ?? null);
    focusQueueLifecycleRef.current?.restoreQueue(savedQueue, dateId);
  };

  // Quick close (for forgotten days)
  const quickCloseDay = async (dateId: string): Promise<void> => {
    await endDay({ dateId });
  };

  // Save top priorities on an arbitrary day record so users can plan tomorrow the night before.
  const setTopPrioritiesForDate = async (
    dateId: string,
    priorities: string[],
    options?: { skipAutoPromote?: boolean },
  ): Promise<void> => {
    if (!uid) throw new Error('Open a workspace before saving priorities.');
    const targetDateId = dateId || clockTodayId;
    const now = new Date().toISOString();
    const existing = dayRecords.find((r) => r.dateId === targetDateId);

    const updatedRecord: DayRecord = existing
      ? { ...existing, topPriorities: priorities, updatedAt: now }
      : {
          id: targetDateId,
          dateId: targetDateId,
          status: "not_started",
          topPriorities: priorities,
          createdAt: now,
          updatedAt: now,
        };

    await setDoc(doc(db, "users", uid, "dayRecords", targetDateId), sanitizeFirestorePayload(existing
      ? { topPriorities: priorities, updatedAt: now }
      : updatedRecord), { merge: true });

    const previous = new Set(existing?.topPriorities ?? []);
    const newlyAdded = priorities.filter((id) => !previous.has(id));
    if (!options?.skipAutoPromote && settings.prioritizeTopTasksOnTop && newlyAdded.length && taskPriorityPromoterRef.current) {
      // Bump newly prioritized tasks once so subsequent manual reordering stays free.
      void taskPriorityPromoterRef.current(targetDateId, newlyAdded, { recordUndo: false }).catch((err) => reportNonFatal('useDayCycle.promotePriorities', err));
    }
  };

  // Set Top Priorities for active day
  const setTopPriorities = async (priorities: string[]): Promise<void> => {
    await setTopPrioritiesForDate(openDay?.dateId || clockTodayId, priorities);
  };

  const actionsRef = useRef<Record<string, unknown>>({});
  actionsRef.current = {
    getAttributedDayId,
    startDay,
    endDay,
    reopenDay,
    quickCloseDay,
    setTopPriorities,
    setTopPrioritiesForDate,
    registerTaskPriorityPromoter,
    registerFocusQueueLifecycle,
    queueDayReview,
    retryPendingReview,
    acquireFullHistory,
  };
  const [getAction] = useState(() => createLatestActionMap(() => actionsRef.current));

  return useMemo(() => ({
    dayRecords,
    loading,
    hasFullHistory,
    loadingHistory,
    acquireFullHistory: getAction('acquireFullHistory') as typeof acquireFullHistory,
    clockTodayId,
    activeDayId,
    todayId: clockTodayId,
    yesterdayId,
    openDay,
    todayRecord,
    activeDayRecord,
    yesterdayRecord,
    isYesterdayOpen,
    currentDayState,
    getAttributedDayId: getAction('getAttributedDayId') as typeof getAttributedDayId,
    startDay: getAction('startDay') as typeof startDay,
    endDay: getAction('endDay') as typeof endDay,
    reopenDay: getAction('reopenDay') as typeof reopenDay,
    quickCloseDay: getAction('quickCloseDay') as typeof quickCloseDay,
    setTopPriorities: getAction('setTopPriorities') as typeof setTopPriorities,
    setTopPrioritiesForDate: getAction('setTopPrioritiesForDate') as typeof setTopPrioritiesForDate,
    registerTaskPriorityPromoter: getAction('registerTaskPriorityPromoter') as typeof registerTaskPriorityPromoter,
    registerFocusQueueLifecycle: getAction('registerFocusQueueLifecycle') as typeof registerFocusQueueLifecycle,
    pendingReviews,
    reviewRecoveryError,
    queueDayReview: getAction('queueDayReview') as typeof queueDayReview,
    retryPendingReview: getAction('retryPendingReview') as typeof retryPendingReview,
  }), [
    dayRecords,
    loading,
    hasFullHistory,
    loadingHistory,
    clockTodayId,
    activeDayId,
    yesterdayId,
    openDay,
    todayRecord,
    activeDayRecord,
    yesterdayRecord,
    isYesterdayOpen,
    currentDayState,
    pendingReviews,
    reviewRecoveryError,
    getAction,
  ]);
}

const DayCycleContext = createContext<ReturnType<typeof useDayCycleState> | null>(null);
export function DayCycleProvider({ children }: { children: ReactNode }) {
  const value = useDayCycleState();
  return createElement(DayCycleContext.Provider, { value }, children);
}
export function useDayCycle() {
  const value = useContext(DayCycleContext);
  if (!value) throw new Error("useDayCycle requires DayCycleProvider");
  return value;
}
export function useOptionalDayCycle() {
  return useContext(DayCycleContext);
}
