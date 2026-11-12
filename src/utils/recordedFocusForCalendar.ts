import type { FocusSession, ActiveFocusSession } from '@/types/focus';
import type { NewFocusSessionInput } from '@/hooks/useFocusSessions';
import { getElapsedSeconds } from './activeFocusSession';
import { activeFocusIntervals } from './focusIntervals';

export function recordedFocusForCalendar(
  saved: FocusSession[], pending: NewFocusSessionInput[], active: ActiveFocusSession | null, now: number,
): FocusSession[] {
  const records = new Map(saved.map(session => [session.id, session]));
  for (const record of pending) {
    const id = record.recordId;
    if (id && !records.has(id)) records.set(id, { ...record, id, uid: '', schemaVersion: 1, createdAt: record.endedAt, updatedAt: record.endedAt });
  }
  if (active?.phase === 'focus' && active.status !== 'idle') {
    const end = active.status === 'running' ? now : active.lastTickAt;
    const elapsed = getElapsedSeconds(active, now);
    const id = `focus_${active.sessionId}_${active.startedAt}`;
    if (elapsed > 0 && !records.has(id)) records.set(id, {
      id, uid: '', schemaVersion: 1, mode: active.mode, phase: 'focus', focusRunId: active.sessionId, taskTitle: active.taskTitle,
      startedAt: new Date(active.startedAt).toISOString(), endedAt: new Date(end).toISOString(), durationSeconds: elapsed,
      targetDurationSeconds: active.targetDurationSeconds, completed: false, activeIntervals: activeFocusIntervals(active, end),
      createdAt: '', updatedAt: '',
    });
  }
  return [...records.values()];
}
