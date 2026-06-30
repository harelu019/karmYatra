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

interface ReflectionEntry {
  date: string;
  wrong: string;
  good: string;
  improve: string;
  createdAt: string;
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

  const generateAndSave = async (type: 'weekly' | 'monthly'): Promise<SavedAnalysisReport> => {
    if (!uid) throw new Error('User not authenticated');

    // Fetch reflections from cache to generate content offline-friendly
    const reflections = localCache.get<ReflectionEntry[]>(uid, 'reflections') ?? [];
    
    // Filter reflections based on timeframe
    const now = new Date();
    const daysLimit = type === 'weekly' ? 7 : 30;
    const cutoffDate = new Date(now.getTime() - daysLimit * 24 * 60 * 60 * 1000);
    
    const filtered = reflections.filter((entry) => {
      try {
        const entryDate = new Date(entry.date);
        return entryDate >= cutoffDate;
      } catch {
        return false;
      }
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

    const isOffline = !navigator.onLine;

    // Build markdown content for the report
    let content = `## AI Executive Summary
Based on your ${filtered.length} reflection entries over the past ${type === 'weekly' ? 'week' : 'month'}, here is your performance analysis.

### 💭 Key Struggle Areas (Fell Short)
${wrongPoints.length > 0 ? wrongPoints.map(p => `- ${p}`).join('\n') : '- No significant blockers logged.'}

### ⭐ Core Wins (Proud Of)
${goodPoints.length > 0 ? goodPoints.map(p => `- ${p}`).join('\n') : '- No achievements logged yet.'}

### 🌱 Intentions & Focus (Improvement)
${improvePoints.length > 0 ? improvePoints.map(p => `- ${p}`).join('\n') : '- No specific intentions logged.'}

### 📊 AI Recommendations & Advice
1. **Focus on Consistency:** You logged ${filtered.length} reflections. Try to maintain a daily journaling habit to track patterns more accurately.
2. **Actionable Recovery:** For the blockers identified in "Fell Short", set one concrete rule next week to bypass them.
3. **Double down on Wins:** Your key achievements show that you excel when you prepare beforehand. Replicate that strategy.
`;

    const title = `${type === 'weekly' ? 'Weekly' : 'Monthly'} AI Analysis — ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;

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
