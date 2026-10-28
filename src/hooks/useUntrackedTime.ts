import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useFocusSessions } from './useFocusSessions';
import { useTasks } from './useTasks';
import { toast } from 'sonner';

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
    try {
      const stored = localStorage.getItem(`${UNTRACKED_STORAGE_KEY}_${uid}`);
      if (stored) {
        const start = parseInt(stored, 10);
        if (!isNaN(start) && start > 0) {
          return Math.max(0, Math.floor((Date.now() - start) / 1000));
        }
      }
    } catch {}
    return 0;
  });

  const [isDismissed, setIsDismissed] = useState<boolean>(false);

  // Initialize start time if missing
  useEffect(() => {
    if (!uid || isFocusRunning) return;
    try {
      const key = `${UNTRACKED_STORAGE_KEY}_${uid}`;
      const existing = localStorage.getItem(key);
      if (!existing) {
        localStorage.setItem(key, String(Date.now()));
      }
    } catch {}
  }, [uid, isFocusRunning]);

  // Tick interval using Date.now() delta so sleep/background tabs stay accurate
  useEffect(() => {
    if (!uid || isFocusRunning) {
      // If focus is running, clear untracked start
      if (isFocusRunning && uid) {
        try {
          localStorage.setItem(`${UNTRACKED_STORAGE_KEY}_${uid}`, String(Date.now()));
          setUntrackedSeconds(0);
          setIsDismissed(false);
        } catch {}
      }
      return;
    }

    const interval = setInterval(() => {
      try {
        const key = `${UNTRACKED_STORAGE_KEY}_${uid}`;
        const stored = localStorage.getItem(key);
        if (stored) {
          const start = parseInt(stored, 10);
          if (!isNaN(start) && start > 0) {
            const elapsed = Math.max(0, Math.floor((Date.now() - start) / 1000));
            setUntrackedSeconds(elapsed);
          }
        } else {
          localStorage.setItem(key, String(Date.now()));
          setUntrackedSeconds(0);
        }
      } catch {}
    }, 1000);

    return () => clearInterval(interval);
  }, [uid, isFocusRunning]);

  const dismiss = useCallback(() => {
    setIsDismissed(true);
    if (!uid) return;
    try {
      localStorage.setItem(`${UNTRACKED_STORAGE_KEY}_${uid}`, String(Date.now()));
      setUntrackedSeconds(0);
    } catch {}
  }, [uid]);

  const resetTimer = useCallback(() => {
    setIsDismissed(false);
    if (!uid) return;
    try {
      localStorage.setItem(`${UNTRACKED_STORAGE_KEY}_${uid}`, String(Date.now()));
      setUntrackedSeconds(0);
    } catch {}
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
        console.error('Failed to assign untracked time:', err);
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
