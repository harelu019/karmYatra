import type { TaskStatus, TaskSubtask } from '@/types/tasks';

export type SubtaskCompletionTarget =
  | { kind: 'linked'; id: string }
  | { kind: 'checklist'; id: string };

export type SubtaskCompletionAction =
  | { type: 'complete'; target: SubtaskCompletionTarget }
  | { type: 'reopen' | 'remove' };

export interface SubtaskCollapseSnapshot {
  linkedChildren: readonly { id: string; status: TaskStatus }[];
  checklistItems: readonly Pick<TaskSubtask, 'id' | 'completed'>[];
}

export function subtaskCompletionKey(target: SubtaskCompletionTarget): string {
  return `${target.kind}:${target.id}`;
}

/**
 * Legacy helper retained for compatibility. New UI uses `shouldPromptParentCompletion`
 * so subtask drawers remain open with an inline prompt instead of snapping shut.
 */
export function shouldCollapseSubtaskDrawer(
  snapshot: SubtaskCollapseSnapshot,
  action: SubtaskCompletionAction,
  successfulCompletions: ReadonlySet<string>,
  pendingReopens: ReadonlySet<string> = new Set(),
): boolean {
  if (action.type !== 'complete' || pendingReopens.size > 0) return false;

  const targetKey = subtaskCompletionKey(action.target);
  const currentKeys = new Set([
    ...snapshot.linkedChildren.map((child) => `linked:${child.id}`),
    ...snapshot.checklistItems.map((item) => `checklist:${item.id}`),
  ]);
  if (!currentKeys.has(targetKey) || !successfulCompletions.has(targetKey)) return false;

  const pendingKeys = [
    ...snapshot.linkedChildren
      .filter((child) => child.status === 'pending')
      .map((child) => `linked:${child.id}`),
    ...snapshot.checklistItems
      .filter((item) => !item.completed)
      .map((item) => `checklist:${item.id}`),
  ];
  return pendingKeys.every((key) => successfulCompletions.has(key));
}

/**
 * True when completing a subtask finishes all remaining active subtasks of a pending parent,
 * signaling that the UI should show a calm inline prompt to mark the parent complete manually.
 */
export function shouldPromptParentCompletion(
  parentStatus: TaskStatus,
  snapshot: SubtaskCollapseSnapshot,
  action: SubtaskCompletionAction,
  successfulCompletions: ReadonlySet<string>,
  pendingReopens: ReadonlySet<string> = new Set(),
): boolean {
  if (parentStatus !== 'pending') return false;
  const activeLinked = snapshot.linkedChildren.filter((child) => child.status !== 'dropped');
  if (activeLinked.length === 0 && snapshot.checklistItems.length === 0) return false;
  return shouldCollapseSubtaskDrawer(
    { linkedChildren: activeLinked, checklistItems: snapshot.checklistItems },
    action,
    successfulCompletions,
    pendingReopens,
  );
}
