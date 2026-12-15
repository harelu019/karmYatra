import { useState } from 'react';
import { Flag, Lock, ShieldCheck } from 'lucide-react';
import { Link } from 'wouter';
import { useAuth } from '@/context/AuthContext';
import { useGoals } from '@/hooks/useGoals';
import { usePromises } from '@/hooks/usePromises';
import { PINModal } from '@/components/PINModal';
import { Button } from '@/components/ui/button';
import { usePromiseAccess } from '@/hooks/usePromiseAccess';
import { normalizeGoalHealth } from '@/types/goals';
import { isArchivedCommitment } from '@/utils/commitmentStatus';
import { formatCommitmentsSectionPreview } from '@/utils/dayClosurePresentation';
import { DayReviewGrid } from './DayReviewItem';
import { DayReviewCommitmentCard, type ReviewCommitment } from './DayReviewCommitmentCard';
import { DayReviewSection } from './DayReviewSection';

function Commitments({ name, kind, items, loading, error, href, onHealthChange }: {
  name: string; kind: 'goal' | 'promise'; items: ReviewCommitment[]; loading: boolean; error: unknown; href: string;
  onHealthChange: (id: string, health: 'on-track' | 'at-risk') => Promise<void>;
}) {
  return <div className="space-y-2">
    {error ? <p role="status" className="text-xs text-muted-foreground">Could not load {name.toLowerCase()}.</p>
      : loading ? <p role="status" className="text-xs text-muted-foreground">Loading…</p>
      : items.length ? <DayReviewGrid>
        {items.map((item) => <DayReviewCommitmentCard key={item.id} item={item} kind={kind} onChange={onHealthChange} />)}
      </DayReviewGrid> : <p className="text-xs text-muted-foreground">No active {name.toLowerCase()}.</p>}
    <Link href={href} className="inline-block text-xs font-semibold text-primary hover:underline">Open {name}</Link>
  </div>;
}

function summarizeHealth(items: readonly ReviewCommitment[]) {
  let onTrack = 0;
  let atRisk = 0;
  for (const item of items) {
    if (normalizeGoalHealth(item.health) === 'at-risk') atRisk += 1;
    else onTrack += 1;
  }
  return { onTrack, atRisk };
}

export function DayReviewGoals({ open, onOpenChange }: { open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const { goals, loading, error, updateGoal } = useGoals();
  const active = goals.filter(goal => goal.status === 'active' && !isArchivedCommitment(goal));
  const { onTrack, atRisk } = summarizeHealth(active);
  const summary = formatCommitmentsSectionPreview({
    kind: 'goals',
    loading,
    error: error ? String(error) : null,
    active: active.length,
    onTrack,
    atRisk,
  });

  return (
    <DayReviewSection
      title="Goals"
      icon={Flag}
      tone="emerald"
      summary={summary}
      open={open}
      onOpenChange={onOpenChange}
    >
      <Commitments name="Goals" kind="goal" items={active} loading={loading} error={error} href="/goals" onHealthChange={(id, health) => updateGoal(id, { health })} />
    </DayReviewSection>
  );
}

function UnlockedPromisesSection({ open, onOpenChange }: { open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const { promises, loading, error, updatePromise } = usePromises();
  const active = promises.filter(promise => promise.status === 'active' && !isArchivedCommitment(promise));
  const { onTrack, atRisk } = summarizeHealth(active);
  const summary = formatCommitmentsSectionPreview({
    kind: 'promises',
    loading,
    error: error ? String(error) : null,
    active: active.length,
    onTrack,
    atRisk,
  });

  return (
    <DayReviewSection
      title="Promises"
      icon={ShieldCheck}
      tone="sky"
      summary={summary}
      open={open}
      onOpenChange={onOpenChange}
    >
      <Commitments name="Promises" kind="promise" onHealthChange={(id, health) => updatePromise(id, { health })} items={active} loading={loading} error={error} href="/promises" />
    </DayReviewSection>
  );
}

function PromiseAccess({
  uid,
  open,
  onOpenChange,
}: {
  uid: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { access, unlocked, error, retry } = usePromiseAccess();
  const [asking, setAsking] = useState(false);
  if (unlocked) return <UnlockedPromisesSection open={open} onOpenChange={onOpenChange} />;

  const summary = formatCommitmentsSectionPreview({
    kind: 'promises',
    locked: !error && access.kind !== 'pending',
    loading: !error && access.kind === 'pending',
    error,
    active: 0,
    onTrack: 0,
    atRisk: 0,
  });

  return (
    <DayReviewSection
      title="Promises"
      icon={Lock}
      tone="neutral"
      summary={summary}
      open={open}
      onOpenChange={onOpenChange}
    >
      <div className="space-y-2">
        <p className="flex items-center gap-2 text-xs text-muted-foreground"><Lock aria-hidden="true" className="size-4" />Protected promises</p>
        {error ? (
          <>
            <p role="status" className="text-xs text-muted-foreground">{error}</p>
            <Button type="button" variant="outline" size="sm" onClick={retry}>Retry</Button>
          </>
        ) : access.kind === 'pending' ? (
          <p role="status" className="text-xs text-muted-foreground">Checking Promises security…</p>
        ) : (
          <Button type="button" variant="outline" size="sm" className="neu-control" onClick={() => setAsking(true)}>Unlock with PIN</Button>
        )}
        {asking && !error && access.kind === 'locked' && (
          <PINModal key={`${uid}:${access.hash}`} mode="verify" isOpen onClose={() => setAsking(false)} onVerifiedForView={() => setAsking(false)} />
        )}
      </div>
    </DayReviewSection>
  );
}

export function DayReviewPromises({ open, onOpenChange }: { open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const { user } = useAuth();
  return user?.uid ? <PromiseAccess key={user.uid} uid={user.uid} open={open} onOpenChange={onOpenChange} /> : null;
}
