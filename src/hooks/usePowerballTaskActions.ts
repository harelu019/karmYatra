// Shared execution handler for bottom Powerball Action Island drops across Today and Tasks views.

import { useCallback, useRef, useState } from 'react';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useDayCycle, useOptionalDayCycle } from '@/hooks/useDayCycle';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { useTasks } from '@/hooks/useTasks';
import { focusTaskTarget } from '@/utils/focusQueue';
import { isUnscheduledTask, shiftTaskDate } from '@/utils/taskLists';
import { getPriorityFamilyMemberIds } from '@/utils/startDayPriorities';
import type { PowerballActionIslandZone } from '@/utils/taskPowerballDrag';
import { toast } from '@/lib/toast';

export interface UsePowerballTaskActionsOptions {
  fallbackDateId?: string;
  onNotice?: (message: string) => void;
  onMoveToTomorrow?: (taskId: string, tomorrowId: string, commitMove: () => Promise<void>) => Promise<void>;
}

export function usePowerballTaskActions(options: UsePowerballTaskActionsOptions = {}) {
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;
  const { dayRecords, todayRecord, setTopPrioritiesForDate } = useDayCycle();
  const { toggleFocusTask } = useFocusTimer();
  const tasksApi = useTasks();
  const [newCategoryTarget, setNewCategoryTarget] = useState<{ id: string; categoryId?: string } | null>(null);

  const latest = useRef({
    todayId,
    dayRecords,
    todayRecord,
    setTopPrioritiesForDate,
    toggleFocusTask,
    tasksApi,
    fallbackDateId: options.fallbackDateId,
    onNotice: options.onNotice,
    onMoveToTomorrow: options.onMoveToTomorrow,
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
    onMoveToTomorrow: options.onMoveToTomorrow,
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
        const commitMove = () => api.moveTaskDate(taskId, tomorrowId);
        if (latest.current.onMoveToTomorrow) {
          await latest.current.onMoveToTomorrow(taskId, tomorrowId, commitMove);
        } else {
          await commitMove();
        }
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
        if (task.parentTaskId) {
          notify('Subtasks inherit category from their parent task.');
          return;
        }
        if (action.createNew) {
          setNewCategoryTarget({ id: taskId, categoryId: task.categoryId });
          return;
        }
        if (action.categoryId === undefined) return;
        await api.editTask(taskId, { categoryId: action.categoryId });
        notify(action.categoryId ? 'Category updated.' : 'Category cleared.');
        return;
      }

      if (action.zone === 'priority') {
        if (task.parentTaskId) {
          notify('Subtasks inherit priority from their parent task.');
          return;
        }
        const level = action.level;
        if (!level) return;
        const targetDate = isUnscheduledTask(task) ? (fallbackDateId || activeTodayId) : (task.dateId || activeTodayId);
        const existingRecord = targetDate === activeTodayId && activeTodayRecord
          ? activeTodayRecord
          : records.find((record) => record.dateId === targetDate);
        const prevTop = [...(existingRecord?.topPriorities ?? [])];

        if (level === 'clear') {
          const familySet = new Set(getPriorityFamilyMemberIds(api.allTasks, taskId).memberIds);
          if (prevTop.some((id) => familySet.has(id))) {
            const nextTop = prevTop.filter((id) => !familySet.has(id));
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

  const closeNewCategoryModal = useCallback(() => {
    setNewCategoryTarget(null);
  }, []);

  const handleSelectNewCategory = useCallback(async (categoryId: string | null) => {
    const target = newCategoryTarget;
    setNewCategoryTarget(null);
    if (!target || categoryId === undefined) return;
    try {
      await latest.current.tasksApi.editTask(target.id, { categoryId });
      notify(categoryId ? 'Category updated.' : 'Category cleared.');
    } catch (error) {
      toast.error(error instanceof Error && error.message.length < 220 ? error.message : 'Could not update category.');
    }
  }, [newCategoryTarget, notify]);

  const reorderSubtasks = useCallback(async (parentId: string, orderedChildIds: readonly string[]) => {
    try {
      return await latest.current.tasksApi.reorderSubtasks(parentId, orderedChildIds);
    } catch (error) {
      toast.error(error instanceof Error && error.message.length < 220 ? error.message : 'Could not reorder subtasks.');
      return false;
    }
  }, []);

  return {
    executeIslandAction,
    reorderSubtasks,
    newCategoryTarget,
    closeNewCategoryModal,
    handleSelectNewCategory,
  };
}
