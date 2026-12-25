export type UntrackedTargetKind = 'task' | 'habit' | 'goal' | 'break';

/** Toggle one target without ever creating a multi-selection state. */
export function toggleSingleTarget(currentId: string, nextId: string): string {
  return currentId === nextId ? '' : nextId;
}

/** Move a roving selection with wraparound; an empty selection starts at the first item. */
export function moveSelectionIndex(index: number, count: number, direction: -1 | 1): number {
  if (count <= 0) return -1;
  const base = index < 0 ? (direction === 1 ? -1 : 0) : index;
  return (base + direction + count) % count;
}

export function moveTargetKind(current: UntrackedTargetKind, direction: -1 | 1): UntrackedTargetKind {
  const kinds: readonly UntrackedTargetKind[] = ['task', 'habit', 'goal', 'break'];
  const index = kinds.indexOf(current);
  return kinds[(index + direction + kinds.length) % kinds.length];
}
