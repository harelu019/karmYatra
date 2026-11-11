import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { Link } from 'wouter';
import { useAuth } from '@/context/AuthContext';
import { useGoals } from '@/hooks/useGoals';
import { usePromises } from '@/hooks/usePromises';
import { doc, onSnapshot } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import { PINModal } from '@/components/PINModal';
import { Button } from '@/components/ui/button';
import { canReadDayReviewPromises, readDayReviewPromiseAccess, type DayReviewPromiseAccess } from '@/utils/dayReviewPromiseAccess';
import { DayReviewItem, DayReviewGrid } from './DayReviewItem';
import { DayReviewSection } from './DayReviewSection';

function Commitments({ name, items, loading, error, href }: {
  name: string; items: { id: string; title: string; description?: string }[]; loading: boolean; error: unknown; href: string;
}) {
  return <div className="space-y-2">
    {error ? <p role="status" className="text-xs text-muted-foreground">Could not load {name.toLowerCase()}.</p>
      : loading ? <p role="status" className="text-xs text-muted-foreground">Loading…</p>
      : items.length ? <DayReviewGrid>
        {items.map((item) => <DayReviewItem key={item.id} title={item.title} notes={item.description} />)}
      </DayReviewGrid> : <p className="text-xs text-muted-foreground">No active {name.toLowerCase()}.</p>}
    <Link href={href} className="inline-block text-xs font-semibold text-primary hover:underline">Open {name}</Link>
  </div>;
}

export function DayReviewGoals() {
  const { goals, loading, error } = useGoals();
  const active = goals.filter((goal) => goal.status === 'active');
  return <DayReviewSection title="Goals" count={loading || error ? undefined : active.length}>
    <Commitments name="Goals" items={active} loading={loading} error={error} href="/goals" />
  </DayReviewSection>;
}

function PromiseItems() {
  const { promises, loading, error } = usePromises();
  return <Commitments name="Promises" items={promises.filter((promise) => promise.status === 'active')} loading={loading} error={error} href="/promises" />;
}

function PromiseAccess({ uid }: { uid: string }) {
  const [access, setAccess] = useState<DayReviewPromiseAccess>({ kind: 'pending' });
  const [verifiedHash, setVerifiedHash] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let live = true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const waitForConfirmation = () => {
      timeout ??= setTimeout(() => { timeout = undefined; if (live) setFailed(true); }, 8000);
    };
    waitForConfirmation();
    const stop = onSnapshot(doc(db, 'users', uid, 'userSettings', 'security'), (snapshot) => {
      if (!live) return;
      const next = readDayReviewPromiseAccess(snapshot.data()?.pinHash, snapshot.metadata.fromCache, snapshot.metadata.hasPendingWrites);
      setAccess(next);
      setVerifiedHash((previous) => next.kind === 'locked' && previous === next.hash ? previous : null);
      if (next.kind === 'pending') waitForConfirmation();
      else {
        clearTimeout(timeout);
        timeout = undefined;
        setFailed(false);
      }
    }, () => {
      if (!live) return;
      clearTimeout(timeout);
      setVerifiedHash(null);
      setFailed(true);
    });
    return () => { live = false; clearTimeout(timeout); stop(); };
  }, [uid, attempt]);

  if (!failed && canReadDayReviewPromises(access, verifiedHash)) return <PromiseItems />;

  return <div className="space-y-2">
    <p className="flex items-center gap-2 text-xs text-muted-foreground"><Lock aria-hidden="true" className="size-4" />Protected promises</p>
    {failed ? <>
      <p role="status" className="text-xs text-muted-foreground">Could not confirm Promises security settings.</p>
      <Button type="button" variant="outline" size="sm" onClick={() => {
        setAccess({ kind: 'pending' });
        setFailed(false);
        setAttempt((value) => value + 1);
      }}>Retry</Button>
    </> : access.kind === 'pending' ? <p role="status" className="text-xs text-muted-foreground">Checking Promises security…</p>
      : <Button type="button" variant="outline" size="sm" onClick={() => setAsking(true)}>Unlock with PIN</Button>}
    {asking && !failed && access.kind === 'locked' && <PINModal key={access.hash} mode="verify" isOpen
      onClose={() => setAsking(false)} onVerifiedForView={(hash) => { setVerifiedHash(hash); setAsking(false); }} />}
  </div>;
}

export function DayReviewPromises() {
  const { user } = useAuth();
  return user?.uid ? <DayReviewSection title="Promises"><PromiseAccess key={user.uid} uid={user.uid} /></DayReviewSection> : null;
}
