import { journalFields, journalRatingOutOfFive } from '@/utils/journalMethods';
import { acquireHistoryLease, createHistoryLeaseScope, type HistoryLease, type HistoryLeaseScope } from '@/utils/historyLease';
import { useCallback, useEffect, useRef, useState } from 'react';
import { differenceInCalendarDays } from 'date-fns';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
} from '@/lib/dataStore';
import { useAuth } from '../context/AuthContext';
import { db } from '../lib/firebase';
import { localCache } from '../lib/localCache';
import { reportNonFatal } from '@/lib/diagnostics';
import type { SavedAiCoachingResponse, SavedAnalysisReport } from '../types/reports';
import type { AnalysisTelemetrySnapshot } from '../utils/analysisTelemetry';
import { compileFivePillarDigest } from '../utils/generateAnalysisPrompt';
import { getLocalTodayId, parseLocalDateId } from '../utils/localDate';

interface ReflectionEntry {
  date: string;
  wrong: string;
  good: string;
  improve: string;
  createdAt: string;
  rating?: number;
}

export type CoachingPlanUpdate = Pick<SavedAiCoachingResponse, 'plan' | 'planStatus' | 'planReview' | 'planReviews'>;

export async function updateCoachingReviewPlan(uid: string, entryId: string, update: CoachingPlanUpdate): Promise<void> {
  if (!uid || !entryId) throw new Error('Open a workspace before updating a coaching plan.');
  const entryRef = doc(db, 'users', uid, 'analysisHistory', entryId);
  await updateDoc(entryRef, update);
}

export interface GenerateDigestOptions {
  type: SavedAnalysisReport['type'];
  periodLabel: string;
  telemetry?: AnalysisTelemetrySnapshot;
  sourceReflections?: ReflectionEntry[];
}

export const HOT_REPORTS_LIMIT = 20;
export const HOT_AI_HISTORY_LIMIT = 25;

