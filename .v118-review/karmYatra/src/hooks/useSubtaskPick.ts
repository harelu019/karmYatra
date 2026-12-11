import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { SegmentTask } from '@/types/tasks';
import { wouldNestCreateCycle } from '@/utils/taskCommandRules';
import { focusKeyboardElement } from '@/utils/workspaceKeyboardFocus';

export interface SubtaskPickState {
  childId: string;
  title: string;
}

export interface UseSubtaskPickOptions {
  containerRef: RefObject<HTMLElement | null>;
  active: boolean;
  disabled: boolean;
  allTasks: readonly SegmentTask[];
  onNest: (childId: string, parentId: string) => Promise<void> | void;
  onNotice?: (message: string) => void;
}

/**
 * Shared keyboard-only subtask parent-picking (`ArrowLeft` -> `ArrowUp`/`ArrowDown` -> `ArrowLeft`, `Esc` to cancel)
 * across Today (`/`) and Tasks (`/tasks`).
 */
export function useSubtaskPick({
  containerRef,
  active,
  disabled,
  allTasks,
  onNest,
  onNotice,
}: UseSubtaskPickOptions) {
  const [subtaskPick, setSubtaskPick] = useState<SubtaskPickState | null>(null);

  useEffect(() => {
    if (disabled) {
      setSubtaskPick(null);
    }
  }, [disabled]);

  const cancelSubtaskPick = useCallback((restoreSourceFocus = false) => {
    setSubtaskPick((prev) => {
      if (restoreSourceFocus && prev) {
        const childId = prev.childId;
        requestAnimationFrame(() => {
          const source = containerRef.current?.querySelector<HTMLElement>(
            `[data-task-open][data-task-id="${CSS.escape(childId)}"]`,
          );
          if (source) focusKeyboardElement(source);
        });
      }
      return null;
    });
  }, [containerRef]);

  useEffect(() => {
    if (!subtaskPick) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const node = containerRef.current;
      if (!active || !node || node.closest('[inert], [data-route-inactive]')) return;
      event.preventDefault();
      event.stopPropagation();
      cancelSubtaskPick(true);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active, cancelSubtaskPick, containerRef, subtaskPick]);

  const handleArrowLeftTask = useCallback((task: SegmentTask) => {
    if (task.status !== 'pending' || disabled) return;
    if (!subtaskPick) {
      setSubtaskPick({ childId: task.id, title: task.title });
      return;
    }
    if (task.id === subtaskPick.childId) {
      setSubtaskPick(null);
      return;
    }
    if (wouldNestCreateCycle(allTasks, subtaskPick.childId, task.id)) {
      onNotice?.('Cannot nest a parent inside one of its own subtasks.');
      return;
    }
    const childId = subtaskPick.childId;
    setSubtaskPick(null);
    void Promise.resolve(onNest(childId, task.id)).then(() => {
      requestAnimationFrame(() => {
        const parentButton = containerRef.current?.querySelector<HTMLElement>(
          `[data-task-open][data-task-id="${CSS.escape(task.id)}"]`,
        );
        if (parentButton) focusKeyboardElement(parentButton);
      });
    });
  }, [allTasks, containerRef, disabled, onNest, onNotice, subtaskPick]);

  return {
    subtaskPick,
    setSubtaskPick,
    cancelSubtaskPick,
    handleArrowLeftTask,
  };
}
