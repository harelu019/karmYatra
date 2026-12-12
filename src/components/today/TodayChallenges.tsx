import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { addMonths, format, subMonths } from 'date-fns';
import { CssCollapse } from '@/components/ui/css-motion';
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Flag, History, Pencil, Pin, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { ChallengeDateActions, ChallengeOutcome, ChallengeOutcomeControls } from '@/components/challenges/ChallengeOutcome';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useDayChallenges, type useChallengeActions } from '@/hooks/useDayChallenges';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { CHALLENGE_NOTES_LIMIT, CHALLENGE_STATUS_LABELS, CHALLENGE_TITLE_LIMIT, type ChallengeStatus, type ChallengeText, type DayChallenge } from '@/utils/dayChallenges';
import { parseLocalDateId, toLocalDateId } from '@/utils/localDate';
import { formatTaskDate, shiftTaskDate } from '@/utils/taskLists';

type ChallengeResults = ReturnType<typeof useDayChallenges>;
type ChallengeActions = ReturnType<typeof useChallengeActions>;
type ChallengeDraft = { source?: DayChallenge; text: ChallengeText };

export function TodayChallengesEntry({ completed, count, open, subtitle, statusHint, onClick }: {
  completed: number;
  count: number;
  open: boolean;
  subtitle?: string;
  statusHint?: string;
  onClick: () => void;
}) {
  return <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={onClick}
    className="app-panel group flex w-full min-w-0 items-center gap-3 p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
      <Flag className="size-4" aria-hidden="true" />
    </span>
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="text-sm font-semibold text-foreground">Today’s Challenges</span>
        {statusHint && <span className="text-[11px] font-medium text-muted-foreground">· {statusHint}</span>}
      </span>
      <span className="mt-0.5 block text-xs text-muted-foreground">{subtitle ?? (count ? `${completed} of ${count} won` : 'Set a challenge for today')}</span>
    </span>
    <ChevronRight className="ui-chevron size-4 shrink-0 text-muted-foreground group-hover:translate-x-0.5" aria-hidden="true" />
  </button>;
}

const pinnedAppearance = {
  open: { Icon: Flag, card: 'border-amber-400/45 from-amber-400/25 to-yellow-500/10', tone: 'text-amber-800 dark:text-amber-300' },
  met: { Icon: Check, card: 'border-emerald-500/40 from-emerald-500/25 to-teal-500/10', tone: 'text-emerald-800 dark:text-emerald-300' },
  unmet: { Icon: X, card: 'border-red-400/60 from-red-500/25 to-orange-500/15', tone: 'text-red-800 dark:text-red-300' },
} satisfies Record<ChallengeStatus, { Icon: typeof Flag; card: string; tone: string }>;

export function PinnedChallenges({ challenges }: { challenges: DayChallenge[] }) {
  const pinned = challenges.filter(challenge => challenge.pinned);
  const headingId = useId();
  return <CssCollapse open={pinned.length > 0}>
    {pinned.length > 0 && <section key="pinned-challenges" aria-labelledby={headingId}>
      <div className="app-panel p-3.5 sm:p-4">
        <h2 id={headingId} className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-foreground">
          <Pin aria-hidden="true" className="size-3.5 text-primary" />Pinned challenges
        </h2>
        <ul className={cn('grid gap-2.5', pinned.length > 1 && 'md:grid-cols-2')}>
          {pinned.map(challenge => {
            const { Icon, card, tone } = pinnedAppearance[challenge.status];
            return <li key={challenge.id} className={cn(
              'flex min-w-0 items-start gap-3 rounded-xl border bg-gradient-to-br via-card px-3.5 py-3 transition-colors motion-reduce:transition-none', card)}>
              <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg bg-card/65', tone)}>
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-semibold leading-snug">{challenge.title}</p>
                <span className={cn('mt-0.5 block text-xs font-medium', tone)}>{CHALLENGE_STATUS_LABELS[challenge.status]}</span>
                {challenge.notes && <p className="mt-1.5 line-clamp-2 whitespace-pre-wrap break-words text-xs text-muted-foreground">{challenge.notes}</p>}
              </div>
            </li>;
          })}
        </ul>
      </div>
    </section>}
  </CssCollapse>;
}

function ChallengeLoadState({ results }: { results: ChallengeResults }) {
  if (results.error) return <div className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
    <p role="status" className="text-sm text-muted-foreground">Could not load challenges.</p>
    <Button type="button" variant="outline" size="sm" onClick={results.reload}>Retry</Button>
  </div>;
  if (results.loading) return <p role="status" className="py-3 text-sm text-muted-foreground">Loading challenges…</p>;
  return <>
    {results.pendingChanges > 0 && <p role="status" className="py-2 text-xs text-muted-foreground">Challenge moves are saved on this device, awaiting confirmation.</p>}
    {results.queuedChangeErrors.map(message => <p role="alert" key={message} className="py-2 text-xs text-destructive">{message} Review queued changes in Sync status.</p>)}
  </>;
}

