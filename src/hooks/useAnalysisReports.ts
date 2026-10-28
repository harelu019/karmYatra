import { useState, useEffect } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  doc,
  query,
  orderBy,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { localCache } from '../lib/localCache';
import type { SavedAnalysisReport } from '../types/reports';
import { differenceInCalendarDays } from 'date-fns';
import { getLocalTodayId, parseLocalDateId } from '../utils/localDate';

interface ReflectionEntry {
  date: string;
  wrong: string;
  good: string;
  improve: string;
  createdAt: string;
  rating?: number;
}

export function useAnalysisReports() {
  const { user } = useAuth();
  const uid = user?.uid ?? '';

  const cached = uid ? localCache.get<SavedAnalysisReport[]>(uid, 'analysisReports') : null;

  const [reports, setReports] = useState<SavedAnalysisReport[]>(cached ?? []);
  const [loading, setLoading] = useState(cached === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) {
      setReports([]);
      setLoading(false);
      return;
    }

    const freshCached = localCache.get<SavedAnalysisReport[]>(uid, 'analysisReports');
    if (freshCached !== null) {
      setReports(freshCached);
      setLoading(false);
    } else {
      setReports([]);
      setLoading(true);
    }

    const reportsRef = collection(db, 'users', uid, 'analysisReports');
    const q = query(reportsRef, orderBy('timestamp', 'desc'));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetched: SavedAnalysisReport[] = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...(docSnap.data() as Omit<SavedAnalysisReport, 'id'>),
        }));
        
        // Cache only the 10 most recent reports
        const recent = fetched.slice(0, 10);
        setReports(fetched);
        localCache.set(uid, 'analysisReports', recent);
        setLoading(false);
        setError(null);
      },
      (err) => {
        console.error('[useAnalysisReports] Firestore listener error:', err);
        setError('Failed to load analysis reports.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [uid]);

  const deleteReport = async (reportId: string): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const reportRef = doc(db, 'users', uid, 'analysisReports', reportId);
    const { deleteDoc } = await import('firebase/firestore');
    await deleteDoc(reportRef);
  };

  const saveReport = async (reportData: Omit<SavedAnalysisReport, 'id' | 'userId'>): Promise<void> => {
    if (!uid) throw new Error('User not authenticated');
    const reportsRef = collection(db, 'users', uid, 'analysisReports');
    await addDoc(reportsRef, {
      ...reportData,
      userId: uid,
    });
  };

  const generateAndSave = async (type: 'weekly' | 'monthly', sourceReflections?: ReflectionEntry[]): Promise<SavedAnalysisReport> => {
    if (!uid) throw new Error('User not authenticated');

    // Fetch reflections from cache to generate content offline-friendly
    const reflections = sourceReflections ?? localCache.get<ReflectionEntry[]>(uid, 'reflections') ?? [];
    
    // Filter reflections based on timeframe
    const today = parseLocalDateId(getLocalTodayId()) ?? new Date();
    const daysLimit = type === 'weekly' ? 7 : 30;
    
    const filtered = reflections.filter((entry) => {
      const entryDate = parseLocalDateId(entry.date);
      if (!entryDate) return false;
      const age = differenceInCalendarDays(today, entryDate);
      return age >= 0 && age < daysLimit;
    });

    // Compile content
    let wrongPoints: string[] = [];
    let goodPoints: string[] = [];
    let improvePoints: string[] = [];

    filtered.forEach((r) => {
      if (r.wrong?.trim()) wrongPoints.push(r.wrong.trim());
      if (r.good?.trim()) goodPoints.push(r.good.trim());
      if (r.improve?.trim()) improvePoints.push(r.improve.trim());
    });

    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const loggedDays = new Set(filtered.map((entry) => entry.date)).size;
    const ratings = filtered.map((entry) => entry.rating).filter((rating): rating is number => typeof rating === 'number' && rating > 0);
    const averageRating = ratings.length ? (ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length).toFixed(1) : null;

    // Build markdown content for the report
    const content = `## Reflection Summary
Compiled locally from ${filtered.length} journal ${filtered.length === 1 ? 'entry' : 'entries'} across ${loggedDays} ${loggedDays === 1 ? 'day' : 'days'} in the past ${type === 'weekly' ? 'week' : 'month'}. This is a factual digest of your notes, not an AI-generated interpretation.

### 💭 What felt difficult
${wrongPoints.length > 0 ? wrongPoints.map(p => `- ${p}`).join('\n') : '- No notes in this section.'}

### ⭐ What went well
${goodPoints.length > 0 ? goodPoints.map(p => `- ${p}`).join('\n') : '- No notes in this section.'}

### 🌱 Intentions for next time
${improvePoints.length > 0 ? improvePoints.map(p => `- ${p}`).join('\n') : '- No notes in this section.'}

### 📈 Check-in
- Days with an entry: ${loggedDays} of ${daysLimit}
- Average day rating: ${averageRating ? `${averageRating} / 5 across ${ratings.length} rated days` : 'No ratings recorded'}

### Questions to review
- Which actions contributed to the wins you recorded?
- Is there one intention you want to carry into the next period?
`;

    const title = `${type === 'weekly' ? 'Weekly' : 'Monthly'} Reflection Summary — ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;

    const newReport: Omit<SavedAnalysisReport, 'id' | 'userId'> = {
      title,
      content,
      type,
      timestamp: new Date().toISOString(),
      generatedOffline: isOffline,
    };

    // Save to Firestore
    const docRef = await addDoc(collection(db, 'users', uid, 'analysisReports'), {
      ...newReport,
      userId: uid,
    });

    const report: SavedAnalysisReport = {
      id: docRef.id,
      userId: uid,
      ...newReport,
    };

    return report;
  };

  return {
    reports,
    loading,
    error,
    saveReport,
    deleteReport,
    generateAndSave,
  };
}
