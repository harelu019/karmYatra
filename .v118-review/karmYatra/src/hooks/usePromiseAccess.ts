import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { doc, onSnapshot } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { canReadDayReviewPromises, readDayReviewPromiseAccess, type DayReviewPromiseAccess } from '@/utils/dayReviewPromiseAccess';

/** All views consume the same account/hash-bound, in-memory PIN verification. */
export function usePromiseAccess() {
  const { user, verifiedPINHash, clearPINVerification } = useAuth();
  const uid = user?.uid ?? '';
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ uid: string; access: DayReviewPromiseAccess; error: string | null }>({ uid, access: { kind: 'pending' }, error: null });
  const verified = useRef(verifiedPINHash);
  verified.current = verifiedPINHash;
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let previousHash: string | null | undefined;
    setState({ uid, access: { kind: 'pending' }, error: null });
    if (!uid) return;
    const fail = (message: string) => { if (live) setState({ uid, access: { kind: 'pending' }, error: message }); };
    const wait = () => { timer ??= setTimeout(() => { timer = undefined; fail('Security preferences could not be confirmed. Check your connection and retry.'); }, 8000); };
    wait();
    const stop = onSnapshot(doc(db, 'users', uid, 'userSettings', 'security'), snapshot => {
      if (!live) return;
      const access = readDayReviewPromiseAccess(snapshot.data()?.pinHash, snapshot.metadata.fromCache, snapshot.metadata.hasPendingWrites);
      if (access.kind === 'pending') { setState({ uid, access, error: null }); wait(); return; }
      clearTimeout(timer); timer = undefined;
      const nextHash = access.kind === 'locked' ? access.hash : null;
      if (previousHash !== undefined && previousHash !== nextHash && verified.current && verified.current !== nextHash) clearPINVerification();
      previousHash = nextHash;
      setState({ uid, access, error: null });
    }, () => { clearTimeout(timer); timer = undefined; fail('Could not load Promises security settings. Please retry.'); });
    return () => { live = false; clearTimeout(timer); stop(); };
  }, [uid, attempt, clearPINVerification]);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  const access: DayReviewPromiseAccess = state.uid === uid ? state.access : { kind: 'pending' };
  const error = state.uid === uid ? state.error : null;
  return { uid, access, error, retry, unlocked: Boolean(uid) && !error && canReadDayReviewPromises(access, verifiedPINHash) };
}
