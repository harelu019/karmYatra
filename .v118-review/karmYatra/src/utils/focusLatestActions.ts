/** Keep callback identities stable while dispatching to the latest render's logic. */
export function createLatestActionMap(getCurrent: () => Record<string, unknown>) {
  const actions = new Map<string, (...args: any[]) => any>();
  return (key: string) => {
    let action = actions.get(key);
    if (!action) {
      action = (...args: any[]) => (getCurrent()[key] as (...values: any[]) => any)(...args);
      actions.set(key, action);
    }
    return action;
  };
}
