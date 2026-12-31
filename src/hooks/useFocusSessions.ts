import { focusHabitCredits, normalizeFocusHabitWork } from '@/utils/focusHabitWork';
import { normalizeTaskWork, scaleTaskWork } from '@/utils/focusQueue';
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { format, subDays } from "date-fns";
import { focusSessionRangeQueries } from '@/utils/focusSessionRangeQueries';
import { createCsv } from "../utils/csv";
import { saveTextFile } from "@/lib/platform/files";
import {
  collection,
  doc,
  getFullCollectionQuery,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  where,
  writeBatch,
} from "@/lib/dataStore";
import { db } from "../lib/firebase";
import { useAuth } from "../context/AuthContext";
import { localCache } from "../lib/localCache";
import { reportNonFatal } from '@/lib/diagnostics';
import { FocusSession, type FocusTaskWork } from "../types/focus";
import { getFocusDateId, getSessionFocusDayId } from "../utils/focusTime";
import { sessionTimestampIso } from "../utils/sessionTime";
import { useSettings } from "../context/SettingsContext";
import { toast } from "@/lib/toast";
import { HOT_DATA_WINDOW_DAYS } from '@/utils/analysisHistoryWindow';
import { getGoalFocusSeconds } from '@/utils/goalFocusTotals';
import { acquireHistoryLease, createHistoryLeaseScope, type HistoryLease, type HistoryLeaseScope } from '@/utils/historyLease';
import { useOptionalDayCycle } from './useDayCycle';
import { rollbackOptimisticFocusSession } from '@/utils/focusSessionRollback';
import { createLatestActionMap } from '@/utils/focusLatestActions';

export interface NewFocusSessionInput {
  recordId?: string;
  /** True when the session was already saved (e.g. auto-saved by Day Closure) and review only patches metadata. */
  alreadyPersisted?: boolean;
  taskAttributions?: FocusTaskWork[];
  habitAttributions?: FocusSession['habitAttributions'];
  completedHabitIds?: string[];
  habitDecisionAt?: string;
  mode: FocusSession["mode"];
  phase: FocusSession["phase"];
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  targetDurationSeconds: number;
  completed: boolean;
  focusCyclesCompleted?: number;
  focusRunId?: string;
  activeIntervals?: FocusSession['activeIntervals'];
  taskId?: string | null;
  taskTitle?: string | null;
  goalId?: string | null;
  goalTitle?: string | null;
  segmentId?: string | null;
  segmentName?: string | null;
  subject?: FocusSession["subject"];
  categoryId?: string | null;
  attributedDayId?: string;
  notes?: string;
  distractions?: string[];
  rating?: number;
  ratingNote?: string;
  isManual?: boolean;
}

function cleanFirestoreData<T extends Record<string, any>>(obj: T): Record<string, any> {
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      clean[key] = value;
    }
  }
  return clean;
}

function resolveFocusCyclesCompleted(session: {
  focusCyclesCompleted?: number;
  completed?: boolean;
  isManual?: boolean;
  phase?: FocusSession["phase"];
}): number {
  if (session.isManual || !session.completed || (session.phase && session.phase !== "focus")) return 0;
  if (typeof session.focusCyclesCompleted === "number" && Number.isFinite(session.focusCyclesCompleted)) {
    return Math.min(1, Math.max(0, Math.floor(session.focusCyclesCompleted)));
  }
  // Legacy focus records represent one completed block; manual time entries do not.
  return !session.isManual && session.completed ? 1 : 0;
}

function inferLegacyFocusRunId(documentId: string): string | undefined {
  // Older timer records used focus_<timerRunId>_<startedAtEpoch> as their stable ID.
  const match = /^focus_(.+)_\d{10,16}$/.exec(documentId);
  return match?.[1];
}

