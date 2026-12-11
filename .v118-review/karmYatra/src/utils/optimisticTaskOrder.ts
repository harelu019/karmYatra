/** Preserve the dropped order while storage still publishes the previous order. */
export function optimisticTaskOrder<T extends { id: string }>(items: readonly T[], order: readonly string[] | null): T[] {
  if (!order) return [...items];
  const byId = new Map(items.map((item) => [item.id, item]));
  const result: T[] = [];
  for (const id of order) {
    const item = byId.get(id);
    if (item) { result.push(item); byId.delete(id); }
  }
  return [...result, ...byId.values()];
}

/** A confirmed save settles on the requested order, or a newer concurrent order. */
export function taskOrderHasSettled(current: readonly string[], baseline: readonly string[], requested: readonly string[]): boolean {
  const available = new Set(current);
  const before = baseline.filter((id) => available.has(id));
  const after = requested.filter((id) => available.has(id));
  const relevant = new Set(after);
  const observed = current.filter((id) => relevant.has(id));
  const equal = (left: readonly string[], right: readonly string[]) => left.length === right.length && left.every((id, index) => id === right[index]);
  return equal(observed, after) || !equal(observed, before.filter((id) => relevant.has(id)));
}
