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
  open: 'bg-rose-500/10 text-rose-800 dark:text-rose-300',
  met: 'bg-emerald-600/10 text-emerald-800 dark:text-emerald-300',
  unmet: 'bg-pink-500/10 text-pink-800 dark:text-pink-300',
};
const selectedStatusButtonColors: Record<ChallengeStatus, string> = {
  open: 'border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-300',
  met: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
  unmet: 'border-pink-500/40 bg-pink-500/10 text-pink-800 dark:text-pink-300',
};

export function ChallengeOutcome({ status }: { status: ChallengeStatus }) {
  const Icon = statusIcons[status];
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium', statusColors[status])}>
    <Icon aria-hidden="true" className="size-3" />{CHALLENGE_STATUS_LABELS[status]}
  </span>;
}

export function ChallengeOutcomeControls({ title, status, busy, disabled, disabledReason, onChange }: {
  title: string;
  status: ChallengeStatus;
  busy?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onChange: (status: ChallengeStatus) => Promise<boolean | undefined>;
}) {
  const locked = Boolean(busy || disabled);
  return <div role="group" aria-label={`Outcome for ${title}`} className="flex flex-wrap items-center gap-1">
    {CHALLENGE_STATUSES.map(option => (
      <Button key={option} type="button" size="sm" variant="outline" disabled={locked} title={disabled ? disabledReason : undefined} aria-pressed={status === option}
        className={cn('min-h-8 px-2.5 shadow-none', status === option && selectedStatusButtonColors[option])}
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

export function ChallengeDateActions({ challenge, isToday, busy, onKeep, onMove }: {
  challenge: DayChallenge;
  isToday: boolean;
  busy?: boolean;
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
  return <div role="group" aria-label={`Schedule for ${challenge.title}`} className="space-y-1.5">
    <div className="flex flex-wrap gap-1">
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setConfirm(false); onKeep(); }}>
        <CalendarCheck aria-hidden="true" />{keepLabel}
      </Button>
      <Button ref={moveButton} type="button" size="sm" variant="ghost" disabled={busy || !nextDay} aria-expanded={confirm} aria-controls={confirm ? confirmationId : undefined}
        onClick={() => setConfirm(value => !value)}>
        <ArrowRight aria-hidden="true" />{moveLabel}
      </Button>
    </div>
    {confirm && <div id={confirmationId} className="ui-tab-content space-y-1.5 rounded-lg border border-border/60 bg-background/75 p-2" data-state="active">
      <p className="text-xs text-muted-foreground">{resolved
        ? `Your recorded outcome stays here. A fresh challenge starts on ${nextLabel}.`
        : `This challenge moves to ${nextLabel}. Its pin setting carries over.`}</p>
      <div className="flex flex-wrap gap-1">
        <Button type="button" size="sm" variant="outline" onClick={() => { setConfirm(false); moveButton.current?.focus(); }}>Cancel</Button>
        <Button type="button" size="sm" disabled={busy} onClick={() => { setConfirm(false); moveButton.current?.focus(); onMove(nextDay); }}>{resolved ? 'Schedule again' : 'Confirm move'}</Button>
      </div>
    </div>}
  </div>;
}
