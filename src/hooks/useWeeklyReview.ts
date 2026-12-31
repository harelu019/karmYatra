import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { localCache } from '@/lib/localCache';
import { reportNonFatal } from '@/lib/diagnostics';
import { useAuth } from '@/context/AuthContext';
import { useLocalDateId } from './useWallClock';
import { getWeekId, getWeekDates } from '@/utils/weeklyReviewDates';
import { parseLocalDateId } from '@/utils/localDate';
import { createScopedRequestGate } from '@/utils/scopedRequest';
export { getWeekId, getWeekDates } from '@/utils/weeklyReviewDates';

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

export function useWeeklyReview() {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const todayId = useLocalDateId();
  const currentWeekId = useMemo(() => getWeekId(parseLocalDateId(todayId) ?? new Date()), [todayId]);
  const cachedInitial = uid ? localCache.get<WeeklyReview[]>(uid, 'weeklyReviews') : null;
  const [reviewState, setReviewState] = useState<{ uid: string; reviews: WeeklyReview[] }>(() => ({
    uid,
    reviews: cachedInitial ?? [],
  }));
  const allReviews = useMemo(
    () => (reviewState.uid === uid ? reviewState.reviews : []),
    [reviewState, uid],
  );
  const currentWeek = allReviews.find(review => review.weekId === currentWeekId) ?? null;
  const [loading, setLoading] = useState(() => cachedInitial === null);
  const [error, setError] = useState<string | null>(null);
  const requestGate = useRef(createScopedRequestGate()).current;
  const scope = `${uid}:${currentWeekId}`;
  requestGate.setScope(scope);

  const fetchAllReviews = useCallback(async () => {
    const isCurrent = requestGate.begin(scope);
    if (!isCurrent) return;
    if (!uid) {
      setReviewState({ uid, reviews: [] });
      setLoading(false);
      setError(null);
      return;
    }

    const cached = localCache.get<WeeklyReview[]>(uid, 'weeklyReviews');
    if (cached !== null) {
      setReviewState({ uid, reviews: cached });
      setLoading(false);
    } else {
      setLoading(true);
    }

    try {
      const reviewsRef = collection(db, 'users', uid, 'weeklyReviews');
      const reviewsQuery = query(reviewsRef, orderBy('weekId', 'desc'));
      const snapshot = await getDocs(reviewsQuery);
      if (!isCurrent()) return;
      const reviews = snapshot.docs.map((reviewDoc) => reviewDoc.data() as WeeklyReview);
      localCache.set(uid, 'weeklyReviews', reviews);
      setReviewState({ uid, reviews });
      setError(null);
    } catch (err) {
      if (!isCurrent()) return;
      if (cached !== null) {
        setReviewState({ uid, reviews: cached });
        setError(null);
      } else {
        reportNonFatal('useWeeklyReview.fetch', err);
        setError('Failed to load weekly reviews.');
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [uid, requestGate, scope]);

  useEffect(() => {
    requestGate.activate();
    setError(null);
    void fetchAllReviews();
    return () => requestGate.invalidate();
  }, [fetchAllReviews, requestGate]);

  const createOrUpdateReview = useCallback(
    async (weekId: string, responses: WeeklyReviewResponses) => {
      if (!uid) throw new Error('User not authenticated');
      const isCurrent = requestGate.begin(scope);
      if (!isCurrent) throw new Error('Your workspace changed. Reopen the review before saving.');

      const weekDates = getWeekDates(weekId);
      const existing = allReviews.find((review) => review.weekId === weekId);
      const reviewRef = doc(db, 'users', uid, 'weeklyReviews', weekId);
      const nowIso = new Date().toISOString();
      const optimisticEntry: WeeklyReview = {
        weekId,
        weekStartDate: weekDates.start,
        weekEndDate: weekDates.end,
        responses,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
        draftSavedAt: nowIso,
      };
      const nextReviews = [
        optimisticEntry,
        ...allReviews.filter((item) => item.weekId !== weekId),
      ].sort((a, b) => b.weekId.localeCompare(a.weekId));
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
      localCache.set(uid, 'weeklyReviews', nextReviews);
      if (isCurrent()) setReviewState({ uid, reviews: nextReviews });
    },
    [uid, allReviews, requestGate, scope]
  );

  const deleteReview = useCallback(
    async (weekId: string) => {
      if (!uid) throw new Error('User not authenticated');
      const isCurrent = requestGate.begin(scope);
      if (!isCurrent) throw new Error('Your workspace changed. Reopen the review before deleting.');
      const nextReviews = allReviews.filter((item) => item.weekId !== weekId);
      await deleteDoc(doc(db, 'users', uid, 'weeklyReviews', weekId));
      localCache.set(uid, 'weeklyReviews', nextReviews);
      if (isCurrent()) setReviewState({ uid, reviews: nextReviews });
    },
    [uid, allReviews, requestGate, scope]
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

