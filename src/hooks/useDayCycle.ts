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
  updateDoc,
  writeBatch,
  query,
  orderBy,
  limit,
} from "@/lib/dataStore";
import { db } from "../lib/firebase";
import { useAuth } from "../context/AuthContext";
import { useSettings } from "../context/SettingsContext";
import { localCache } from "../lib/localCache";
import { DayRecord, DayState, DaySummarySnapshot } from "../types/dayCycle";
import { getPendingDayClosures, persistDayClosure, prepareDayClosure, retryDayClosure, subscribeDayClosureQueue, type DayReviewInput, type PendingDayClosure } from '@/lib/dayClosure';
import { computeDayTimingStatus, SYS_HABIT_END_ON_TIME_ID, SYS_HABIT_START_ON_TIME_ID } from '@/utils/dayScheduleTiming';
import { useTasks } from './useTasks';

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
  const { todayId, boundaryHour } = useActivityDay();
  const { settings } = useSettings();
  const { promoteTasksToTopForDate } = useTasks();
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
            if (intent.state !== 'conflict') void retryDayClosure(intent, current).catch(() => {});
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
    if (current()) void retryDayClosure(intent, current).catch(() => {});
  };

  const retryPendingReview = async (intent: PendingDayClosure): Promise<void> => {
    if (intent.uid !== uid || activeUid.current !== uid) throw new Error('This review belongs to another workspace.');
    await retryDayClosure(intent, () => activeUid.current === intent.uid);
  };

  const cached = uid ? localCache.get<DayRecord[]>(uid, "dayRecords") : null;
  const [dayRecords, setDayRecords] = useState<DayRecord[]>(cached || []);
  const [loading, setLoading] = useState<boolean>(cached === null);

  useEffect(() => {
    if (!uid) {
      setDayRecords([]);
      setLoading(false);
      return;
    }

    const recordsRef = collection(db, "users", uid, "dayRecords");
    const q = query(recordsRef, orderBy("dateId", "desc"), limit(60));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetched: DayRecord[] = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<DayRecord, "id">),
        }));
        setDayRecords(fetched);
        localCache.set(uid, "dayRecords", fetched);
        setLoading(false);
      },
      (err) => {
        console.warn("[useDayCycle] Firestore error:", err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [uid]);

  // Find currently open day record (if any)
  const openDay = useMemo(() => {
    return dayRecords.find((r) => r.status === "open");
  }, [dayRecords]);

  // Find yesterday's dateId
  const yesterdayId = useMemo(() => {
    const [y, m, d] = todayId.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    date.setDate(date.getDate() - 1);
    const yStr = date.getFullYear();
    const mStr = String(date.getMonth() + 1).padStart(2, "0");
    const dStr = String(date.getDate()).padStart(2, "0");
    return `${yStr}-${mStr}-${dStr}`;
  }, [todayId]);

  // Today's record
  const todayRecord = useMemo(() => {
    return dayRecords.find((r) => r.dateId === todayId);
  }, [dayRecords, todayId]);

  // Yesterday's record
  const yesterdayRecord = useMemo(() => {
    return dayRecords.find((r) => r.dateId === yesterdayId);
  }, [dayRecords, yesterdayId]);

  // Check if yesterday is still open (forgot to end yesterday!)
  const isYesterdayOpen = useMemo(() => {
    return openDay && openDay.dateId < todayId;
  }, [openDay, todayId]);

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
    return todayId;
  }, [openDay, todayRecord, todayId]);

  // Start Day
  const startDay = async (options?: {
    dateId?: string;
    topPriorities?: string[];
  }): Promise<DayRecord> => {
    if (!uid) throw new Error('Open a workspace before starting your day.');
    const targetDateId = options?.dateId || todayId;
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
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await setDoc(doc(db, "users", uid, "dayRecords", targetDateId), sanitizeFirestorePayload(newRecord), { merge: true });
    if (settings.prioritizeTopTasksOnTop && newRecord.topPriorities?.length) {
      void promoteTasksToTopForDate(targetDateId, newRecord.topPriorities, { recordUndo: false }).catch(() => {});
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
    const targetDateId = options?.dateId || openDay?.dateId || todayId;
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
    const now = new Date().toISOString();
    await updateDoc(doc(db, "users", uid, "dayRecords", dateId), {
      status: "open", reopenedAt: now, updatedAt: now,
    });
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
    const targetDateId = dateId || todayId;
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
    if (!options?.skipAutoPromote && settings.prioritizeTopTasksOnTop && newlyAdded.length) {
      // Bump newly prioritized tasks once so subsequent manual reordering stays free.
      void promoteTasksToTopForDate(targetDateId, newlyAdded, { recordUndo: false }).catch(() => {});
    }
  };

  // Set Top Priorities for today
  const setTopPriorities = async (priorities: string[]): Promise<void> => {
    await setTopPrioritiesForDate(openDay?.dateId || todayId, priorities);
  };

  return {
    dayRecords,
    loading,
    todayId,
    yesterdayId,
    openDay,
    todayRecord,
    yesterdayRecord,
    isYesterdayOpen,
    currentDayState,
    getAttributedDayId,
    startDay,
    endDay,
    reopenDay,
    quickCloseDay,
    setTopPriorities,
    setTopPrioritiesForDate,
    pendingReviews,
    reviewRecoveryError,
    queueDayReview,
    retryPendingReview,
  };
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
