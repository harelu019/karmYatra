// Shared execution handler for bottom Powerball Action Island drops across Today and Tasks views.

import { useCallback, useRef } from 'react';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useTasks } from '@/hooks/useTasks';
import { focusTaskTarget } from '@/utils/focusQueue';
import { isUnscheduledTask, shiftTaskDate } from '@/utils/taskLists';
import type { PowerballActionIslandZone } from '@/utils/taskPowerballDrag';
import { toast } from '@/lib/toast';

export interface UsePowerballTaskActionsOptions {
  fallbackDateId?: string;
  onNotice?: (message: string) => void;
}

export function usePowerballTaskActions(options: UsePowerballTaskActionsOptions = {}) {
  const { todayId } = useActivityDay();
  const { dayRecords, todayRecord, setTopPrioritiesForDate } = useDayCycle();
  const { toggleFocusTask } = useFocusTimer();
  const tasksApi = useTasks();

  const latest = useRef({
    todayId,
    dayRecords,
    todayRecord,
    setTopPrioritiesForDate,
    toggleFocusTask,
    tasksApi,
    fallbackDateId: options.fallbackDateId,
    onNotice: options.onNotice,
  });
  latest.current = {
    todayId,
    dayRecords,
    todayRecord,
    setTopPrioritiesForDate,
    toggleFocusTask,
    tasksApi,
    fallbackDateId: options.fallbackDateId,
    onNotice: options.onNotice,
  };

  const notify = useCallback((message: string, kind: 'info' | 'success' = 'info') => {
    if (latest.current.onNotice) {
      latest.current.onNotice(message);
    } else if (kind === 'success') {
      toast.success(message);
    } else {
      toast(message);
    }
  }, []);

  const executeIslandAction = useCallback(async (taskId: string, action: PowerballActionIslandZone) => {
    const {
      todayId: activeTodayId,
      dayRecords: records,
      todayRecord: activeTodayRecord,
      setTopPrioritiesForDate: saveDayPriorities,
      toggleFocusTask: toggleFocus,
      tasksApi: api,
      fallbackDateId,
    } = latest.current;

    const task = api.getTaskById(taskId);
    if (!task) {
      toast.error('This task is no longer available.');
      return;
    }

    try {
      if (action.zone === 'drop') {
        if (task.status === 'dropped') {
          notify('Task is already dropped.');
          return;
        }
        await api.setTaskStatus(taskId, 'dropped');
        notify('Task dropped.');
        return;
      }

      if (action.zone === 'tomorrow') {
        const tomorrowId = shiftTaskDate(activeTodayId, 1);
        if (!tomorrowId) return;
        await api.moveTaskDate(taskId, tomorrowId);
        notify('Moved to Tomorrow.');
        return;
      }

      if (action.zone === 'focus') {
        const prepared = task.id.startsWith('rec_') && !api.storedTasks.some((t) => t.id === task.id)
          ? await api.prepareTaskForFocus(taskId)
          : task;
        toggleFocus(focusTaskTarget(prepared));
        return;
      }

      if (action.zone === 'category') {
        if (action.categoryId === undefined) return;
        await api.editTask(taskId, { categoryId: action.categoryId });
        notify(action.categoryId ? 'Category updated.' : 'Category cleared.');
        return;
      }

      if (action.zone === 'priority') {
        const level = action.level ?? 'today';
        const targetDate = isUnscheduledTask(task) ? (fallbackDateId || activeTodayId) : (task.dateId || activeTodayId);
        const existingRecord = targetDate === activeTodayId && activeTodayRecord
          ? activeTodayRecord
          : records.find((record) => record.dateId === targetDate);
        const prevTop = [...(existingRecord?.topPriorities ?? [])];

        if (level === 'today') {
          if (isUnscheduledTask(task)) {
            await api.editTask(taskId, { priority: task.priority === 1 ? null : 1 });
            notify(task.priority === 1 ? 'Priority cleared.' : 'Marked high priority.');
            return;
          }
          const currentlyTop = prevTop.includes(taskId);
          const nextTop = currentlyTop
            ? prevTop.filter((id) => id !== taskId)
            : [...prevTop, taskId];
          await saveDayPriorities(targetDate, nextTop, { skipAutoPromote: true });
          await api.promoteTasksToTopForDate(
            targetDate,
            currentlyTop ? [] : [taskId],
            {
              label: currentlyTop ? 'Removed day priority' : 'Marked as day priority',
              recordUndo: true,
              sideEffect: {
                undo: () => saveDayPriorities(targetDate, prevTop, { skipAutoPromote: true }),
                redo: () => saveDayPriorities(targetDate, nextTop, { skipAutoPromote: true }),
              },
            },
          );
          notify(currentlyTop ? 'Removed from day priorities.' : 'Marked as day priority.');
          return;
        }

        if (level === 'clear') {
          if (prevTop.includes(taskId)) {
            const nextTop = prevTop.filter((id) => id !== taskId);
            await saveDayPriorities(targetDate, nextTop, { skipAutoPromote: true });
            api.recordUndoSideEffect('Removed day priority', {
              undo: () => saveDayPriorities(targetDate, prevTop, { skipAutoPromote: true }),
              redo: () => saveDayPriorities(targetDate, nextTop, { skipAutoPromote: true }),
            });
          }
          if (task.priority) {
            await api.editTask(taskId, { priority: null });
          }
          notify('Priority cleared.');
          return;
        }

        await api.editTask(taskId, { priority: level });
        notify(`Priority set to P${level}.`);
      }
    } catch (error) {
      toast.error(error instanceof Error && error.message.length < 220 ? error.message : 'Could not update task.');
    }
  }, [notify]);

  return { executeIslandAction };
}
