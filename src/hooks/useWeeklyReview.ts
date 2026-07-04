import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';

export interface WeeklyReviewResponses {
  goalsProgress: string;
  habitAdherence: string;
  challenges: string;
  bigWin: string;
}

export interface WeeklyReview {
  weekId: string;
  weekStartDate: string;
  weekEndDate: string;
  responses: WeeklyReviewResponses;
  createdAt?: unknown;
  updatedAt?: unknown;
  draftSavedAt?: unknown;
}

export const EMPTY_WEEKLY_REVIEW_RESPONSES: WeeklyReviewResponses = {
  goalsProgress: '',
  habitAdherence: '',
  challenges: '',
  bigWin: '',
};

function startOfIsoWeek(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  const day = copy.getDay() || 7;
  copy.setDate(copy.getDate() - day + 1);
  return copy;
}

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getIsoWeekYear(date: Date): number {
  const target = new Date(date.valueOf());
  target.setDate(target.getDate() + 4 - (target.getDay() || 7));
  return target.getFullYear();
}

function getIsoWeekNumber(date: Date): number {
  const target = new Date(date.valueOf());
  target.setDate(target.getDate() + 4 - (target.getDay() || 7));
  const yearStart = new Date(target.getFullYear(), 0, 1);
  return Math.ceil((((target.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
}

export function getWeekId(date: Date = new Date()): string {
  const year = getIsoWeekYear(date);
  const week = getIsoWeekNumber(date);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

export function getWeekDates(weekId: string): { start: string; end: string } {
  const [yearStr, weekStr] = weekId.split('-W');
  const year = Number(yearStr);
  const week = Number(weekStr);
  const jan4 = new Date(year, 0, 4);
  const monday = startOfIsoWeek(jan4);
  monday.setDate(monday.getDate() + (week - 1) * 7);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return {
    start: formatLocalDate(monday),
    end: formatLocalDate(sunday),
  };
}

export function useWeeklyReview() {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const currentWeekId = useMemo(() => getWeekId(), []);
  const [currentWeek, setCurrentWeek] = useState<WeeklyReview | null>(null);
  const [allReviews, setAllReviews] = useState<WeeklyReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAllReviews = useCallback(async () => {
    if (!uid) {
      setAllReviews([]);
      setCurrentWeek(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const reviewsRef = collection(db, 'users', uid, 'weeklyReviews');
      const reviewsQuery = query(reviewsRef, orderBy('weekId', 'desc'));
      const snapshot = await getDocs(reviewsQuery);
      const reviews = snapshot.docs.map((reviewDoc) => reviewDoc.data() as WeeklyReview);
      setAllReviews(reviews);
      setCurrentWeek(reviews.find((review) => review.weekId === currentWeekId) ?? null);
      setError(null);
    } catch (err) {
      console.error('[useWeeklyReview] Failed to fetch reviews:', err);
      setError('Failed to load weekly reviews.');
    } finally {
      setLoading(false);
    }
  }, [uid, currentWeekId]);

  useEffect(() => {
    fetchAllReviews();
  }, [fetchAllReviews]);

  const createOrUpdateReview = useCallback(
    async (weekId: string, responses: WeeklyReviewResponses) => {
      if (!uid) throw new Error('User not authenticated');

      const weekDates = getWeekDates(weekId);
      const existing = allReviews.find((review) => review.weekId === weekId);
      const reviewRef = doc(db, 'users', uid, 'weeklyReviews', weekId);
      const payload = {
        weekId,
        weekStartDate: weekDates.start,
        weekEndDate: weekDates.end,
        responses,
        createdAt: existing?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
        draftSavedAt: serverTimestamp(),
      };

      await setDoc(reviewRef, payload, { merge: true });
      await fetchAllReviews();
    },
    [uid, allReviews, fetchAllReviews]
  );

  const deleteReview = useCallback(
    async (weekId: string) => {
      if (!uid) throw new Error('User not authenticated');
      await deleteDoc(doc(db, 'users', uid, 'weeklyReviews', weekId));
      await fetchAllReviews();
    },
    [uid, fetchAllReviews]
  );

  return {
    currentWeek,
    allReviews,
    loading,
    error,
    streakCount: allReviews.length,
    currentWeekId,
    createOrUpdateReview,
    fetchAllReviews,
    deleteReview,
  };
}

