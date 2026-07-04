import { useEffect, useMemo, useState } from 'react';
import { Timestamp, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';
import type { DailyHabits, NewTimeSegment, TimeSegment } from '../types/habits';

interface UseHabitsReturn {
  segments: TimeSegment[];
  wishlistHabits: string[];
  loading: boolean;
  error: string | null;
  createSegment: (segment: NewTimeSegment) => Promise<void>;
  updateSegment: (id: string, updates: Partial<TimeSegment>) => Promise<void>;
  deleteSegment: (id: string) => Promise<void>;
  addHabit: (segmentId: string, habit: string) => Promise<void>;
  removeHabit: (segmentId: string, habitIndex: number) => Promise<void>;
  addWishlistHabit: (habit: string) => Promise<void>;
  removeWishlistHabit: (habitIndex: number) => Promise<void>;
}

function getTodayId(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function createSegmentId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `seg_${crypto.randomUUID()}`;
  }
  return `seg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function sortSegments(segments: TimeSegment[]): TimeSegment[] {
  return [...segments].sort((a, b) => {
    if (a.startTime !== b.startTime) return a.startTime.localeCompare(b.startTime);
    return a.endTime.localeCompare(b.endTime);
  });
}

export function useHabits(): UseHabitsReturn {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const todayId = useMemo(() => getTodayId(), []);
  const cacheKey = `habits:${todayId}` as const;
  const cached = uid ? localCache.get<TimeSegment[]>(uid, cacheKey) : null;

  const [segments, setSegments] = useState<TimeSegment[]>(cached ?? []);
  const [wishlistHabits, setWishlistHabits] = useState<string[]>([]);
  const [loading, setLoading] = useState(cached === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) {
      setSegments([]);
      setLoading(false);
      return;
    }

    const freshCached = localCache.get<TimeSegment[]>(uid, cacheKey);
    if (freshCached !== null) {
      setSegments(freshCached);
      setLoading(false);
    } else {
      setSegments([]);
      setLoading(true);
    }

    const habitsRef = doc(db, 'users', uid, 'dailyHabits', todayId);
    const unsubscribe = onSnapshot(
      habitsRef,
      (snapshot) => {
        const data = snapshot.data() as DailyHabits | undefined;
        const fetched = sortSegments(data?.segments ?? []);
        setSegments(fetched);
        setWishlistHabits(data?.wishlistHabits ?? []);
        localCache.set(uid, cacheKey, fetched);
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error('[useHabits] Firestore listener error:', err);
        setError('Failed to load habits. Please try again.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [uid, todayId, cacheKey]);

  const persistDailyHabits = async (
    nextSegments: TimeSegment[],
    nextWishlistHabits = wishlistHabits
  ): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');

    const sorted = sortSegments(nextSegments);
    const habitsRef = doc(db, 'users', uid, 'dailyHabits', todayId);
    await setDoc(
      habitsRef,
      {
        date: todayId,
        segments: sorted,
        wishlistHabits: nextWishlistHabits,
        updatedAt: Timestamp.now(),
      },
      { merge: true }
    );
  };

  const createSegment = async (segment: NewTimeSegment): Promise<void> => {
    const nextSegment: TimeSegment = {
      ...segment,
      id: createSegmentId(),
      habits: segment.habits.map((habit) => habit.trim()).filter(Boolean),
      createdAt: Timestamp.now(),
    };
    await persistDailyHabits([...segments, nextSegment]);
  };

  const updateSegment = async (id: string, updates: Partial<TimeSegment>): Promise<void> => {
    const nextSegments = segments.map((segment) =>
      segment.id === id
        ? {
            ...segment,
            ...updates,
            habits: updates.habits
              ? updates.habits.map((habit) => habit.trim()).filter(Boolean)
              : segment.habits,
          }
        : segment
    );
    await persistDailyHabits(nextSegments);
  };

  const deleteSegment = async (id: string): Promise<void> => {
    await persistDailyHabits(segments.filter((segment) => segment.id !== id));
  };

  const addHabit = async (segmentId: string, habit: string): Promise<void> => {
    const trimmed = habit.trim();
    if (!trimmed) return;
    const nextSegments = segments.map((segment) =>
      segment.id === segmentId
        ? { ...segment, habits: [...segment.habits, trimmed] }
        : segment
    );
    await persistDailyHabits(nextSegments);
  };

  const removeHabit = async (segmentId: string, habitIndex: number): Promise<void> => {
    const nextSegments = segments.map((segment) =>
      segment.id === segmentId
        ? { ...segment, habits: segment.habits.filter((_, index) => index !== habitIndex) }
        : segment
    );
    await persistDailyHabits(nextSegments);
  };

  const addWishlistHabit = async (habit: string): Promise<void> => {
    const trimmed = habit.trim();
    if (!trimmed) return;
    await persistDailyHabits(segments, [...wishlistHabits, trimmed]);
  };

  const removeWishlistHabit = async (habitIndex: number): Promise<void> => {
    await persistDailyHabits(
      segments,
      wishlistHabits.filter((_, index) => index !== habitIndex)
    );
  };

  return {
    segments,
    wishlistHabits,
    loading,
    error,
    createSegment,
    updateSegment,
    deleteSegment,
    addHabit,
    removeHabit,
    addWishlistHabit,
    removeWishlistHabit,
  };
}
