// Provides the shared challenge result controls used by Today and Day Closure.

import { fireConfettiAtElement } from '@/lib/confetti';
import { useId, useRef, useState } from 'react';
import { ArrowRight, CalendarCheck, Check, Circle, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { CHALLENGE_STATUS_LABELS, CHALLENGE_STATUSES, type ChallengeStatus, type DayChallenge } from '@/utils/dayChallenges';
import { formatTaskDate, shiftTaskDate } from '@/utils/taskLists';

const statusIcons = { open: Circle, met: Check, unmet: X };
const statusColors: Record<ChallengeStatus, string> = {
  open: 'border border-[hsl(38_85%_50%/0.35)] bg-[hsl(38_85%_50%/0.08)] text-amber-800 dark:text-amber-300',
  met: 'border border-[hsl(152_60%_42%/0.35)] bg-[hsl(152_60%_42%/0.08)] text-emerald-800 dark:text-emerald-300',
  unmet: 'border border-[hsl(350_75%_52%/0.35)] bg-[hsl(350_75%_52%/0.08)] text-rose-800 dark:text-rose-300',
};
const selectedStatusButtonColors: Record<ChallengeStatus, string> = {
  open: 'border-[hsl(38_85%_50%/0.42)] bg-[hsl(38_85%_50%/0.12)] text-amber-800 dark:text-amber-300',
  met: 'border-[hsl(152_60%_42%/0.42)] bg-[hsl(152_60%_42%/0.12)] text-emerald-800 dark:text-emerald-300',
  unmet: 'border-[hsl(350_75%_52%/0.42)] bg-[hsl(350_75%_52%/0.12)] text-rose-800 dark:text-rose-300',
};

export function ChallengeOutcome({ status }: { status: ChallengeStatus }) {
  const Icon = statusIcons[status];
  return <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-medium sm:px-2 sm:text-[11px]', statusColors[status])}>
    <Icon aria-hidden="true" className="size-2.5 sm:size-3" />{CHALLENGE_STATUS_LABELS[status]}
  </span>;
}

export function ChallengeOutcomeControls({ title, status, busy, disabled, disabledReason, compact = false, onChange }: {
  title: string;
  status: ChallengeStatus;
  busy?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  compact?: boolean;
  onChange: (status: ChallengeStatus) => Promise<boolean | undefined>;
}) {
  const locked = Boolean(busy || disabled);
  return <div role="group" aria-label={`Outcome for ${title}`} className={cn('flex flex-wrap items-center', compact ? 'gap-1' : 'gap-1')}>
    {CHALLENGE_STATUSES.map(option => (
      <Button key={option} type="button" size="sm" variant="outline" disabled={locked} title={disabled ? disabledReason : undefined} aria-pressed={status === option}
        className={cn(
          'shadow-none transition-colors',
          compact ? 'h-6 rounded-md px-1.5 text-[10.5px] font-medium sm:h-7 sm:rounded-lg sm:px-2 sm:text-[11px]' : 'h-7 px-2 text-[11px] sm:min-h-8 sm:px-2.5 sm:text-xs',
          status === option ? selectedStatusButtonColors[option] : 'bg-background/45 text-muted-foreground hover:text-foreground',
        )}
        onClick={event => {
          if (locked || status === option) return;
          const button = event.currentTarget;
          void onChange(option).then(saved => {
            if (saved && option === 'met' && button.isConnected) fireConfettiAtElement(button, 34);
          });
        }}>
        {CHALLENGE_STATUS_LABELS[option]}
      </Button>
    ))}
  </div>;
}

export function ChallengeDateActions({ challenge, isToday, busy, compact = false, onKeep, onMove }: {
  challenge: DayChallenge;
  isToday: boolean;
  busy?: boolean;
  compact?: boolean;
  onKeep: () => void;
  onMove: (dateId: string) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const confirmationId = useId();
  const moveButton = useRef<HTMLButtonElement>(null);
  const nextDay = shiftTaskDate(challenge.dateId, 1);
  const nextLabel = formatTaskDate(nextDay);
  const keepLabel = isToday ? 'Keep for today' : 'Keep on this date';
  const resolved = challenge.status !== 'open';
  const moveLabel = resolved
    ? isToday ? 'Plan again tomorrow' : `Plan again on ${nextLabel}`
    : isToday ? 'Move to tomorrow' : `Move to ${nextLabel}`;
  const compactMoveLabel = resolved ? 'Tomorrow again' : 'Move';
  return <div role="group" aria-label={`Schedule for ${challenge.title}`} className={compact ? 'inline-flex flex-col items-end gap-1' : 'space-y-1'}>
    <div className="flex flex-wrap items-center gap-1">
      {!compact && (
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[11px] sm:h-8 sm:px-2.5 sm:text-xs" disabled={busy} onClick={() => { setConfirm(false); onKeep(); }}>
          <CalendarCheck aria-hidden="true" className="size-3 sm:size-3.5" />{keepLabel}
        </Button>
      )}
      <Button ref={moveButton} type="button" size="sm" variant="ghost" disabled={busy || !nextDay} aria-expanded={confirm} aria-controls={confirm ? confirmationId : undefined}
        title={moveLabel}
        aria-label={moveLabel}
        className={compact ? 'h-6 gap-1 rounded-md px-1.5 text-[10.5px] font-medium text-muted-foreground hover:text-foreground sm:h-7 sm:rounded-lg sm:px-2 sm:text-[11px]' : 'h-7 px-2 text-[11px] sm:h-8 sm:px-2.5 sm:text-xs'}
        onClick={() => setConfirm(value => !value)}>
        <ArrowRight aria-hidden="true" className="size-3" />{compact ? compactMoveLabel : moveLabel}
      </Button>
    </div>
    {confirm && <div id={confirmationId} className="ui-tab-content w-full space-y-1.5 rounded-lg border border-border/60 bg-background/75 p-2 text-left" data-state="active">
      <p className="text-[11px] text-muted-foreground">{resolved
        ? `Your recorded outcome stays here. A fresh challenge starts on ${nextLabel}.`
        : `This challenge moves to ${nextLabel}. Its pin setting carries over.`}</p>
      <div className="flex flex-wrap gap-1">
        <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[10.5px] sm:h-7 sm:text-[11px]" onClick={() => { setConfirm(false); moveButton.current?.focus(); }}>Cancel</Button>
        <Button type="button" size="sm" className="h-6 px-2 text-[10.5px] sm:h-7 sm:text-[11px]" disabled={busy} onClick={() => { setConfirm(false); moveButton.current?.focus(); onMove(nextDay); }}>{resolved ? 'Schedule again' : 'Confirm move'}</Button>
      </div>
    </div>}
  </div>;
}