function ChallengeHistory({ todayId, onReuse, reusing, active, readOnly = false }: {
  todayId: string;
  onReuse: (challenge: DayChallenge) => void;
  reusing?: string;
  active: boolean;
  readOnly?: boolean;
}) {
  const yesterdayId = shiftTaskDate(todayId, -1);
  const currentMonth = yesterdayId.slice(0, 7);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const monthId = selectedMonth <= currentMonth ? selectedMonth : currentMonth;
  const month = parseLocalDateId(`${monthId}-01`)!;
  const start = toLocalDateId(month);
  const monthEnd = shiftTaskDate(toLocalDateId(addMonths(month, 1)), -1);
  const results = useDayChallenges(start, monthEnd < yesterdayId ? monthEnd : yesterdayId, active);
  const buckets = new Map<string, DayChallenge[]>();
  for (const challenge of results.challenges) {
    const items = buckets.get(challenge.dateId) ?? [];
    items.push(challenge);
    buckets.set(challenge.dateId, items);
  }

  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2 rounded-xl border border-border/65 px-2 py-1">
      <Button type="button" size="icon" variant="ghost" aria-label="Previous month" onClick={() => setSelectedMonth(toLocalDateId(subMonths(month, 1)).slice(0, 7))} disabled={month.getFullYear() <= 100 && month.getMonth() === 0}>
        <ChevronLeft aria-hidden="true" />
      </Button>
      <h3 aria-live="polite" className="text-sm font-semibold">{format(month, 'MMMM yyyy')}</h3>
      <Button type="button" size="icon" variant="ghost" aria-label="Next month" disabled={monthId === currentMonth} onClick={() => setSelectedMonth(toLocalDateId(addMonths(month, 1)).slice(0, 7))}>
        <ChevronRight aria-hidden="true" />
      </Button>
    </div>
    <ChallengeLoadState results={results} />
    {!results.loading && !results.error && !buckets.size && <p className="py-3 text-sm text-muted-foreground">No challenges recorded for this month.</p>}
    {[...buckets].map(([dateId, challenges]) => <section key={dateId} className="space-y-2">
      <h4 className="text-xs font-semibold text-muted-foreground"><time dateTime={dateId}>{formatTaskDate(dateId)}</time></h4>
      <ul className="space-y-2">
        {challenges.map(challenge => <li key={challenge.id} className="space-y-2 rounded-xl border border-border/60 bg-muted/20 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="min-w-0 flex-1 break-words text-sm font-semibold leading-snug">{challenge.title}</p>
            <ChallengeOutcome status={challenge.status} />
          </div>
          {challenge.notes && <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">{challenge.notes}</p>}
          {!readOnly && (
            <Button type="button" size="sm" variant="outline" disabled={Boolean(reusing)} onClick={() => onReuse(challenge)} aria-label={`Use ${challenge.title} today`}>
              <RotateCcw aria-hidden="true" />{reusing === challenge.id ? 'Adding…' : 'Use today'}
            </Button>
          )}
        </li>)}
      </ul>
    </section>)}
  </div>;
}

export function TodayChallengesPanel({
  todayId,
  open,
  results,
  actions,
  readOnly = false,
  outcomesLocked = false,
  onReopenDay,
  onStartDay,
  onOpenChange,
  returnFocus,
}: {
  todayId: string;
  open: boolean;
  results: ChallengeResults;
  actions: ChallengeActions;
  readOnly?: boolean;
  outcomesLocked?: boolean;
  onReopenDay?: () => Promise<void> | void;
  onStartDay?: () => void;
  onOpenChange: (open: boolean) => void;
  returnFocus: () => void;
}) {
  const [history, setHistory] = useState(false);
  const [draft, setDraft] = useState<ChallengeDraft | null>(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [pending, setPending] = useState<Set<string>>(() => new Set());
  const [reopening, setReopening] = useState(false);
  const inFlight = useRef(new Set<string>());
  const [reusing, setReusing] = useState<string>();
  const titleRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const sectionRef = useRef<HTMLHeadingElement>(null);
  const shownForm = Boolean(draft) && !history && !readOnly;
  const titleId = useId();
  const notesId = useId();

  useEffect(() => {
    if (open && shownForm) titleRef.current?.focus();
  }, [open, shownForm]);

  const run = async (key: string, action: () => Promise<void>, onError: (message: string) => void) => {
    if (inFlight.current.has(key)) return false;
    inFlight.current.add(key);
    setPending(new Set(inFlight.current));
    try {
      await action();
      return true;
    } catch (failure) {
      onError(failure instanceof Error ? failure.message : 'Could not save your challenge change.');
      return false;
    } finally {
      inFlight.current.delete(key);
      setPending(new Set(inFlight.current));
    }
  };

  const clearDraft = () => {
    setDraft(null);
    setError('');
    sectionRef.current?.focus();
  };
  const beginEditing = (source?: DayChallenge) => {
    if (readOnly) return;
    setDraft({ source, text: { title: source?.title ?? '', notes: source?.notes ?? '' } });
    setError('');
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft || readOnly) return;
    setError('');
    if (await run('draft', () => draft.source ? actions.edit(draft.source, draft.text) : actions.add(todayId, draft.text), setError)) clearDraft();
  };
  const reuse = async (challenge: DayChallenge) => {
    if (readOnly) return;
    setReusing(challenge.id);
    if (await run('reuse', () => actions.add(todayId, challenge), () => toast.error('Could not reuse this challenge. Please retry.'))) {
      setHistory(false);
      setFeedback('Challenge added to today.');
    }
    setReusing(undefined);
  };
  const handleReopen = async () => {
    if (!onReopenDay || reopening) return;
    setReopening(true);
    try {
      await onReopenDay();
    } finally {
      setReopening(false);
    }
  };

  return <Sheet open={open} onOpenChange={nextOpen => {
    if (!nextOpen && pending.has('draft')) return;
    onOpenChange(nextOpen);
  }}>
    <SheetContent data-keyboard-primary-overlay side="right" onCloseAutoFocus={event => { event.preventDefault(); returnFocus(); }}
      className="flex w-full flex-col gap-0 overflow-hidden p-0 shadow-sm sm:max-w-md">
      <header className="shrink-0 space-y-3 border-b border-border/70 px-5 pb-4 pt-5 sm:px-6">
        <div className="flex items-center gap-3 pr-6">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Flag className="size-5" aria-hidden="true" /></span>
          <div>
            <SheetTitle>{readOnly ? 'Closed Day Challenges' : 'Today’s Challenges'}</SheetTitle>
            <SheetDescription>
              <time dateTime={todayId}>{formatTaskDate(todayId, true)}</time>
              {readOnly ? ' · Read-only ended day' : outcomesLocked ? ' · Pre-day planning' : ''}
            </SheetDescription>
          </div>
        </div>
        <Button type="button" variant="ghost" size="sm" aria-pressed={history} onClick={() => setHistory(value => !value)} className="-ml-2">
          {history ? <ArrowLeft aria-hidden="true" /> : <History aria-hidden="true" />}{history ? (readOnly ? 'Back to ended day' : 'Back to today') : 'Past challenges'}
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 sm:px-6">
        {history ? <div className="ui-tab-content" data-state="active" key="history">
          <ChallengeHistory todayId={todayId} onReuse={challenge => { void reuse(challenge); }} reusing={reusing} active={open} readOnly={readOnly} />
        </div> : <div className="ui-tab-content space-y-3" data-state="active" key="today">
          {readOnly && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/[0.06] px-3.5 py-2.5 text-xs">
              <span className="text-foreground/90">This day is closed — challenges and outcomes are read-only.</span>
              {onReopenDay && (
                <Button type="button" size="sm" variant="outline" disabled={reopening} onClick={() => void handleReopen()}>
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  {reopening ? 'Reopening…' : 'Reopen Day'}
                </Button>
              )}
            </div>
          )}
          {!readOnly && outcomesLocked && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs">
              <span className="text-foreground/90">Pre-day planning: add or adjust challenges now. Outcome tracking unlocks after starting your day.</span>
              {onStartDay && (
                <Button type="button" size="sm" variant="outline" onClick={() => { onOpenChange(false); onStartDay(); }}>
                  Start Today
                </Button>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 ref={sectionRef} tabIndex={-1} className="text-sm font-semibold">{readOnly ? formatTaskDate(todayId, true) : 'Today'}{results.challenges.length ? ` · ${results.challenges.length}` : ''}</h3>
            {!readOnly && <Button type="button" ref={addRef} size="sm" disabled={Boolean(draft)} onClick={() => beginEditing()}><Plus aria-hidden="true" />Add challenge</Button>}
          </div>
          <p role="status" className={feedback ? 'text-xs font-medium text-primary' : 'sr-only'}>{feedback}</p>
          {!readOnly && draft && <form onSubmit={submit} className="ui-tab-content space-y-2.5 rounded-xl border border-primary/25 bg-primary/5 p-3" data-state="active">
            <div className="space-y-1">
              <Label htmlFor={titleId}>{draft.source ? 'Edit challenge' : 'What will you challenge yourself to do?'}</Label>
              <Input ref={titleRef} id={titleId} value={draft.text.title} maxLength={CHALLENGE_TITLE_LIMIT} required disabled={pending.has('draft')}
                onChange={event => setDraft({ ...draft, text: { ...draft.text, title: event.target.value } })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={notesId}>Notes <span className="text-muted-foreground">(optional)</span></Label>
              <Textarea id={notesId} value={draft.text.notes} rows={3} maxLength={CHALLENGE_NOTES_LIMIT} disabled={pending.has('draft')}
                onChange={event => setDraft({ ...draft, text: { ...draft.text, notes: event.target.value } })} />
            </div>
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" disabled={pending.has('draft')} onClick={clearDraft}>Cancel</Button>
              <Button type="submit" size="sm" disabled={!draft.text.title.trim() || pending.has('draft')}>{pending.has('draft') ? 'Saving…' : draft.source ? 'Save changes' : 'Add challenge'}</Button>
            </div>
          </form>}
          <ChallengeLoadState results={results} />
          {!draft && !results.loading && !results.error && !results.challenges.length && <p className="rounded-xl border border-dashed border-border/75 px-4 py-5 text-sm text-muted-foreground">{readOnly ? 'No challenges were recorded on this closed day.' : 'Give yourself a specific challenge, such as keeping the first study block phone-free.'}</p>}
          <ul className="space-y-2.5" data-keyboard-primary tabIndex={-1} aria-label="Today’s challenge list">
            {results.challenges.map(challenge => {
              const busy = pending.has(challenge.id);
              const update = (action: () => Promise<void>) =>
                run(challenge.id, action, () => toast.error('Could not change this challenge. Please retry.'));
              return <li key={challenge.id} className="space-y-2.5 rounded-xl border border-border/65 bg-muted/20 px-3 py-3">
                <div className="flex flex-wrap items-start justify-between gap-1.5">
                  <h4 className="min-w-0 flex-1 break-words text-sm font-semibold leading-snug">{challenge.title}</h4>
                  <ChallengeOutcome status={challenge.status} />
                </div>
                {challenge.notes && <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">{challenge.notes}</p>}
                {!readOnly && (
                  <>
                    <div className="space-y-1">
                      <ChallengeOutcomeControls
                        title={challenge.title}
                        status={challenge.status}
                        busy={busy}
                        disabled={outcomesLocked}
                        disabledReason="Start your day first to mark challenge outcomes"
                        onChange={status => update(() => actions.setStatus(challenge.id, status))}
                      />
                      {outcomesLocked && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300">
                          Start your day first to mark challenge outcomes.
                        </p>
                      )}
                    </div>
                    <ChallengeDateActions challenge={challenge} isToday busy={busy || draft?.source?.id === challenge.id}
                      onKeep={() => setFeedback(`Kept “${challenge.title}” for today.`)}
                      onMove={dateId => {
                        setFeedback('');
                        void run(challenge.id, () => actions.reschedule(challenge, dateId), message => toast.error(message))
                          .then(saved => {
                            if (!saved) return;
                            setFeedback(`Challenge scheduled for ${formatTaskDate(dateId)}.`);
                            if (challenge.status === 'open') addRef.current?.focus();
                          });
                      }} />
                    <div className="flex flex-wrap gap-1 border-t border-border/55 pt-1.5">
                      <Button type="button" size="sm" variant="ghost" aria-pressed={challenge.pinned} disabled={busy}
                        onClick={() => update(() => actions.pin(challenge.id, !challenge.pinned))}>
                        <Pin aria-hidden="true" className={cn(challenge.pinned && 'fill-current text-primary')} />{challenge.pinned ? 'Unpin' : 'Pin to Today'}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" disabled={busy || Boolean(draft)} onClick={() => beginEditing(challenge)} data-keyboard-item={challenge.id} aria-label={`Edit ${challenge.title}`}>
                        <Pencil aria-hidden="true" />Edit
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button type="button" size="sm" variant="ghost" disabled={busy || draft?.source?.id === challenge.id} aria-label={`Delete ${challenge.title}`}>
                            <Trash2 aria-hidden="true" />Delete
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent className="w-[calc(100%_-_2rem)]">
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete this challenge?</AlertDialogTitle>
                            <AlertDialogDescription className="break-words">“{challenge.title}” will be removed from Today and challenge history.</AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction onClick={() => {
                              void run(challenge.id, () => actions.remove(challenge.id), () => toast.error('Could not delete this challenge. Please retry.'))
                                .then(removed => { if (removed) addRef.current?.focus(); });
                            }}>Delete challenge</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </>
                )}
              </li>;
            })}
          </ul>
        </div>}
      </div>
    </SheetContent>
  </Sheet>;
}
