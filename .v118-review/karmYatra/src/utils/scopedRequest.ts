/** Ignore results after a newer request, account/week change, or unmount. */
export function createScopedRequestGate() {
  let scope = '';
  let generation = 0;
  let active = true;
  return {
    setScope(next: string) {
      if (next !== scope) { scope = next; generation += 1; }
    },
    activate() { active = true; },
    invalidate() { active = false; generation += 1; },
    begin(expectedScope: string): (() => boolean) | null {
      if (!active || scope !== expectedScope) return null;
      const request = ++generation;
      return () => active && request === generation && scope === expectedScope;
    },
  };
}
