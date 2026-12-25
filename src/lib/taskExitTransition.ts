import type { TaskListView } from '@/utils/taskLists';

export const TASK_EXIT_FADE_MS = 170;
export const TASK_EXIT_COLLAPSE_MS = 150;
export const TASK_EXIT_TOTAL_MS = TASK_EXIT_FADE_MS + TASK_EXIT_COLLAPSE_MS;

export type TaskExitKind = 'deleting' | 'moving';

/** Returns 0ms when reduced-motion or low-resource performance mode is active. */
export function resolveExitDurationMs(reducedMotion: boolean): number {
  return reducedMotion ? 0 : TASK_EXIT_TOTAL_MS;
}

/**
 * Computes ordered surviving task IDs adjacent to the removed/moved task(s)
 * so focus stays right at the user's current list position instead of jumping to the page top.
 * Priority: next surviving sibling -> previous surviving sibling -> parent task.
 */
export function computeAdjacentTaskFocusCandidates(
  orderedVisibleIds: readonly string[],
  removingIds: ReadonlySet<string>,
  parentTaskId?: string | null,
): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const push = (id: string | undefined | null) => {
    if (!id || removingIds.has(id) || seen.has(id)) return;
    seen.add(id);
    candidates.push(id);
  };

  const firstRemovedIdx = orderedVisibleIds.findIndex((id) => removingIds.has(id));
  if (firstRemovedIdx !== -1) {
    for (let i = firstRemovedIdx + 1; i < orderedVisibleIds.length; i += 1) {
      if (!removingIds.has(orderedVisibleIds[i])) {
        push(orderedVisibleIds[i]);
        break;
      }
    }
    for (let i = firstRemovedIdx - 1; i >= 0; i -= 1) {
      if (!removingIds.has(orderedVisibleIds[i])) {
        push(orderedVisibleIds[i]);
        break;
      }
    }
  }

  push(parentTaskId);
  return candidates;
}

/**
 * Determines whether rescheduling a task to `targetDateId` removes it from the active Tasks view.
 */
export function willTaskExitCurrentTasksView(params: {
  targetDateId: string;
  view: TaskListView;
  scope: 'view' | 'all';
  displayedDate: string;
  todayId: string;
  dateWindow: readonly string[];
}): boolean {
  const { targetDateId, view, scope, displayedDate, todayId, dateWindow } = params;
  if (scope === 'all') return false;
  if (view === 'today') return targetDateId !== todayId;
  if (view === 'day') return Boolean(displayedDate) && targetDateId !== displayedDate;
  if (view === 'overdue') return targetDateId === 'inbox' || targetDateId >= todayId;
  if (view === 'upcoming') return targetDateId === 'inbox' || !dateWindow.includes(targetDateId);
  return false;
}
