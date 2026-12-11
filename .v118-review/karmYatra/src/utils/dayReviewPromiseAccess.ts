export type DayReviewPromiseAccess = { kind: 'locked'; hash: string } | { kind: 'public' } | { kind: 'pending' };

export function readDayReviewPromiseAccess(hash: unknown, fromCache: boolean, hasPendingWrites: boolean): DayReviewPromiseAccess {
  if (typeof hash === 'string' && hash.length > 0) return { kind: 'locked', hash };
  // A missing PIN is meaningful only once the workspace confirms the record.
  if (fromCache || hasPendingWrites || (hash !== null && hash !== undefined)) return { kind: 'pending' };
  return { kind: 'public' };
}

export function canReadDayReviewPromises(access: DayReviewPromiseAccess, verifiedHash: string | null): boolean {
  return access.kind === 'public' || (access.kind === 'locked' && access.hash === verifiedHash);
}

export type PromisePINSession = { uid: string; hash: string };
/** No unlock survives account switching; hashes are kept in memory only. */
export function verifiedPromisePINHash(session: PromisePINSession | null, uid: string | null | undefined): string | null {
  return uid && session?.uid === uid && session.hash ? session.hash : null;
}
