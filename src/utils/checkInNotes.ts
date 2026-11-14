import { doc, runTransaction } from '@/lib/dataStore';
import type { Firestore } from 'firebase/firestore';
import type { CheckInEntry } from '@/types/goals';

export async function appendCheckInNotes(
  db: Firestore, uid: string, tomorrowDate: string, checkIns: CheckInEntry[],
): Promise<void> {
  const notes = checkIns
    .map(entry => ({ title: entry.goalTitle?.trim() || 'Goal', note: entry.notes?.trim() || '' }))
    .filter(entry => entry.note.length > 0);
  if (!notes.length) return;
  const noteBlock = `Daily checkup notes:\n${notes.map(entry => `- ${entry.title}: ${entry.note}`).join('\n')}`;
  const reference = doc(db, 'users', uid, 'reflections', tomorrowDate);
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(reference);
    if (snapshot.exists()) {
      const existing = snapshot.data().improve;
      const improve = [typeof existing === 'string' ? existing.trim() : '', noteBlock].filter(Boolean).join('\n\n');
      // Only change intentions; journal edits trigger a retry of this append.
      transaction.update(reference, { improve });
    } else {
      transaction.set(reference, {
        date: tomorrowDate, wrong: '', good: '', improve: noteBlock, createdAt: new Date().toISOString(),
      });
    }
  }, { workspaceUid: uid });
}