function mapDocToFocusSession(docSnap: { id: string; data: () => Record<string, any> }, uid: string, dayBoundaryHour: number): FocusSession {
  const data = docSnap.data();
  const fallbackStartedAt = new Date().toISOString();
  const startedAt = sessionTimestampIso(data.startedAt) ?? fallbackStartedAt;
  const endedAt = sessionTimestampIso(data.endedAt) ?? startedAt;
  const createdAt = sessionTimestampIso(data.createdAt) ?? fallbackStartedAt;
  const updatedAt = sessionTimestampIso(data.updatedAt) ?? createdAt;
  return {
    schemaVersion: 1,
    id: docSnap.id,
    uid,
    mode: data.mode || "pomodoro",
    phase: data.phase || "focus",
    startedAt,
    endedAt,
    durationSeconds: typeof data.durationSeconds === "number" ? data.durationSeconds : 0,
    targetDurationSeconds:
      typeof data.targetDurationSeconds === "number" ? data.targetDurationSeconds : 1500,
    completed: Boolean(data.completed),
    focusCyclesCompleted: resolveFocusCyclesCompleted({
      focusCyclesCompleted: data.focusCyclesCompleted,
      completed: Boolean(data.completed),
      isManual: Boolean(data.isManual),
      phase: data.phase || "focus",
    }),
    activeIntervals: Array.isArray(data.activeIntervals) ? data.activeIntervals : undefined,
    focusRunId: typeof data.focusRunId === "string" ? data.focusRunId : inferLegacyFocusRunId(docSnap.id),
    habitAttributions: Array.isArray(data.habitAttributions) ? normalizeFocusHabitWork(data.habitAttributions, data.durationSeconds) : undefined,
    completedHabitIds: Array.isArray(data.completedHabitIds) ? data.completedHabitIds.filter((id: unknown) => typeof id === 'string') : undefined,
    habitDecisionAt: typeof data.habitDecisionAt === 'string' ? data.habitDecisionAt : undefined,
    taskAttributions: Array.isArray(data.taskAttributions) ? normalizeTaskWork(data.taskAttributions) : undefined,
    taskId: data.taskId ?? null,
    taskTitle: data.taskTitle ?? null,
    segmentId: data.segmentId ?? null,
    segmentName: data.segmentName ?? null,
    subject: data.subject ?? null,
    categoryId: data.categoryId ?? null,
    attributedDayId: getFocusDateId(new Date(startedAt), dayBoundaryHour),
    notes: data.notes || "",
    distractions: Array.isArray(data.distractions) ? data.distractions : [],
    rating: typeof data.rating === "number" ? data.rating : undefined,
    ratingNote: data.ratingNote || undefined,
    createdAt,
    updatedAt,
    isManual: Boolean(data.isManual),
  };
}

