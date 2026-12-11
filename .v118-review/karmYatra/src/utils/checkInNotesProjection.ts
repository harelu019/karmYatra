import type { OfflineIntentRecord } from '@/lib/offlineIntentQueue';

type Reflection = { date: string; wrong: string; good: string; improve: string; createdAt: string };

/** Append-only drafts remain visible until confirmed, including reviewable failures. */
export function projectCheckInNotes<T extends Reflection>(base: T[], intents: OfflineIntentRecord[]): T[] {
  const entries = new Map(base.map(entry => [entry.date, entry]));
  for (const intent of intents) {
    if (intent.kind !== 'checkInNotes') continue;
    const date = typeof intent.payload.tomorrowDate === 'string' ? intent.payload.tomorrowDate : '';
    const note = typeof intent.payload.noteBlock === 'string' ? intent.payload.noteBlock.trim() : '';
    if (!date || !note) continue;
    const entry = entries.get(date) ?? { date, wrong: '', good: '', improve: '', createdAt: intent.createdAt } as T;
    if (entry.improve.includes(note)) continue;
    entries.set(date, { ...entry, improve: [entry.improve.trim(), note].filter(Boolean).join('\n\n') });
  }
  return [...entries.values()].sort((a, b) => b.date.localeCompare(a.date));
}
