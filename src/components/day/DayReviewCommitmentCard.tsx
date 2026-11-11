import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { normalizeGoalHealth } from '@/types/goals';
import { DayReviewItem, type DayReviewLayoutProps } from './DayReviewItem';

type ReviewHealth = 'on-track' | 'at-risk';
export interface ReviewCommitment {
  id: string;
  title: string;
  description?: string;
  health?: unknown;
}

export function DayReviewCommitmentCard({ item, kind, onChange, style, size }: DayReviewLayoutProps & {
  item: ReviewCommitment;
  kind: 'goal' | 'promise';
  onChange: (id: string, health: ReviewHealth) => Promise<void>;
}) {
  const savedHealth: ReviewHealth = normalizeGoalHealth(item.health) === 'at-risk' ? 'at-risk' : 'on-track';
  const [optimistic, setOptimistic] = useState<ReviewHealth | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const health = optimistic ?? savedHealth;
  useEffect(() => {
    if (optimistic === savedHealth) setOptimistic(null);
  }, [optimistic, savedHealth]);

  async function select(next: ReviewHealth) {
    if (busy.current || next === health) return;
    busy.current = true;
    setSaving(true);
    setError('');
    setOptimistic(next);
    try { await onChange(item.id, next); }
    catch { setOptimistic(null); setError('Could not save this status. Please try again.'); }
    finally { busy.current = false; setSaving(false); }
  }

  return <DayReviewItem title={item.title} notes={item.description} style={style} size={size ?? 'medium'}
    className={`day-review-commitment day-review-commitment--${health}`}
    detail={<span role="status">{saving ? 'Saving…' : health === 'at-risk' ? 'At risk' : 'On track'}</span>}
    actions={<div className="w-full space-y-2">
      <div role="group" aria-label={`Progress status for ${kind}: ${item.title}`} aria-busy={saving} className="flex flex-wrap gap-1.5">
        {(['on-track', 'at-risk'] as const).map(value => {
          const Icon = value === 'on-track' ? CheckCircle2 : AlertTriangle;
          return <button key={value} type="button" aria-pressed={health === value} disabled={saving}
            onClick={() => { void select(value); }}
            className="day-review-health-button inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border/60 px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait">
            <Icon className="size-3.5" aria-hidden="true" />{value === 'at-risk' ? 'At risk' : 'On track'}
          </button>;
        })}
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>} />;
}
