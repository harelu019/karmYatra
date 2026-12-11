import { getAuth } from 'firebase/auth';
import { doc, runTransaction, type Firestore } from 'firebase/firestore';
import { isActiveAccount } from './accountSync';
import { getFirestoreNetworkPaused } from './firebaseNetwork';
import { decideTimerLease, type TimerLeaseDecision } from '@/utils/timerLeasePolicy';

/** Ephemeral server coordination, deliberately bypassing the durable edit outbox.
 * Native transactions fail offline and cannot replay an obsolete lease later. */
export async function synchronizeTimerLease(db: Firestore, uid: string,
  options: () => Omit<Parameters<typeof decideTimerLease>[0], 'existing' | 'now'>,
  stillCurrent: () => boolean): Promise<TimerLeaseDecision> {
  const valid = () => navigator.onLine && !getFirestoreNetworkPaused() && stillCurrent() &&
    getAuth(db.app).currentUser?.uid === uid && isActiveAccount(uid);
  if (!valid()) return { kind: 'none' };
  const reference = doc(db, 'users', uid, 'focusActive', 'current');
  return runTransaction(db, async transaction => {
    if (!valid()) throw new Error('Timer lease workspace changed or disconnected');
    const snapshot = await transaction.get(reference);
    if (!valid()) throw new Error('Timer lease changed while reading ownership');
    const decision = decideTimerLease({ ...options(), existing: snapshot.data(), now: Date.now() });
    if (!valid()) throw new Error('Timer lease changed before committing ownership');
    if (decision.kind === 'set') transaction.set(reference, decision.data);
    else if (decision.kind === 'update') transaction.update(reference, decision.data);
    else if (decision.kind === 'delete') transaction.delete(reference);
    return decision;
  }, { maxAttempts: 3 });
}
