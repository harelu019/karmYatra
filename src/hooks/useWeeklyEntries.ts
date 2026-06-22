// ─── useWeeklyEntries ─────────────────────────────────────────────
// Fetches reflection entries from the past 7 calendar days.
//
// ⚠️  TWO THINGS TO VERIFY before this works:
//
//  1. Firebase import path (line 16) — adjust to your init file
//  2. Reflection field names (lines 28-30) — must match your Firestore schema
//     Common alternatives:
//       wrong:     'wrongDid' | 'didWrong' | 'mistakes' | 'wrong'
//       proud:     'proudOf'  | 'wins'     | 'good'     | 'proud'
//       intentions:'tomorrow' | 'goals'    | 'improve'  | 'intentions'

import { useState, useEffect } from 'react';
import {
  collection,
  query,
  where,
  orderBy,
  getDocs,
} from 'firebase/firestore';
import { getAuth, onAuthStateChanged } from 'firebase/auth';
import { db } from '@/lib/firebase'; // 👈 adjust to your firebase init path

// ── Reflection type ──────────────────────────────────────────────
// ⚠️  Update field names below to match YOUR Firestore documents
export interface Reflection {
  id: string;
  wrong: string;       // 👈 "What I did wrong"       — verify field name
  proud: string;       // 👈 "What I'm proud of"      — verify field name
  intentions: string;  // 👈 "Tomorrow's intentions"  — verify field name
  createdAt: string;   // ISO 8601 timestamp (e.g. "2026-06-22T22:30:00.000Z")
}

export interface WeeklyEntriesResult {
  entries: Reflection[];
  entryCount: number;
  weekRange: { start: Date; end: Date };
  loading: boolean;
  error: string | null;
}

// ── Date helpers ─────────────────────────────────────────────────

/** Returns the ISO date string for 7 days ago at midnight */
function getSevenDaysAgo(): string {
  const d = new Date();
  d.setDate(d.getDate() - 6); // last 7 days inclusive of today
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function getStartOfToday(): string {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d.toISOString();
}

// ── Hook ─────────────────────────────────────────────────────────

export function useWeeklyEntries(): WeeklyEntriesResult {
  const [userId, setUserId] = useState<string | null>(null);
  const [entries, setEntries] = useState<Reflection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - 6);
  weekStart.setHours(0, 0, 0, 0);
  const weekEnd = new Date();

  // Auth listener
  useEffect(() => {
    const auth = getAuth();
    const unsub = onAuthStateChanged(auth, (user) => {
      setUserId(user?.uid ?? null);
      if (!user) {
        setEntries([]);
        setLoading(false);
      }
    });
    return () => unsub();
  }, []);

  // Fetch entries when user is ready
  useEffect(() => {
    if (!userId) return;

    setLoading(true);
    setError(null);

    const reflectionsRef = collection(db, 'users', userId, 'reflections');

    // Query: entries from the last 7 days, sorted oldest → newest
    const q = query(
      reflectionsRef,
      where('createdAt', '>=', getSevenDaysAgo()),
      where('createdAt', '<=', getStartOfToday()),
      orderBy('createdAt', 'asc')
    );

    getDocs(q)
      .then((snapshot) => {
        const fetched: Reflection[] = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...(doc.data() as Omit<Reflection, 'id'>),
        }));
        setEntries(fetched);
      })
      .catch((err) => {
        console.error('[useWeeklyEntries] Error fetching entries:', err);
        setError('Could not load this week\'s entries.');
      })
      .finally(() => setLoading(false));
  }, [userId]);

  return {
    entries,
    entryCount: entries.length,
    weekRange: { start: weekStart, end: weekEnd },
    loading,
    error,
  };
}
