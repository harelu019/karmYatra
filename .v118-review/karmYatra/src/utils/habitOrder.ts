// Pure rules for the manual habit order. The tracker stores the result as `sortOrder` on each habit.

/** Move the item at `from` to `to` and return a new array. Out-of-range moves return the input unchanged. */
export function moveHabitId(ids: string[], from: number, to: number): string[] {
  if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return ids;
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * Drop `draggedId` onto `overId`, before or after it. Returns the new order, or null when nothing
 * would change (dropping onto itself, or onto an unknown row).
 */
export function reorderHabitIds(ids: string[], draggedId: string, overId: string, before: boolean): string[] | null {
  if (draggedId === overId) return null;
  const from = ids.indexOf(draggedId);
  const overIndex = ids.indexOf(overId);
  if (from < 0 || overIndex < 0) return null;
  const without = ids.filter((id) => id !== draggedId);
  const insertAt = without.indexOf(overId) + (before ? 0 : 1);
  const next = [...without.slice(0, insertAt), draggedId, ...without.slice(insertAt)];
  return next.every((id, index) => id === ids[index]) ? null : next;
}
