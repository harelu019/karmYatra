import { focusHabitCredits, normalizeFocusHabitWork } from '@/utils/focusHabitWork';
import { normalizeTaskWork, scaleTaskWork } from '@/utils/focusQueue';
import { createContext, createElement, useContext, type ReactNode } from "react";
import { createCsv } from "../utils/csv";
import { saveTextFile } from "@/lib/platform/files";
import { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  where,
} from "@/lib/dataStore";
import { db } from "../lib/firebase";
import { useAuth } from "../context/AuthContext";
import { localCache } from "../lib/localCache";
import { FocusSession, type FocusTaskWork } from "../types/focus";
import { getFocusDateId, getSessionFocusDayId } from "../utils/focusTime";
import { useSettings } from "../context/SettingsContext";
import { toast } from "@/lib/toast";

export interface NewFocusSessionInput {
  recordId?: string;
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

function useFocusSessionsState() {
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const { settings } = useSettings();

  const cached = uid ? localCache.get<FocusSession[]>(uid, "focusSessions") : null;
  const [sessions, setSessions] = useState<FocusSession[]>(cached ?? []);
  const [loading, setLoading] = useState(cached === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) {
      setSessions([]);
      setLoading(false);
      return;
    }

    const freshCached = localCache.get<FocusSession[]>(uid, "focusSessions");
    if (freshCached !== null) {
      setSessions(freshCached);
      setLoading(false);
    } else {
      setSessions([]);
      setLoading(true);
    }

    const colRef = collection(db, "users", uid, "focusSessions");
    const q = query(colRef, orderBy("startedAt", "desc"));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetched: FocusSession[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            schemaVersion: 1,
            id: docSnap.id,
            uid,
            mode: data.mode || "pomodoro",
            phase: data.phase || "focus",
            startedAt: data.startedAt || new Date().toISOString(),
            endedAt: data.endedAt || new Date().toISOString(),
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
            attributedDayId: getFocusDateId(new Date(data.startedAt || Date.now()), settings.dayBoundaryHour),
            notes: data.notes || "",
            distractions: Array.isArray(data.distractions) ? data.distractions : [],
            rating: typeof data.rating === "number" ? data.rating : undefined,
            ratingNote: data.ratingNote || undefined,
            createdAt: data.createdAt || new Date().toISOString(),
            updatedAt: data.updatedAt || new Date().toISOString(),
            isManual: Boolean(data.isManual),
          };
        });

        setSessions(fetched);
        localCache.set(uid, "focusSessions", fetched);
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error("[useFocusSessions] Firestore error:", err);
        setError("Failed to sync focus sessions.");
        setLoading(false);
      }
    );

    return () => unsubscribe();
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
    const replacedSession = sessions.find(session => session.id === newId);
    setSessions(previous => {
      const updated = [newSession, ...previous.filter(s => s.id !== newId)];
      localCache.set(uid, "focusSessions", updated);
      return updated;
    });

    try {
      await setDoc(docRef, newSession);
    } catch (error) {
      setSessions(previous => {
        const withoutFailedWrite = previous.filter(session => session.id !== newId);
        const updated = replacedSession ? [replacedSession, ...withoutFailedWrite] : withoutFailedWrite;
        localCache.set(uid, "focusSessions", updated);
        return updated;
      });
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
    const existing = sessions.find((session) => session.id === sessionId);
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

    setSessions(previous => {
      const updated = previous.map(s => s.id === sessionId ? { ...s, ...payload } : s);
      localCache.set(uid, "focusSessions", updated);
      return updated;
    });
  };

  const deleteSession = async (sessionId: string): Promise<void> => {
    if (!uid) throw new Error("User not authenticated");

    const docRef = doc(db, "users", uid, "focusSessions", sessionId);
    await deleteDoc(docRef);

    setSessions(previous => {
      const updated = previous.filter(s => s.id !== sessionId);
      localCache.set(uid, "focusSessions", updated);
      return updated;
    });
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

  const todayFocusDateId = getFocusDateId(new Date(), settings.dayBoundaryHour);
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
    try {
      if (exportFormat === "json") {
        const saved = await saveTextFile(`karmyatra_focus_sessions_${Date.now()}.json`, JSON.stringify(sessions, null, 2), { name: "Focus sessions", extensions: ["json"] });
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
      const rows = sessions.map((s) => [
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
    }
  };

  const habitCredits = useMemo(() => focusHabitCredits(sessions, settings.dayBoundaryHour), [sessions, settings.dayBoundaryHour]);

  return {
    sessions,
    habitCredits,
    loading,
    error,
    addSession,
    editSession,
    deleteSession,
    getSessionsForDate,
    getFocusSecondsForTask,
    todayFocusSeconds,
    exportData,
  };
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
