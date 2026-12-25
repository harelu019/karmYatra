import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { SegmentTask } from '@/types/tasks';
import { wouldNestCreateCycle } from '@/utils/taskCommandRules';
import { focusKeyboardElement, visibleKeyboardElements } from '@/utils/workspaceKeyboardFocus';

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
  const sourceIndexRef = useRef<number>(0);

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
      const node = containerRef.current;
      if (!active || !node || node.closest('[inert], [data-route-inactive]')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancelSubtaskPick(true);
        return;
      }

      const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const onPickBar = Boolean(activeEl?.closest('[data-subtask-pick-bar]'));
      if (!onPickBar) return;

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();
        cancelSubtaskPick(true);
        return;
      }

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const candidates = visibleKeyboardElements(node, '[data-keyboard-item][data-task-open]')
          .filter((el) => !el.closest('[data-subtask-pick-source="true"]'));
        if (!candidates.length) return;
        event.preventDefault();
        event.stopPropagation();
        const anchor = sourceIndexRef.current;
        const nextIdx = event.key === 'ArrowDown'
          ? Math.min(anchor, candidates.length - 1)
          : Math.max(0, anchor - 1);
        focusKeyboardElement(candidates[nextIdx]);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active, cancelSubtaskPick, containerRef, subtaskPick]);

  const handleArrowLeftTask = useCallback((task: SegmentTask) => {
    if (task.status !== 'pending' || disabled) return;
    if (!subtaskPick) {
      const root = containerRef.current;
      if (root) {
        const items = visibleKeyboardElements(root, '[data-keyboard-item][data-task-open]');
        const idx = items.findIndex((el) => el.dataset.taskId === task.id);
        sourceIndexRef.current = idx >= 0 ? idx : 0;
      } else {
        sourceIndexRef.current = 0;
      }
      setSubtaskPick({ childId: task.id, title: task.title });
      requestAnimationFrame(() => {
        const bar = containerRef.current?.querySelector<HTMLElement>('[data-subtask-pick-bar]');
        bar?.focus({ preventScroll: true });
      });
      return;
    }
    if (task.id === subtaskPick.childId) {
      cancelSubtaskPick(true);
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
  }, [allTasks, cancelSubtaskPick, containerRef, disabled, onNest, onNotice, subtaskPick]);

  return {
    subtaskPick,
    setSubtaskPick,
    cancelSubtaskPick,
    handleArrowLeftTask,
  };
}
