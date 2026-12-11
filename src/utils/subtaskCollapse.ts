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
