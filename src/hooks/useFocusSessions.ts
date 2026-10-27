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
} from "firebase/firestore";
import { db } from "../lib/firebase";
import { useAuth } from "../context/AuthContext";
import { localCache } from "../lib/localCache";
import { FocusSession } from "../types/focus";
import { getFocusDateId } from "../utils/focusTime";
import { useSettings } from "../context/SettingsContext";
import { toast } from "sonner";

export interface NewFocusSessionInput {
  mode: FocusSession["mode"];
  phase: FocusSession["phase"];
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  targetDurationSeconds: number;
  completed: boolean;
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

export function useFocusSessions() {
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
            taskId: data.taskId ?? null,
            taskTitle: data.taskTitle ?? null,
            segmentId: data.segmentId ?? null,
            segmentName: data.segmentName ?? null,
            subject: data.subject ?? null,
            categoryId: data.categoryId ?? null,
            attributedDayId:
              data.attributedDayId ||
              getFocusDateId(new Date(data.startedAt || Date.now()), settings.dayBoundaryHour),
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

    const newId = `session_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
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
      taskId: input.taskId ?? null,
      taskTitle: input.taskTitle ?? null,
      segmentId: input.segmentId ?? null,
      segmentName: input.segmentName ?? null,
      subject: input.subject ?? null,
      categoryId: input.categoryId ?? null,
      attributedDayId:
        input.attributedDayId ||
        getFocusDateId(new Date(input.startedAt), settings.dayBoundaryHour),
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
    await setDoc(docRef, newSession);

    // Optimistic local update
    const updated = [newSession, ...sessions.filter((s) => s.id !== newId)];
    setSessions(updated);
    localCache.set(uid, "focusSessions", updated);

    return newId;
  };

  const editSession = async (
    sessionId: string,
    edits: Partial<FocusSession>
  ): Promise<void> => {
    if (!uid) throw new Error("User not authenticated");

    const docRef = doc(db, "users", uid, "focusSessions", sessionId);
    const payload = cleanFirestoreData({
      ...edits,
      updatedAt: new Date().toISOString(),
    });
    await updateDoc(docRef, payload);

    const updated = sessions.map((s) => (s.id === sessionId ? { ...s, ...payload } : s));
    setSessions(updated);
    localCache.set(uid, "focusSessions", updated);
  };

  const deleteSession = async (sessionId: string): Promise<void> => {
    if (!uid) throw new Error("User not authenticated");

    const docRef = doc(db, "users", uid, "focusSessions", sessionId);
    await deleteDoc(docRef);

    const updated = sessions.filter((s) => s.id !== sessionId);
    setSessions(updated);
    localCache.set(uid, "focusSessions", updated);
  };

  const getSessionsForDate = (dateId: string): FocusSession[] => {
    return sessions.filter(
      (s) => getFocusDateId(s.startedAt, settings.dayBoundaryHour) === dateId
    );
  };

  const getFocusSecondsForTask = (taskId: string): number => {
    return sessions
      .filter((s) => s.taskId === taskId && s.phase === "focus")
      .reduce((sum, s) => sum + s.durationSeconds, 0);
  };

  const todayFocusDateId = getFocusDateId(new Date(), settings.dayBoundaryHour);
  const todayFocusSeconds = useMemo(() => {
    return sessions
      .filter(
        (s) =>
          s.phase === "focus" &&
          getFocusDateId(s.startedAt, settings.dayBoundaryHour) === todayFocusDateId
      )
      .reduce((acc, curr) => acc + curr.durationSeconds, 0);
  }, [sessions, todayFocusDateId, settings.dayBoundaryHour]);

  const exportData = (exportFormat: "json" | "csv") => {
    if (exportFormat === "json") {
      const dataStr =
        "data:text/json;charset=utf-8," +
        encodeURIComponent(JSON.stringify(sessions, null, 2));
      const downloadAnchor = document.createElement("a");
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute("download", `lumina_focus_sessions_${Date.now()}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      toast.success("Focus sessions exported as JSON");
    } else {
      const headers = [
        "ID",
        "Mode",
        "Phase",
        "Started At",
        "Ended At",
        "Duration (Seconds)",
        "Completed",
        "Subject",
        "Task Title",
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
        s.subject || "",
        (s.taskTitle || "").replace(/"/g, '""'),
        (s.segmentName || "").replace(/"/g, '""'),
        s.rating ?? "",
        (s.notes || "").replace(/"/g, '""'),
      ]);
      const csvContent =
        "data:text/csv;charset=utf-8," +
        [headers.join(","), ...rows.map((e) => e.map((x) => `"${x}"`).join(","))].join("\n");
      const encodedUri = encodeURI(csvContent);
      const downloadAnchor = document.createElement("a");
      downloadAnchor.setAttribute("href", encodedUri);
      downloadAnchor.setAttribute("download", `lumina_focus_sessions_${Date.now()}.csv`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      toast.success("Focus sessions exported as CSV");
    }
  };

  return {
    sessions,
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
