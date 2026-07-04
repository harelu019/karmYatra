import { useState } from 'react';
import {
  arrayUnion,
  collection,
  addDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import type { CheckInEntry, CheckInSummary } from '../types/goals';

export function useCheckIns() {
  const { user } = useAuth();
  const [saving, setSaving] = useState(false);
  const [lastSummary, setLastSummary] = useState<CheckInSummary | null>(null);

  function formatLocalDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function getTodayDate(): string {
    return formatLocalDate(new Date());
  }

  function getTomorrowDate(): string {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return formatLocalDate(tomorrow);
  }

  function createNoteId(goalId: string): string {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return `note_${crypto.randomUUID()}`;
    }
    return `note_${goalId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  async function appendNotesToTomorrowIntentions(checkIns: CheckInEntry[]) {
    if (!user) return;

    const notes = checkIns
      .map((entry) => ({
        title: entry.goalTitle?.trim() || 'Goal',
        note: entry.notes?.trim() || '',
      }))
      .filter((entry) => entry.note.length > 0);

    if (notes.length === 0) return;

    const tomorrowDate = getTomorrowDate();
    const reflectionRef = doc(db, 'users', user.uid, 'reflections', tomorrowDate);
    const snapshot = await getDoc(reflectionRef);
    const existing = snapshot.exists()
      ? (snapshot.data() as { wrong?: string; good?: string; improve?: string; createdAt?: string })
      : null;

    const noteBlock = notes
      .map((entry) => `- ${entry.title}: ${entry.note}`)
      .join('\n');
    const prefix = 'Daily checkup notes:';
    const nextImprove = [existing?.improve?.trim(), `${prefix}\n${noteBlock}`]
      .filter(Boolean)
      .join('\n\n');

    await setDoc(
      reflectionRef,
      {
        date: tomorrowDate,
        wrong: existing?.wrong ?? '',
        good: existing?.good ?? '',
        improve: nextImprove,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
      },
      { merge: true }
    );
  }

  async function saveGoalNoteHistory(checkIns: CheckInEntry[]) {
    if (!user) return;

    const todayDate = getTodayDate();
    await Promise.all(
      checkIns
        .filter((entry) => entry.notes?.trim())
        .map((entry) => {
          const goalRef = doc(db, 'users', user.uid, 'goals', entry.goalId);
          return updateDoc(goalRef, {
            checkInNotes: arrayUnion({
              id: createNoteId(entry.goalId),
              date: todayDate,
              note: entry.notes!.trim(),
              health: entry.health,
              createdAt: new Date().toISOString(),
            }),
            updatedAt: new Date().toISOString(),
          });
        })
    );
  }

  function computeSummary(checkIns: CheckInEntry[]): CheckInSummary {
    const total = checkIns.length;
    const onTrack = checkIns.filter((c) => c.health === 'on-track').length;
    const medium = checkIns.filter((c) => c.health === 'medium').length;
    const atRisk = checkIns.filter((c) => c.health === 'at-risk').length;
    const offTrack = checkIns.filter((c) => c.health === 'off-track').length;
    const winRate = total > 0 ? (onTrack / total) * 100 : 0;

    return { onTrack, medium, atRisk, offTrack, total, winRate };
  }

  async function saveCheckIn(
    checkIns: CheckInEntry[],
    updateGoalHealth: (
      goalId: string,
      health: CheckInEntry['health']
    ) => Promise<void>
  ): Promise<CheckInSummary> {
    if (!user) throw new Error('Not authenticated');
    setSaving(true);
    try {
      const summary = computeSummary(checkIns);
      const dailyDate = getTodayDate();

      // Update each goal's health in Firestore
      await Promise.all(
        checkIns.map((entry) => updateGoalHealth(entry.goalId, entry.health))
      );
      await saveGoalNoteHistory(checkIns);
      await appendNotesToTomorrowIntentions(checkIns);

      // Save check-in record
      const checkInsRef = collection(db, 'users', user.uid, 'checkIns');
      await addDoc(checkInsRef, {
        userId: user.uid,
        dailyDate,
        checkIns,
        winRate: summary.winRate,
        completedAt: serverTimestamp(),
      });

      setLastSummary(summary);
      return summary;
    } finally {
      setSaving(false);
    }
  }

  function clearSummary() {
    setLastSummary(null);
  }

  return { saving, lastSummary, saveCheckIn, clearSummary };
}
