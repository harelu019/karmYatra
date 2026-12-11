import { useMemo } from 'react';
import { useFocusTimer } from './useFocusTimer';
import { useFocusSessions } from './useFocusSessions';
import { taskRunSeconds } from '@/utils/taskFocusProgress';

export function useTaskFocusProgress() {
  const timer = useFocusTimer();
  const { sessions } = useFocusSessions();
  const { savedTotals, savedRunTotals } = useMemo(() => {
    const runTotals = new Map<string, number>();
    const totals = new Map<string, number>();
    const savedIds = new Set(sessions.map(session => session.id));
    const records = [...sessions, ...timer.pendingFocusRecords.filter(record => !record.recordId || !savedIds.has(record.recordId))];
    for (const record of records) {
      if (record.phase !== 'focus') continue;
      const parts = record.taskAttributions?.length ? record.taskAttributions : [{ taskId: record.taskId, durationSeconds: record.durationSeconds }];
      for (const part of parts) if (part.taskId) {
        totals.set(part.taskId, (totals.get(part.taskId) ?? 0) + part.durationSeconds);
        if (record.focusRunId === timer.activeSession?.sessionId) runTotals.set(part.taskId, (runTotals.get(part.taskId) ?? 0) + part.durationSeconds);
      }
    }
    return { savedTotals: totals, savedRunTotals: runTotals };
  }, [sessions, timer.pendingFocusRecords, timer.activeSession?.sessionId]);
  return (taskId: string, clock = Date.now()) => {
    const runSeconds = taskRunSeconds(timer.activeSession, taskId, clock);
    return { runSeconds, totalSeconds: (savedTotals.get(taskId) ?? 0) + Math.max(0, runSeconds - (savedRunTotals.get(taskId) ?? 0)) };
  };
}

/** Returns a stable map of task ID -> logged focus minutes across completed and pending records. */
export function useRecordedMinutesByTaskId(): ReadonlyMap<string, number> {
  const { sessions } = useFocusSessions();
  const { pendingFocusRecords } = useFocusTimer();
  return useMemo(() => {
    const map = new Map<string, number>();
    const savedIds = new Set(sessions.map((session) => session.id));
    const records = [
      ...sessions,
      ...pendingFocusRecords.filter((record) => !record.recordId || !savedIds.has(record.recordId)),
    ];
    for (const record of records) {
      if (record.phase !== 'focus') continue;
      const parts = record.taskAttributions?.length
        ? record.taskAttributions
        : [{ taskId: record.taskId, durationSeconds: record.durationSeconds }];
      for (const part of parts) {
        if (!part.taskId) continue;
        map.set(part.taskId, (map.get(part.taskId) ?? 0) + part.durationSeconds / 60);
      }
    }
    return map;
  }, [sessions, pendingFocusRecords]);
}