function mergeFocusSessions(
  hot: FocusSession[],
  archive: FocusSession[],
  deletedIds: Set<string>,
): FocusSession[] {
  const byId = new Map<string, FocusSession>();
  for (const item of archive) {
    if (!deletedIds.has(item.id)) byId.set(item.id, item);
  }
  for (const item of hot) {
    if (!deletedIds.has(item.id)) byId.set(item.id, item);
  }
  return [...byId.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

function useFocusSessionsState() {
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const { settings } = useSettings();
  const activeUidRef = useRef(uid);
  activeUidRef.current = uid;
  const dayBoundaryHourRef = useRef(settings.dayBoundaryHour);
  dayBoundaryHourRef.current = settings.dayBoundaryHour;

  const cached = uid ? localCache.get<FocusSession[]>(uid, "focusSessions") : null;
  const [sessions, setSessions] = useState<FocusSession[]>(cached ?? []);
  const sessionsRef = useRef<FocusSession[]>(sessions);
  sessionsRef.current = sessions;
  const [loading, setLoading] = useState(cached === null);
  const [hasFullHistory, setHasFullHistory] = useState(false);
  const hasFullHistoryRef = useRef(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hotSessionsRef = useRef<FocusSession[]>(cached ?? []);
  const archiveSessionsRef = useRef<FocusSession[]>([]);
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const historyScopeRef = useRef<HistoryLeaseScope>(createHistoryLeaseScope(uid));
  if (historyScopeRef.current.uid !== uid) historyScopeRef.current = createHistoryLeaseScope(uid);
  const loadedHistoryScopeRef = useRef<HistoryLeaseScope | null>(null);
  const historyPromiseRef = useRef<{ scope: HistoryLeaseScope; promise: Promise<FocusSession[]> } | null>(null);

  useEffect(() => {
    hasFullHistoryRef.current = false;
    setHasFullHistory(false);
    const pendingCurrentUidHistory = historyPromiseRef.current?.scope.uid === uid;
    setLoadingHistory(pendingCurrentUidHistory);
    archiveSessionsRef.current = [];
    loadedHistoryScopeRef.current = null;
    deletedIdsRef.current = new Set();
    if (historyPromiseRef.current?.scope.uid !== uid) historyPromiseRef.current = null;

    if (!uid) {
      hotSessionsRef.current = [];
      setSessions([]);
      setLoading(false);
      return;
    }

    const freshCached = localCache.get<FocusSession[]>(uid, "focusSessions");
    if (freshCached !== null) {
      hotSessionsRef.current = freshCached;
      setSessions(freshCached);
      setLoading(false);
    } else {
      hotSessionsRef.current = [];
      setSessions([]);
      setLoading(true);
    }

    const hotWindowStartIso = `${format(subDays(new Date(), HOT_DATA_WINDOW_DAYS), 'yyyy-MM-dd')}T00:00:00.000Z`;
    const colRef = collection(db, "users", uid, "focusSessions");
    const q = query(colRef, where("startedAt", ">=", hotWindowStartIso), orderBy("startedAt", "desc"));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        if (activeUidRef.current !== uid) return;
        const fetched: FocusSession[] = snapshot.docs.map((docSnap) =>
          mapDocToFocusSession(docSnap, uid, dayBoundaryHourRef.current),
        );
        hotSessionsRef.current = fetched;
        const merged = mergeFocusSessions(fetched, archiveSessionsRef.current, deletedIdsRef.current);
        setSessions(merged);
        localCache.set(uid, "focusSessions", fetched);
        setLoading(false);
        setError(null);
      },
      (err) => {
        if (activeUidRef.current !== uid) return;
        reportNonFatal('useFocusSessions.listener', err);
        setError("Failed to sync focus sessions.");
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [uid]);

  const loadFullHistory = useCallback(async (scope: HistoryLeaseScope): Promise<FocusSession[]> => {
    if (!uid) return [];
    if (loadedHistoryScopeRef.current === scope && hasFullHistoryRef.current) {
      return mergeFocusSessions(hotSessionsRef.current, archiveSessionsRef.current, deletedIdsRef.current);
    }
    if (historyPromiseRef.current?.scope === scope) {
      setLoadingHistory(true);
      return historyPromiseRef.current.promise;
    }
    const targetUid = uid;
    setLoadingHistory(true);
    const request: Promise<FocusSession[]> = (async () => {
      try {
        const colRef = collection(db, "users", targetUid, "focusSessions");
        const snapshot = await getFullCollectionQuery(query(colRef, orderBy("startedAt", "desc")));
        if (activeUidRef.current !== targetUid || historyScopeRef.current !== scope || scope.consumers === 0) return [];
        const all = snapshot.docs.map((docSnap) =>
          mapDocToFocusSession(docSnap, targetUid, dayBoundaryHourRef.current),
        );
        archiveSessionsRef.current = all;
        const merged = mergeFocusSessions(hotSessionsRef.current, all, deletedIdsRef.current);
        hasFullHistoryRef.current = true;
        loadedHistoryScopeRef.current = scope;
        setHasFullHistory(true);
        sessionsRef.current = merged;
        setSessions(merged);
        return merged;
      } catch (err) {
        reportNonFatal('useFocusSessions.loadFullHistory', err);
        return sessionsRef.current;
      } finally {
        if (activeUidRef.current === targetUid && historyScopeRef.current === scope) setLoadingHistory(false);
      }
    })();
    const promise = request.finally(() => {
      if (historyPromiseRef.current?.promise === promise) historyPromiseRef.current = null;
    });
    historyPromiseRef.current = { scope, promise };
    return promise;
  }, [uid]);

  const acquireFullHistory = useCallback((): HistoryLease<FocusSession[]> => {
    const scope = historyScopeRef.current;
    return acquireHistoryLease(scope, () => loadFullHistory(scope), () => {
      if (historyScopeRef.current !== scope || activeUidRef.current !== scope.uid) return;
      archiveSessionsRef.current = [];
      loadedHistoryScopeRef.current = null;
      hasFullHistoryRef.current = false;
      setHasFullHistory(false);
      setLoadingHistory(false);
      const hot = mergeFocusSessions(hotSessionsRef.current, [], deletedIdsRef.current);
      sessionsRef.current = hot;
      setSessions(hot);
    });
  }, [loadFullHistory]);

  const subscribeToSessionRange = useCallback((
    rangeStartMs: number,
    rangeEndMs: number,
    onSessions: (sessions: FocusSession[], loading: boolean) => void,
    onError?: (error: Error) => void,
  ): (() => void) => {
    if (!uid) {
      onSessions([], false);
      return () => {};
    }
    const rangeStartDate = new Date(rangeStartMs);
    const rangeEndDate = new Date(rangeEndMs);
    if (!Number.isFinite(rangeStartDate.getTime()) || !Number.isFinite(rangeEndDate.getTime()) || rangeEndMs <= rangeStartMs) {
      onError?.(new Error('Invalid focus-session date range.'));
      onSessions([], false);
      return () => {};
    }

    const targetUid = uid;
    const sessionsRef = collection(db, 'users', targetUid, 'focusSessions');
    const queries = focusSessionRangeQueries(sessionsRef, rangeStartMs, rangeEndMs);
    const results: FocusSession[][] = [[], [], [], []];
    const initialized = [false, false, false, false];
    let pendingInitialSnapshots = queries.length;
    let disposed = false;

    const publish = () => {
      if (disposed || activeUidRef.current !== targetUid) return;
      const byId = new Map<string, FocusSession>();
      for (const records of results) {
        for (const session of records) {
          if (!deletedIdsRef.current.has(session.id)) byId.set(session.id, session);
        }
      }
      onSessions([...byId.values()].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)), pendingInitialSnapshots > 0);
    };

    onSessions([], true);
    const unsubscribers: Array<() => void> = [];
    try {
      queries.forEach((rangeQuery, index) => {
        unsubscribers.push(onSnapshot(
          rangeQuery,
          snapshot => {
            if (disposed || activeUidRef.current !== targetUid) return;
            results[index] = snapshot.docs.map(docSnap => mapDocToFocusSession(docSnap, targetUid, dayBoundaryHourRef.current));
            if (!initialized[index]) {
              initialized[index] = true;
              pendingInitialSnapshots -= 1;
            }
            publish();
          },
          error => {
            if (disposed || activeUidRef.current !== targetUid) return;
            if (!initialized[index]) {
              initialized[index] = true;
              pendingInitialSnapshots -= 1;
              publish();
            }
            onError?.(error);
          },
        ));
      });
    } catch (failure) {
      disposed = true;
      unsubscribers.forEach(unsubscribe => unsubscribe());
      onSessions([], false);
      onError?.(failure instanceof Error ? failure : new Error('Could not subscribe to focus sessions for this date range.'));
      return () => {};
    }

    return () => {
      disposed = true;
      unsubscribers.forEach(unsubscribe => unsubscribe());
    };
  }, [uid]);

  const addSession = async (input: NewFocusSessionInput): Promise<string> => {
    if (!uid) throw new Error("User not authenticated");

    if (![input.durationSeconds, input.targetDurationSeconds].every(value => Number.isFinite(value) && value >= 0) ||
        !Number.isFinite(Date.parse(input.startedAt)) || !Number.isFinite(Date.parse(input.endedAt)) ||
        Date.parse(input.endedAt) < Date.parse(input.startedAt)) throw new Error("Invalid focus session time");
    const newId = input.recordId ?? `session_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const nowIso = new Date().toISOString();

    const rawSession: Record<string, any> = {
      schemaVersion: 1,
      id: newId,
      uid,
      mode: input.mode,
      phase: input.phase,
      startedAt: input.startedAt,
      endedAt: input.endedAt,
      durationSeconds: Math.max(0, Math.floor(input.durationSeconds)),
      targetDurationSeconds: Math.max(0, Math.floor(input.targetDurationSeconds)),
      completed: input.completed,
      focusCyclesCompleted: resolveFocusCyclesCompleted(input),
      focusRunId: input.focusRunId,
      activeIntervals: input.activeIntervals,
      taskAttributions: input.taskAttributions,
      habitAttributions: input.habitAttributions ? normalizeFocusHabitWork(input.habitAttributions, input.durationSeconds) : undefined,
      completedHabitIds: input.completedHabitIds,
      habitDecisionAt: input.habitDecisionAt,
      taskId: input.taskId ?? null,
      taskTitle: input.taskTitle ?? null,
      goalId: input.goalId ?? null,
      goalTitle: input.goalTitle ?? null,
      segmentId: input.segmentId ?? null,
      segmentName: input.segmentName ?? null,
      subject: input.subject ?? null,
      categoryId: input.categoryId ?? null,
      attributedDayId: getFocusDateId(new Date(input.startedAt), settings.dayBoundaryHour),
      notes: input.notes?.trim() || "",
      distractions: input.distractions || [],
      rating: typeof input.rating === "number" ? input.rating : null,
      ratingNote: input.ratingNote?.trim() || null,
      createdAt: nowIso,
      updatedAt: nowIso,
      isManual: Boolean(input.isManual),
    };

    const newSession = cleanFirestoreData(rawSession) as FocusSession;
    const docRef = doc(db, "users", uid, "focusSessions", newId);

    // Reflect the locally durable write immediately. Cloud writes may remain
    // pending until connectivity returns, but that must not block completion UI.
    const replacedSession = hotSessionsRef.current.find((session) => session.id === newId);
    deletedIdsRef.current.delete(newId);
    hotSessionsRef.current = [newSession, ...hotSessionsRef.current.filter((s) => s.id !== newId)];
    localCache.set(uid, "focusSessions", hotSessionsRef.current);
    setSessions((previous) => [newSession, ...previous.filter((s) => s.id !== newId)]);

    try {
      await setDoc(docRef, newSession);
    } catch (error) {
      hotSessionsRef.current = rollbackOptimisticFocusSession(
        hotSessionsRef.current,
        newId,
        nowIso,
        replacedSession,
      );
      localCache.set(uid, "focusSessions", hotSessionsRef.current);
      setSessions((previous) =>
        rollbackOptimisticFocusSession(previous, newId, nowIso, replacedSession),
      );
      throw error;
    }

    return newId;
  };

  const editSession = async (
    sessionId: string,
    edits: Partial<FocusSession>
  ): Promise<void> => {
    if (!uid) throw new Error("User not authenticated");

    const docRef = doc(db, "users", uid, "focusSessions", sessionId);
    const existing =
      hotSessionsRef.current.find((session) => session.id === sessionId)
      ?? archiveSessionsRef.current.find((session) => session.id === sessionId);
    const merged = { ...existing, ...edits };
    const cycleCountChanged = "completed" in edits || "isManual" in edits;
    const focusCyclesCompleted = edits.focusCyclesCompleted === undefined && cycleCountChanged
      ? !merged.isManual && merged.completed ? 1 : 0
      : resolveFocusCyclesCompleted(merged);
    const attributionEdits = !edits.taskAttributions && existing?.taskAttributions?.length
      ? edits.taskId !== undefined && edits.taskId !== existing.taskId ? { taskAttributions: [] }
        : edits.durationSeconds !== undefined ? { taskAttributions: scaleTaskWork(existing.taskAttributions, edits.durationSeconds) } : {}
      : {};
    const payload = cleanFirestoreData({
      ...edits,
      ...attributionEdits,
      ...(edits.durationSeconds !== undefined && !edits.habitAttributions && existing?.habitAttributions?.length ? {
        habitAttributions: normalizeFocusHabitWork(existing.habitAttributions.map(work => ({ ...work,
          durationSeconds: existing.durationSeconds > 0 ? work.durationSeconds * edits.durationSeconds! / existing.durationSeconds : 0,
        })), edits.durationSeconds),
      } : {}),
      ...(typeof edits.startedAt === "string" && Number.isFinite(Date.parse(edits.startedAt))
        ? { attributedDayId: getFocusDateId(new Date(edits.startedAt), settings.dayBoundaryHour) }
        : {}),
      focusCyclesCompleted,
      updatedAt: new Date().toISOString(),
    });
    await updateDoc(docRef, payload);

    hotSessionsRef.current = hotSessionsRef.current.map((s) => s.id === sessionId ? { ...s, ...payload } : s);
    archiveSessionsRef.current = archiveSessionsRef.current.map((s) => s.id === sessionId ? { ...s, ...payload } : s);
    localCache.set(uid, "focusSessions", hotSessionsRef.current);
    setSessions((previous) => previous.map((s) => s.id === sessionId ? { ...s, ...payload } : s));
  };

  const deleteSession = async (sessionId: string): Promise<void> => {
    if (!uid) throw new Error("User not authenticated");

    const docRef = doc(db, "users", uid, "focusSessions", sessionId);
    await deleteDoc(docRef);

    deletedIdsRef.current.add(sessionId);
    hotSessionsRef.current = hotSessionsRef.current.filter((s) => s.id !== sessionId);
    archiveSessionsRef.current = archiveSessionsRef.current.filter((s) => s.id !== sessionId);
    localCache.set(uid, "focusSessions", hotSessionsRef.current);
    setSessions((previous) => previous.filter((s) => s.id !== sessionId));
  };

  const getSessionsForDate = (dateId: string): FocusSession[] => {
    return sessions.filter(
      (s) => getSessionFocusDayId(s, settings.dayBoundaryHour) === dateId
    );
  };

  const getFocusSecondsForTask = (taskId: string): number => {
    return sessions
      .filter((s) => s.phase === "focus")
      .reduce((sum, s) => sum + (s.taskAttributions?.length ? s.taskAttributions.filter(part => part.taskId === taskId).reduce((seconds, part) => seconds + part.durationSeconds, 0) : s.taskId === taskId ? s.durationSeconds : 0), 0);
  };

  /** Totals explicit goal-linked focus logs without inferring work from task completion. */
  const getFocusSecondsForGoal = (goalId: string): number => getGoalFocusSeconds(sessions, goalId);

  const dayCycle = useOptionalDayCycle();
  const todayFocusDateId = dayCycle?.activeDayId ?? getFocusDateId(new Date(), settings.dayBoundaryHour);
  const todayFocusSeconds = useMemo(() => {
    return sessions
      .filter(
        (s) =>
          s.phase === "focus" &&
          getSessionFocusDayId(s, settings.dayBoundaryHour) === todayFocusDateId
      )
      .reduce((acc, curr) => acc + curr.durationSeconds, 0);
  }, [sessions, todayFocusDateId, settings.dayBoundaryHour]);

  const exportData = async (exportFormat: "json" | "csv") => {
    const historyLease = acquireFullHistory();
    try {
      const exportSessions = await historyLease.promise;
      if (exportFormat === "json") {
        const saved = await saveTextFile(`karmyatra_focus_sessions_${Date.now()}.json`, JSON.stringify(exportSessions, null, 2), { name: "Focus sessions", extensions: ["json"] });
        if (saved) toast.success("Focus sessions exported as JSON");
      } else {
        const headers = [
          "ID",
          "Mode",
          "Phase",
          "Started At",
          "Ended At",
          "Duration (Seconds)",
          "Completed",
          "Focus Cycles Completed",
          "Focus Category",
          "Task Title",
          "Task Time Breakdown",
          "Segment Name",
          "Rating (1-5)",
          "Notes",
        ];
        const rows = exportSessions.map((s) => [
          s.id,
          s.mode,
          s.phase,
          s.startedAt,
          s.endedAt,
          s.durationSeconds,
          s.completed ? "Yes" : "No",
          resolveFocusCyclesCompleted(s),
          s.subject || "",
          s.taskTitle || "",
          s.taskAttributions?.map(part => `${part.taskTitle || "Unlinked"}: ${part.durationSeconds}s`).join("; ") || "",
          s.segmentName || "",
          s.rating ?? "",
          s.notes || "",
        ]);
        const saved = await saveTextFile(`karmyatra_focus_sessions_${Date.now()}.csv`, createCsv([headers, ...rows]), { name: "Focus sessions", extensions: ["csv"] }, "text/csv;charset=utf-8");
        if (saved) toast.success("Focus sessions exported as CSV");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export focus sessions");
    } finally {
      historyLease.release();
    }
  };

  const assignCategoryToSessions = useCallback(async (
    sessionIds: readonly string[],
    targetCategory: { id: string; name: string } | null,
  ): Promise<number> => {
    if (!uid) throw new Error("User not authenticated");
    const uniqueIds = [...new Set(sessionIds.filter(Boolean))];
    if (uniqueIds.length === 0) return 0;

    const updatedAt = new Date().toISOString();
    const categoryId = targetCategory ? targetCategory.id : null;
    const subject = targetCategory ? targetCategory.name : null;

    for (let offset = 0; offset < uniqueIds.length; offset += 400) {
      const batch = writeBatch(db);
      const chunk = uniqueIds.slice(offset, offset + 400);
      for (const sessionId of chunk) {
        batch.update(doc(db, "users", uid, "focusSessions", sessionId), {
          categoryId,
          subject,
          updatedAt,
        });
      }
      await batch.commit();
    }

    const idSet = new Set(uniqueIds);
    const applyPatch = (list: FocusSession[]) =>
      list.map((s) => (idSet.has(s.id) ? { ...s, categoryId, subject, updatedAt } : s));

    hotSessionsRef.current = applyPatch(hotSessionsRef.current);
    archiveSessionsRef.current = applyPatch(archiveSessionsRef.current);
    localCache.set(uid, "focusSessions", hotSessionsRef.current);
    setSessions((previous) => applyPatch(previous));

    return uniqueIds.length;
  }, [uid]);

  const habitCredits = useMemo(() => focusHabitCredits(sessions, settings.dayBoundaryHour), [sessions, settings.dayBoundaryHour]);

  const actionsRef = useRef<Record<string, unknown>>({});
  actionsRef.current = {
    acquireFullHistory,
    subscribeToSessionRange,
    addSession,
    editSession,
    deleteSession,
    assignCategoryToSessions,
    getSessionsForDate,
    getFocusSecondsForTask,
    getFocusSecondsForGoal,
    exportData,
  };
  const [getAction] = useState(() => createLatestActionMap(() => actionsRef.current));

  return useMemo(() => ({
    workspaceUid: uid,
    sessions,
    habitCredits,
    loading,
    hasFullHistory,
    loadingHistory,
    acquireFullHistory: getAction('acquireFullHistory') as typeof acquireFullHistory,
    subscribeToSessionRange: getAction('subscribeToSessionRange') as typeof subscribeToSessionRange,
    error,
    addSession: getAction('addSession') as typeof addSession,
    editSession: getAction('editSession') as typeof editSession,
    deleteSession: getAction('deleteSession') as typeof deleteSession,
    assignCategoryToSessions: getAction('assignCategoryToSessions') as typeof assignCategoryToSessions,
    getSessionsForDate: getAction('getSessionsForDate') as typeof getSessionsForDate,
    getFocusSecondsForTask: getAction('getFocusSecondsForTask') as typeof getFocusSecondsForTask,
    getFocusSecondsForGoal: getAction('getFocusSecondsForGoal') as typeof getFocusSecondsForGoal,
    todayFocusSeconds,
    exportData: getAction('exportData') as typeof exportData,
  }), [uid, sessions, habitCredits, loading, hasFullHistory, loadingHistory, error, todayFocusSeconds, getAction]);
}

const FocusSessionsContext = createContext<ReturnType<typeof useFocusSessionsState> | null>(null);
export function FocusSessionsProvider({ children }: { children: ReactNode }) {
  const value = useFocusSessionsState();
  return createElement(FocusSessionsContext.Provider, { value }, children);
}
export function useFocusSessions() {
  const value = useContext(FocusSessionsContext);
  if (!value) throw new Error("useFocusSessions requires FocusSessionsProvider");
  return value;
}