export function useAnalysisReports() {
  const { user } = useAuth();
  const uid = user?.uid ?? '';

  const cachedReports = uid ? localCache.get<SavedAnalysisReport[]>(uid, 'analysisReports') : null;
  const cachedAi = uid ? localCache.get<SavedAiCoachingResponse[]>(uid, 'analysisHistory') : null;

  const [reports, setReports] = useState<SavedAnalysisReport[]>(cachedReports ?? []);
  const [aiResponses, setAiResponses] = useState<SavedAiCoachingResponse[]>(cachedAi ?? []);
  const [loading, setLoading] = useState(cachedReports === null);
  const [aiLoading, setAiLoading] = useState(cachedAi === null);
  const [hasFullHistory, setHasFullHistory] = useState(false);
  const hasFullHistoryRef = useRef(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyLeaseActive, setHistoryLeaseActive] = useState(false);
  const historyLeaseScopeRef = useRef<HistoryLeaseScope | null>(null);
  const historyWaitersRef = useRef<Array<() => void>>([]);
  const [error, setError] = useState<string | null>(null);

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
      setReports([]);
      setAiResponses([]);
      setLoading(false);
      setAiLoading(false);
      setHasFullHistory(false);
      setLoadingHistory(false);
      return;
    }

    const freshCached = localCache.get<SavedAnalysisReport[]>(uid, 'analysisReports');
    if (freshCached !== null && !historyLeaseActive) {
      setReports(freshCached);
      setLoading(false);
    } else if (!historyLeaseActive) {
      setReports([]);
      setLoading(true);
    }

    const freshAiCached = localCache.get<SavedAiCoachingResponse[]>(uid, 'analysisHistory');
    if (freshAiCached !== null && !historyLeaseActive) {
      setAiResponses(freshAiCached);
      setAiLoading(false);
    } else if (!historyLeaseActive) {
      setAiResponses([]);
      setAiLoading(true);
    }

    if (historyLeaseActive) setLoadingHistory(true);
    let reportsSettled = false;
    let aiSettled = false;
    const maybeDoneHistory = () => {
      if (historyLeaseActive && reportsSettled && aiSettled) {
        hasFullHistoryRef.current = true;
        setHasFullHistory(true);
        setLoadingHistory(false);
        historyWaitersRef.current.splice(0).forEach((resolve) => resolve());
      }
    };

    const reportsRef = collection(db, 'users', uid, 'analysisReports');
    const reportsQuery = historyLeaseActive
      ? query(reportsRef, orderBy('timestamp', 'desc'))
      : query(reportsRef, orderBy('timestamp', 'desc'), limit(HOT_REPORTS_LIMIT));

    const unsubReports = onSnapshot(
      reportsQuery,
      (snapshot) => {
        const fetched: SavedAnalysisReport[] = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<SavedAnalysisReport, 'id'>),
        }));
        setReports(fetched);
        localCache.set(uid, 'analysisReports', fetched.slice(0, HOT_REPORTS_LIMIT));
        setLoading(false);
        setError(null);
        reportsSettled = true;
        maybeDoneHistory();
      },
      (err) => {
        reportNonFatal('useAnalysisReports.listener', err);
        setError('Failed to load analysis reports.');
        setLoading(false);
        reportsSettled = true;
        maybeDoneHistory();
      },
    );

    const historyRef = collection(db, 'users', uid, 'analysisHistory');
    const historyQuery = historyLeaseActive
      ? query(historyRef, orderBy('createdAt', 'desc'))
      : query(historyRef, orderBy('createdAt', 'desc'), limit(HOT_AI_HISTORY_LIMIT));

    const unsubAi = onSnapshot(
      historyQuery,
      (snapshot) => {
        const fetched: SavedAiCoachingResponse[] = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<SavedAiCoachingResponse, 'id'>),
        }));
        setAiResponses(fetched);
        localCache.set(uid, 'analysisHistory', fetched.slice(0, HOT_AI_HISTORY_LIMIT));
        setAiLoading(false);
        aiSettled = true;
        maybeDoneHistory();
      },
      (err) => {
        console.warn('[useAnalysisReports] AI coaching history listener error:', err);
        setAiLoading(false);
        aiSettled = true;
        maybeDoneHistory();
      },
    );

    return () => {
      unsubReports();
      unsubAi();
    };
  }, [uid, historyLeaseActive]);

  const deleteReport = async (reportId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const reportRef = doc(db, 'users', uid, 'analysisReports', reportId);
    await deleteDoc(reportRef);
  };

  const deleteAiResponse = async (entryId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const entryRef = doc(db, 'users', uid, 'analysisHistory', entryId);
    await deleteDoc(entryRef);
  };

  const saveReport = async (reportData: Omit<SavedAnalysisReport, 'id' | 'userId'>): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const reportsRef = collection(db, 'users', uid, 'analysisReports');
    await addDoc(reportsRef, {
      ...reportData,
      userId: uid,
    });
  };

  const saveAiResponse = async (
    entry: Omit<SavedAiCoachingResponse, 'id' | 'userId' | 'createdAt'>,
  ): Promise<SavedAiCoachingResponse> => {
    if (!uid) throw new Error('User not authenticated');
    const createdAt = new Date().toISOString();
    const payload = {
      ...entry,
      userId: uid,
      createdAt,
    };
    const historyRef = collection(db, 'users', uid, 'analysisHistory');
    const docRef = await addDoc(historyRef, payload);
    return {
      id: docRef.id,
      ...payload,
    };
  };

  const updateAiCoachingPlan = async (
    entryId: string,
    update: CoachingPlanUpdate,
  ): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    await updateCoachingReviewPlan(uid, entryId, update);
  };

  const generateAndSave = async (
    input: 'weekly' | 'monthly' | GenerateDigestOptions,
    legacyReflections?: ReflectionEntry[],
  ): Promise<SavedAnalysisReport> => {
    if (!uid) throw new Error('User not authenticated');

    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const timestamp = new Date().toISOString();

    if (typeof input === 'object' && input.telemetry) {
      const compiled = compileFivePillarDigest({
        telemetry: input.telemetry,
        periodLabel: input.periodLabel,
      });

      const newReport: Omit<SavedAnalysisReport, 'id' | 'userId'> = {
        title: compiled.title,
        content: compiled.content,
        type: input.type,
        rangeStart: input.telemetry.window.startDateId,
        rangeEnd: input.telemetry.window.endDateId,
        rangeLabel: input.telemetry.window.label,
        timestamp,
        generatedOffline: isOffline,
      };

      const docRef = await addDoc(collection(db, 'users', uid, 'analysisReports'), {
        ...newReport,
        userId: uid,
      });

      return {
        id: docRef.id,
        userId: uid,
        ...newReport,
      };
    }

    // Legacy simple reflection digest path
    const type = typeof input === 'string' ? input : input.type;
    const reflections =
      (typeof input === 'object' ? input.sourceReflections : legacyReflections) ??
      localCache.get<ReflectionEntry[]>(uid, 'reflections') ??
      [];

    const today = parseLocalDateId(getLocalTodayId()) ?? new Date();
    const daysLimit = type === 'monthly' ? 30 : type === '7weeks' ? 49 : 7;

    const filtered = reflections.filter((entry) => {
      const entryDate = parseLocalDateId(entry.date);
      if (!entryDate) return false;
      const age = differenceInCalendarDays(today, entryDate);
      return age >= 0 && age < daysLimit;
    });

    const responses = filtered.flatMap(entry => journalFields(entry)
      .filter(field => field.text.trim()).map(field => `- (${entry.date}) **${field.heading}** ${field.text}`));

    const loggedDays = new Set(filtered.map((entry) => entry.date)).size;
    const ratings = filtered
      .map(journalRatingOutOfFive)
      .filter((rating): rating is number => typeof rating === 'number' && rating > 0);
    const averageRating = ratings.length
      ? (ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length).toFixed(1)
      : null;

    const content = `## Reflection Summary
Compiled locally from ${filtered.length} journal ${filtered.length === 1 ? 'entry' : 'entries'} across ${loggedDays} ${loggedDays === 1 ? 'day' : 'days'} in the past ${daysLimit} days. This is a factual digest of your notes, not an AI-generated interpretation.

### Journal responses
${responses.length ? responses.join('\n') : '- No responses recorded.'}

### Check-in
- Days with an entry: ${loggedDays} of ${daysLimit}
- Average day rating: ${averageRating ? `${averageRating} / 5 across ${ratings.length} rated days` : 'No ratings recorded'}

### Questions to review
- Which actions contributed to the wins you recorded?
- Is there one intention you want to carry into the next period?
`;

    const label = type === 'monthly' ? 'Monthly' : type === '7weeks' ? '7-Week' : 'Weekly';
    const title = `${label} Reflection Summary — ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;

    const newReport: Omit<SavedAnalysisReport, 'id' | 'userId'> = {
      title,
      content,
      type,
      timestamp,
      generatedOffline: isOffline,
    };

    const docRef = await addDoc(collection(db, 'users', uid, 'analysisReports'), {
      ...newReport,
      userId: uid,
    });

    return {
      id: docRef.id,
      userId: uid,
      ...newReport,
    };
  };

  return {
    reports,
    aiResponses,
    loading,
    aiLoading,
    hasFullHistory,
    loadingHistory,
    acquireFullHistory,
    error,
    saveReport,
    deleteReport,
    saveAiResponse,
    updateAiCoachingPlan,
    deleteAiResponse,
    generateAndSave,
  };
}
