import { useLocalDateId } from "./useWallClock";
import { createContext, createElement, useContext, type ReactNode } from "react";
import { useState, useEffect, useMemo, useCallback } from "react";
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
  query,
  orderBy,
  limit,
} from "@/lib/dataStore";
import { db } from "../lib/firebase";
import { useAuth } from "../context/AuthContext";
import { localCache } from "../lib/localCache";
import { getTodayId } from "./useHabits";
import { DayRecord, DayState, DaySummarySnapshot } from "../types/dayCycle";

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
  const todayId = useLocalDateId();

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
    const targetDateId = options?.dateId || todayId;
    const now = new Date().toISOString();

    const newRecord: DayRecord = {
      id: targetDateId,
      dateId: targetDateId,
      status: "open",
      startedAt: now,
      topPriorities: options?.topPriorities || [],
      createdAt: now,
      updatedAt: now,
    };

    const nextList = [
      newRecord,
      ...dayRecords.filter((r) => r.dateId !== targetDateId),
    ];
    setDayRecords(nextList);

    if (uid) {
      localCache.set(uid, "dayRecords", nextList);
      try {
        const docRef = doc(db, "users", uid, "dayRecords", targetDateId);
        await setDoc(docRef, sanitizeFirestorePayload(newRecord));
      } catch (e) {
        console.error("[useDayCycle] Failed to start day:", e);
      }
    }

    return newRecord;
  };

  // End Day
  const endDay = async (options?: {
    dateId?: string;
    intentionsForTomorrow?: string;
    snapshot?: DaySummarySnapshot;
  }): Promise<void> => {
    const targetDateId = options?.dateId || openDay?.dateId || todayId;
    const now = new Date().toISOString();

    const existing = dayRecords.find((r) => r.dateId === targetDateId);
    const updatedRecord: DayRecord = {
      ...(existing || {
        id: targetDateId,
        dateId: targetDateId,
        createdAt: now,
      }),
      status: "closed",
      endedAt: now,
      intentionsForTomorrow:
        options?.intentionsForTomorrow ?? existing?.intentionsForTomorrow,
      summarySnapshot: options?.snapshot ?? existing?.summarySnapshot,
      updatedAt: now,
    };

    const nextList = dayRecords.map((r) =>
      r.dateId === targetDateId ? updatedRecord : r
    );
    if (!existing) nextList.unshift(updatedRecord);
    setDayRecords(nextList);

    if (uid) {
      localCache.set(uid, "dayRecords", nextList);
      try {
        const docRef = doc(db, "users", uid, "dayRecords", targetDateId);
        await setDoc(docRef, sanitizeFirestorePayload(updatedRecord), { merge: true });
      } catch (e) {
        console.error("[useDayCycle] Failed to end day:", e);
      }
    }
  };

  // Reopen Day
  const reopenDay = async (dateId: string): Promise<void> => {
    const now = new Date().toISOString();
    const existing = dayRecords.find((r) => r.dateId === dateId);
    if (!existing) return;

    const updatedRecord: DayRecord = {
      ...existing,
      status: "open",
      reopenedAt: now,
      updatedAt: now,
    };

    const nextList = dayRecords.map((r) =>
      r.dateId === dateId ? updatedRecord : r
    );
    setDayRecords(nextList);

    if (uid) {
      localCache.set(uid, "dayRecords", nextList);
      try {
        const docRef = doc(db, "users", uid, "dayRecords", dateId);
        await updateDoc(docRef, {
          status: "open",
          reopenedAt: now,
          updatedAt: now,
        });
      } catch (e) {
        console.error("[useDayCycle] Failed to reopen day:", e);
      }
    }
  };

  // Quick close (for forgotten days)
  const quickCloseDay = async (dateId: string): Promise<void> => {
    await endDay({ dateId });
  };

  // Set Top Priorities for today
  const setTopPriorities = async (priorities: string[]): Promise<void> => {
    const targetDateId = openDay?.dateId || todayId;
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

    const nextList = dayRecords.some((r) => r.dateId === targetDateId)
      ? dayRecords.map((r) => (r.dateId === targetDateId ? updatedRecord : r))
      : [updatedRecord, ...dayRecords];

    setDayRecords(nextList);

    if (uid) {
      localCache.set(uid, "dayRecords", nextList);
      try {
        const docRef = doc(db, "users", uid, "dayRecords", targetDateId);
        await setDoc(docRef, updatedRecord, { merge: true });
      } catch (e) {
        console.error("[useDayCycle] Failed to set top priorities:", e);
      }
    }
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
