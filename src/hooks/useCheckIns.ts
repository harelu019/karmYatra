import { useState } from 'react';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import type { CheckInEntry, CheckInSummary } from '../types/goals';

export function useCheckIns() {
  const { user } = useAuth();
  const [saving, setSaving] = useState(false);
  const [lastSummary, setLastSummary] = useState<CheckInSummary | null>(null);

  function getWeekEndDate(): string {
    const today = new Date();
    const dayOfWeek = today.getDay(); // 0=Sun
    const sunday = new Date(today);
    sunday.setDate(today.getDate() + (7 - dayOfWeek) % 7);
    return sunday.toISOString().split('T')[0];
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
      const weekEndDate = getWeekEndDate();

      // Update each goal's health in Firestore
      await Promise.all(
        checkIns.map((entry) => updateGoalHealth(entry.goalId, entry.health))
      );

      // Save check-in record
      const checkInsRef = collection(db, 'users', user.uid, 'checkIns');
      await addDoc(checkInsRef, {
        userId: user.uid,
        weekEndDate,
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
