import { useWallClock } from "./useWallClock";
import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useFocusSessions } from './useFocusSessions';
import { useTasks } from './useTasks';
import { toast } from '@/lib/toast';
import { reportNonFatal } from '@/lib/diagnostics';
import { readStorageText, writeStorageText } from '@/lib/safeJson';

const UNTRACKED_STORAGE_KEY = 'lumina:untracked_start';
// Minimum threshold in seconds to trigger the untracked banner (default 120 seconds / 2 minutes)
const MIN_ALERT_SECONDS = 120;

export function formatUntrackedTime(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function useUntrackedTime(isFocusRunning: boolean = false) {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const { addSession } = useFocusSessions();
  const { allTasks, editTask } = useTasks();

  const [untrackedSeconds, setUntrackedSeconds] = useState<number>(() => {
    if (typeof window === 'undefined' || !uid) return 0;
    const stored = readStorageText(`${UNTRACKED_STORAGE_KEY}_${uid}`, '', 'useUntrackedTime.read');
    if (stored) {
      const start = parseInt(stored, 10);
      if (Number.isFinite(start) && start > 0) {
        return Math.max(0, Math.floor((Date.now() - start) / 1000));
      }
    }
    return 0;
  });

  const [isDismissed, setIsDismissed] = useState<boolean>(false);

  const wasRunningRef = useRef(isFocusRunning);
  useEffect(() => {
    if (!uid) return;
    try {
      const key = `${UNTRACKED_STORAGE_KEY}_${uid}`;
      // Restart at the END of a focus block, so its tracked duration is never
      // offered a second time as untracked work.
      if (isFocusRunning || wasRunningRef.current || !localStorage.getItem(key)) {
        localStorage.setItem(key, String(Date.now()));
        setUntrackedSeconds(0);
        setIsDismissed(false);
      }
    } catch { /* Nonessential banner remains usable when storage is restricted. */ }
    wasRunningRef.current = isFocusRunning;
  }, [uid, isFocusRunning]);

  const now = useWallClock(1000, Boolean(uid) && !isFocusRunning, 0, true);
  useEffect(() => {
    if (!uid || isFocusRunning) return;
    try {
      const start = Number(localStorage.getItem(`${UNTRACKED_STORAGE_KEY}_${uid}`));
      setUntrackedSeconds(Number.isFinite(start) && start > 0 ? Math.max(0, Math.floor((now - start) / 1000)) : 0);
    } catch { /* Optional elapsed display. */ }
  }, [now, uid, isFocusRunning]);

  const dismiss = useCallback(() => {
    setIsDismissed(true);
    if (!uid) return;
    if (writeStorageText(`${UNTRACKED_STORAGE_KEY}_${uid}`, String(Date.now()), 'useUntrackedTime.dismiss')) {
      setUntrackedSeconds(0);
    }
  }, [uid]);

  const resetTimer = useCallback(() => {
    setIsDismissed(false);
    if (!uid) return;
    if (writeStorageText(`${UNTRACKED_STORAGE_KEY}_${uid}`, String(Date.now()), 'useUntrackedTime.reset')) {
      setUntrackedSeconds(0);
    }
  }, [uid]);

  const assignToTask = useCallback(
    async (
      taskId: string,
      customSeconds?: number,
      taskTitle?: string,
      categoryId?: string | null
    ) => {
      if (!uid) return;
      const secondsToLog = customSeconds ?? untrackedSeconds;
      if (secondsToLog <= 0) return;

      const durationMinutes = Math.max(1, Math.round(secondsToLog / 60));
      const startedAt = new Date(Date.now() - secondsToLog * 1000).toISOString();
      const endedAt = new Date().toISOString();

      try {
        // Log session in focusSessions
        await addSession({
          mode: 'pomodoro',
          phase: 'focus',
          completed: true,
          isManual: true,
          durationSeconds: secondsToLog,
          targetDurationSeconds: secondsToLog,
          startedAt,
          endedAt,
          taskId: taskId || null,
          taskTitle: taskTitle || null,
          categoryId: categoryId || null,
          notes: 'Assigned from untracked active time',
        });

        // Update task actual minutes if taskId provided
        if (taskId) {
          const targetTask = allTasks.find((t) => t.id === taskId);
          const currentActual = targetTask?.actualMinutes || 0;
          await editTask(taskId, {
            actualMinutes: currentActual + durationMinutes,
          });
        }

        toast.success(`Logged ${durationMinutes}m focus to "${taskTitle || 'Task'}"`);
        resetTimer();
      } catch (err) {
        reportNonFatal('useUntrackedTime.assignToTask', err);
        toast.error('Could not save untracked session');
      }
    },
    [uid, untrackedSeconds, addSession, allTasks, editTask, resetTimer]
  );

  const shouldShowAlert = !isFocusRunning && !isDismissed && untrackedSeconds >= MIN_ALERT_SECONDS;

  return {
    untrackedSeconds,
    formattedTime: formatUntrackedTime(untrackedSeconds),
    shouldShowAlert,
    dismiss,
    resetTimer,
    assignToTask,
  };
}
