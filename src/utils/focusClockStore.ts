/** A small external store keeps clock ticks out of the focus session context. */
export function createFocusClockStore(initialSeconds: number) {
  let seconds = initialSeconds;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => seconds,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set: (next: number | ((previous: number) => number)) => {
      const value = typeof next === 'function' ? next(seconds) : next;
      if (Object.is(value, seconds)) return;
      seconds = value;
      for (const listener of listeners) listener();
    },
  };
}
export type FocusClockStore = ReturnType<typeof createFocusClockStore>;
