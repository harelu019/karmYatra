import type { FocusSession } from '@/types/focus';

/** Calendar placement uses actual wall-clock intervals, clipped to the visible
 * day; analytics' focus-day attribution must not hide a midnight-crossing block. */
export function calendarFocusBlocks(sessions: FocusSession[], dateId: string) {
  const startOfDay = new Date(`${dateId}T00:00:00`);
  const endOfDay = new Date(startOfDay); endOfDay.setDate(endOfDay.getDate() + 1);
  const start = startOfDay.getTime(), end = endOfDay.getTime();
  const blocks: { id: string; title: string; start: number; duration: number; kind: 'focus' | 'break'; session?: FocusSession }[] = [];
  const add = (id: string, title: string, from: number, to: number, kind: 'focus' | 'break', session?: FocusSession) => {
    const a = Math.max(start, from), b = Math.min(end, to);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return;
    blocks.push({ id, title, start: (a - start) / 60000, duration: (b - a) / 60000, kind, session });
  };
  const runs = new Map<string, FocusSession[]>();
  sessions.filter(session => session.phase === 'focus').forEach(session => {
    const key = session.focusRunId || `legacy:${session.id}`;
    runs.set(key, [...(runs.get(key) ?? []), session]);
  });
  for (const run of runs.values()) {
    const ordered = [...run].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
    ordered.forEach((session, index) => {
      add(`focus:${session.id}`, session.taskTitle || 'Focus session', Date.parse(session.startedAt), Date.parse(session.endedAt), 'focus', session);
      if (index > 0) add(`break:${session.id}`, 'Break', Date.parse(ordered[index - 1].endedAt), Date.parse(session.startedAt), 'break');
    });
  }
  return blocks;
}
