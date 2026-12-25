import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  computeAdjacentTaskFocusCandidates,
  resolveExitDurationMs,
  type TaskExitKind,
} from '@/lib/taskExitTransition';
import { focusKeyboardElement, visibleKeyboardElements } from '@/utils/workspaceKeyboardFocus';

export interface UseTaskExitTransitionOptions {
  orderedVisibleIds: readonly string[];
  reduceMotion: boolean;
  rootRef: RefObject<HTMLElement | null>;
}

export interface TaskExitAnimateOptions {
  parentTaskId?: string | null;
  restoreFocus?: boolean;
  onBeforeAnimate?: () => void;
}

function escapeAttr(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value);
  return value.replace(/["\\]/g, '\\$&');
}

function findSurvivingFocusElement(root: HTMLElement | null, candidateIds: readonly string[]): HTMLElement | null {
  if (!root || !root.isConnected || root.closest('[inert], [data-route-inactive]')) return null;
  for (const id of candidateIds) {
    const escaped = escapeAttr(id);
    const byTask = visibleKeyboardElements(root, `[data-task-open][data-task-id="${escaped}"]`)[0];
    if (byTask) return byTask;
    const byItem = visibleKeyboardElements(root, `[data-task-open][data-keyboard-item="${escaped}"]`)[0];
    if (byItem) return byItem;
  }
  return null;
}

/**
 * Coordinates the snappy exponential fade + slot collapse exit animation for deleted
 * and rescheduled-away tasks while preserving viewport scroll and restoring keyboard focus
 * cleanly onto the nearest surviving sibling row.
 */
export function useTaskExitTransition({
  orderedVisibleIds,
  reduceMotion,
  rootRef,
}: UseTaskExitTransitionOptions) {
  const [exitingMap, setExitingMap] = useState<ReadonlyMap<string, TaskExitKind>>(() => new Map());
  const inFlightRef = useRef(new Set<string>());
  const mountedRef = useRef(true);
  const lastAdjacentRef = useRef<string[]>([]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const latest = useRef({ orderedVisibleIds, reduceMotion, rootRef });
  latest.current = { orderedVisibleIds, reduceMotion, rootRef };

  const setExitState = useCallback((ids: readonly string[], kind: TaskExitKind | null) => {
    if (!mountedRef.current) return;
    setExitingMap((prev) => {
      const next = new Map(prev);
      for (const id of ids) {
        if (kind) next.set(id, kind);
        else next.delete(id);
      }
      return next;
    });
  }, []);

  const restoreFocusToCandidates = useCallback((candidates: readonly string[]): boolean => {
    const root = latest.current.rootRef.current;
    if (!root || !root.isConnected || root.closest('[inert], [data-route-inactive]')) return false;
    // Never hijack focus if the user already moved into another interactive modal, menu, or input.
    if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return false;
    const target = findSurvivingFocusElement(root, candidates);
    if (target) {
      return focusKeyboardElement(target, { preventScroll: true });
    }
    const primary = root.querySelector<HTMLElement>('[data-keyboard-primary]');
    if (primary) {
      primary.focus({ preventScroll: true });
      return document.activeElement === primary;
    }
    return false;
  }, []);

  const getAdjacentCandidates = useCallback(
    (removingIds: readonly string[], parentTaskId?: string | null) => {
      const candidates = computeAdjacentTaskFocusCandidates(
        latest.current.orderedVisibleIds,
        new Set(removingIds),
        parentTaskId,
      );
      lastAdjacentRef.current = candidates;
      return candidates;
    },
    [],
  );

  const animateAndCommit = useCallback(
    async (
      rawIds: readonly string[],
      kind: TaskExitKind,
      commit: () => Promise<void>,
      options?: TaskExitAnimateOptions,
    ): Promise<boolean> => {
      const ids = [...new Set(rawIds)].filter(Boolean);
      if (!ids.length) return false;
      if (ids.some((id) => inFlightRef.current.has(id))) return false;

      const candidates = getAdjacentCandidates(ids, options?.parentTaskId);
      for (const id of ids) inFlightRef.current.add(id);

      const root = latest.current.rootRef.current;
      const hasVisibleRow = Boolean(
        root && ids.some((id) => {
          const escaped = escapeAttr(id);
          return Boolean(
            root.querySelector(`[data-task-reorder-row="${escaped}"], [data-task-open][data-task-id="${escaped}"]`),
          );
        }),
      );

      options?.onBeforeAnimate?.();

      const durationMs = hasVisibleRow ? resolveExitDurationMs(latest.current.reduceMotion) : 0;
      if (durationMs > 0) {
        setExitState(ids, kind);
      }

      try {
        if (durationMs > 0) {
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, durationMs);
          });
        }
        await commit();
        if (options?.restoreFocus !== false) {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              if (!mountedRef.current) return;
              restoreFocusToCandidates(candidates);
            });
          });
        }
        return true;
      } finally {
        for (const id of ids) inFlightRef.current.delete(id);
        setExitState(ids, null);
      }
    },
    [getAdjacentCandidates, restoreFocusToCandidates, setExitState],
  );

  const getExitingKind = useCallback(
    (taskId: string): TaskExitKind | undefined => exitingMap.get(taskId),
    [exitingMap],
  );

  const exitingIds = useMemo(() => new Set(exitingMap.keys()), [exitingMap]);

  return {
    exitingMap,
    exitingIds,
    isAnyExiting: exitingMap.size > 0,
    getExitingKind,
    getAdjacentCandidates,
    lastAdjacentRef,
    restoreFocusToCandidates,
    animateAndCommit,
  };
}
