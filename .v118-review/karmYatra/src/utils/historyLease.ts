/**
 * A lease keeps a provider's expanded, full-history cache alive only while at
 * least one screen (or operation such as an export) needs it.
 */
export interface HistoryLease<T> {
  promise: Promise<T>;
  release: () => void;
}

export interface HistoryLeaseScope {
  readonly uid: string;
  consumers: number;
}

export function createHistoryLeaseScope(uid: string): HistoryLeaseScope {
  return { uid, consumers: 0 };
}

export function acquireHistoryLease<T>(
  scope: HistoryLeaseScope,
  load: () => Promise<T>,
  onLastRelease: () => void,
): HistoryLease<T> {
  scope.consumers += 1;
  let released = false;

  return {
    promise: load(),
    release: () => {
      if (released) return;
      released = true;
      scope.consumers = Math.max(0, scope.consumers - 1);
      if (scope.consumers === 0) onLastRelease();
    },
  };
}
