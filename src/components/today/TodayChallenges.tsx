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
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
    className="app-panel group flex w-full min-w-0 items-center gap-2.5 p-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-3 sm:p-4">
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary sm:size-9 sm:rounded-xl">
      <Flag className="size-3.5 sm:size-4" aria-hidden="true" />
    </span>
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 sm:gap-x-2">
        <span className="text-[13px] font-semibold text-foreground sm:text-sm">Today’s Challenges</span>
        {statusHint && <span className="text-[11px] font-medium text-muted-foreground">· {statusHint}</span>}
      </span>
      <span className="block text-[11px] text-muted-foreground sm:mt-0.5 sm:text-xs">{subtitle ?? (count ? `${completed} of ${count} won` : 'Set a challenge for today')}</span>
    </span>
    <ChevronRight className="ui-chevron size-4 shrink-0 text-muted-foreground group-hover:translate-x-0.5" aria-hidden="true" />
  </button>;
}

// Match the soft glassy flat wash used on task priority rows (e.g. P2 Med yellow)
// instead of heavy radial or diagonal gradients.
const challengeSurface = {
  open: {
    Icon: Flag,
    card: 'border-[hsl(38_85%_50%/0.38)] bg-[hsl(38_85%_50%/0.055)]',
    iconBox: 'bg-[hsl(38_85%_50%/0.12)] text-amber-800 dark:text-amber-300',
    tone: 'text-amber-800 dark:text-amber-300',
  },
  met: {
    Icon: Check,
    card: 'border-[hsl(152_60%_42%/0.38)] bg-[hsl(152_60%_42%/0.06)]',
    iconBox: 'bg-[hsl(152_60%_42%/0.12)] text-emerald-800 dark:text-emerald-300',
    tone: 'text-emerald-800 dark:text-emerald-300',
  },
  unmet: {
    Icon: X,
    card: 'border-[hsl(350_75%_52%/0.38)] bg-[hsl(350_75%_52%/0.06)]',
    iconBox: 'bg-[hsl(350_75%_52%/0.12)] text-rose-800 dark:text-rose-300',
    tone: 'text-rose-800 dark:text-rose-300',
  },
} satisfies Record<ChallengeStatus, { Icon: typeof Flag; card: string; iconBox: string; tone: string }>;

export function PinnedChallenges({ challenges }: { challenges: DayChallenge[] }) {
  const pinned = challenges.filter(challenge => challenge.pinned);
  const headingId = useId();
  return <CssCollapse open={pinned.length > 0}>
    {pinned.length > 0 && <section key="pinned-challenges" aria-labelledby={headingId}>
      <div className="app-panel p-2.5 sm:p-3.5">
        <h2 id={headingId} className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-foreground sm:mb-2 sm:text-xs">
          <Pin aria-hidden="true" className="size-3 text-primary sm:size-3.5" />Pinned challenges
        </h2>
        <ul className={cn('grid gap-1.5 sm:gap-2', pinned.length > 1 && 'sm:grid-cols-2')}>
          {pinned.map(challenge => {
            const { Icon, card, iconBox, tone } = challengeSurface[challenge.status];
            return <li key={challenge.id} className={cn(
              'flex min-w-0 items-start gap-2 rounded-lg border px-2.5 py-2 transition-colors motion-reduce:transition-none sm:gap-2.5 sm:rounded-xl sm:px-3 sm:py-2.5',
              card,
            )}>
              <span className={cn('grid size-6 shrink-0 place-items-center rounded-md sm:size-7 sm:rounded-lg', iconBox)}>
                <Icon className="size-3 sm:size-3.5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <p className="min-w-0 break-words text-[13px] font-semibold leading-snug text-foreground sm:text-sm">{challenge.title}</p>
                  <span className={cn('shrink-0 text-[10.5px] font-medium sm:text-[11px]', tone)}>{CHALLENGE_STATUS_LABELS[challenge.status]}</span>
                </div>
                {challenge.notes && <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap break-words text-[11.5px] leading-snug text-muted-foreground sm:mt-1 sm:text-xs sm:leading-relaxed">{challenge.notes}</p>}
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
    <p role="status" className="text-xs text-muted-foreground">Could not load challenges.</p>
    <Button type="button" variant="outline" size="sm" onClick={results.reload}>Retry</Button>
  </div>;
  if (results.loading) return <p role="status" className="py-2 text-xs text-muted-foreground">Loading challenges…</p>;
  return <>
    {results.pendingChanges > 0 && <p role="status" className="py-1.5 text-[11px] text-muted-foreground">Challenge moves are saved on this device, awaiting confirmation.</p>}
    {results.queuedChangeErrors.map(message => <p role="alert" key={message} className="py-1.5 text-[11px] text-destructive">{message} Review queued changes in Sync status.</p>)}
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

  return <div className="space-y-2.5">
    <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/50 px-1.5 py-1">
      <Button type="button" size="icon" variant="ghost" className="size-8" aria-label="Previous month" onClick={() => setSelectedMonth(toLocalDateId(subMonths(month, 1)).slice(0, 7))} disabled={month.getFullYear() <= 100 && month.getMonth() === 0}>
        <ChevronLeft className="size-4" aria-hidden="true" />
      </Button>
      <h3 aria-live="polite" className="text-xs font-semibold sm:text-sm">{format(month, 'MMMM yyyy')}</h3>
      <Button type="button" size="icon" variant="ghost" className="size-8" aria-label="Next month" disabled={monthId === currentMonth} onClick={() => setSelectedMonth(toLocalDateId(addMonths(month, 1)).slice(0, 7))}>
        <ChevronRight className="size-4" aria-hidden="true" />
      </Button>
    </div>
    <ChallengeLoadState results={results} />
    {!results.loading && !results.error && !buckets.size && <p className="py-4 text-center text-xs text-muted-foreground">No challenges recorded for this month.</p>}
    {[...buckets].map(([dateId, challenges]) => <section key={dateId} className="space-y-1.5">
      <h4 className="px-0.5 text-[11px] font-semibold text-muted-foreground"><time dateTime={dateId}>{formatTaskDate(dateId)}</time></h4>
      <ul className="space-y-1.5">
        {challenges.map(challenge => {
          const { card } = challengeSurface[challenge.status];
          return <li key={challenge.id} className={cn('space-y-1.5 rounded-xl border px-2.5 py-2 sm:px-3 sm:py-2.5', card)}>
            <div className="flex flex-wrap items-start justify-between gap-1.5 sm:gap-2">
              <p className="min-w-0 flex-1 break-words text-[12.5px] font-semibold leading-snug sm:text-sm">{challenge.title}</p>
              <ChallengeOutcome status={challenge.status} />
            </div>
            {challenge.notes && <p className="whitespace-pre-wrap break-words text-[11px] leading-snug text-muted-foreground sm:text-xs sm:leading-relaxed">{challenge.notes}</p>}
            {!readOnly && (
              <div className="pt-0.5">
                <Button type="button" size="sm" variant="outline" className="h-7 gap-1 bg-background/60 px-2 text-[10.5px] sm:px-2.5 sm:text-[11px]" disabled={Boolean(reusing)} onClick={() => onReuse(challenge)} aria-label={`Use ${challenge.title} today`}>
                  <RotateCcw className="size-3" aria-hidden="true" />{reusing === challenge.id ? 'Adding…' : 'Use today'}
                </Button>
              </div>
            )}
          </li>;
        })}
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

  const metCount = results.challenges.filter(item => item.status === 'met').length;
  const openCount = results.challenges.filter(item => item.status === 'open').length;
  const summaryParts: string[] = [];
  if (results.challenges.length > 0) {
    if (openCount > 0) summaryParts.push(`${openCount} open`);
    if (metCount > 0) summaryParts.push(`${metCount} won`);
    if (openCount === 0 && metCount === 0) summaryParts.push(`${results.challenges.length} saved`);
  }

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
    setHistory(false);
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

  return <Dialog open={open} onOpenChange={nextOpen => {
    if (!nextOpen && pending.has('draft')) return;
    onOpenChange(nextOpen);
  }}>
    <DialogContent
      data-keyboard-primary-overlay
      onCloseAutoFocus={event => { event.preventDefault(); returnFocus(); }}
      className={cn(
        'flex max-h-[84dvh] w-[calc(100%-1.5rem)] max-w-lg flex-col gap-0 overflow-hidden rounded-2xl border border-border/75 p-0 shadow-xl',
        // Anchor near bottom on phones so it feels native and reachable, centered on larger screens.
        'max-sm:bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:top-auto max-sm:translate-y-0',
      )}
    >
      <header className="shrink-0 space-y-2 border-b border-border/60 bg-card/65 px-3 pb-2.5 pt-3 sm:space-y-2.5 sm:px-5 sm:pb-3 sm:pt-4">
        <div className="flex items-center gap-2 pr-7 sm:gap-2.5 sm:pr-8">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-[hsl(38_85%_50%/0.35)] bg-[hsl(38_85%_50%/0.1)] text-amber-800 dark:text-amber-300 sm:size-8 sm:rounded-xl">
            <Flag className="size-3.5 sm:size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-sm font-semibold leading-tight sm:text-base">
              {readOnly ? 'Closed Day Challenges' : 'Today’s Challenges'}
            </DialogTitle>
            <DialogDescription className="text-[11px] leading-tight sm:truncate sm:text-xs">
              <time dateTime={todayId}>{formatTaskDate(todayId)}</time>
              {summaryParts.length > 0 ? ` · ${summaryParts.join(' · ')}` : ''}
              {readOnly ? ' · Read-only' : outcomesLocked ? ' · Planning' : ''}
            </DialogDescription>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={history}
            onClick={() => setHistory(value => !value)}
            className="-ml-1 h-7 gap-1 rounded-lg px-2 text-[11px] font-medium sm:-ml-1.5 sm:h-8 sm:gap-1.5 sm:px-2.5 sm:text-xs"
          >
            {history ? <ArrowLeft className="size-3 sm:size-3.5" aria-hidden="true" /> : <History className="size-3 sm:size-3.5" aria-hidden="true" />}
            {history ? (readOnly ? 'Back to ended day' : 'Back to today') : 'Past challenges'}
          </Button>
          {!readOnly && !history && (
            <Button type="button" ref={addRef} size="sm" className="h-7 gap-1 rounded-lg px-2.5 text-[11px] sm:h-8 sm:px-3 sm:text-xs" disabled={Boolean(draft)} onClick={() => beginEditing()}>
              <Plus className="size-3 sm:size-3.5" aria-hidden="true" />Add
            </Button>
          )}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2.5 sm:px-5 sm:py-4">
        {history ? <div className="ui-tab-content" data-state="active" key="history">
          <ChallengeHistory todayId={todayId} onReuse={challenge => { void reuse(challenge); }} reusing={reusing} active={open} readOnly={readOnly} />
        </div> : <div className="ui-tab-content space-y-2.5" data-state="active" key="today">
          <h3 ref={sectionRef} tabIndex={-1} className="sr-only">{readOnly ? formatTaskDate(todayId, true) : 'Today’s challenges'}</h3>
          {readOnly && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/[0.06] px-3 py-2 text-xs">
              <span className="text-foreground/90">Closed day — read-only.</span>
              {onReopenDay && (
                <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2.5 text-xs" disabled={reopening} onClick={() => void handleReopen()}>
                  <RotateCcw className="size-3" aria-hidden="true" />
                  {reopening ? 'Reopening…' : 'Reopen Day'}
                </Button>
              )}
            </div>
          )}
          {!readOnly && outcomesLocked && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[hsl(38_85%_50%/0.35)] bg-[hsl(38_85%_50%/0.06)] px-3 py-2 text-xs">
              <span className="text-foreground/90">Plan now — outcomes unlock after you start your day.</span>
              {onStartDay && (
                <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => { onOpenChange(false); onStartDay(); }}>
                  Start Today
                </Button>
              )}
            </div>
          )}
          <p role="status" className={feedback ? 'text-xs font-medium text-primary' : 'sr-only'}>{feedback}</p>
          {!readOnly && draft && <form onSubmit={submit} className="ui-tab-content space-y-2.5 rounded-xl border border-[hsl(38_85%_50%/0.38)] bg-[hsl(38_85%_50%/0.055)] p-3" data-state="active">
            <div className="space-y-1">
              <Label htmlFor={titleId} className="text-xs font-medium">{draft.source ? 'Edit challenge' : 'Challenge'}</Label>
              <Input ref={titleRef} id={titleId} value={draft.text.title} maxLength={CHALLENGE_TITLE_LIMIT} required disabled={pending.has('draft')}
                placeholder="Keep the first focus block phone-free"
                className="h-9 bg-background/75 text-sm"
                onChange={event => setDraft({ ...draft, text: { ...draft.text, title: event.target.value } })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={notesId} className="text-xs font-medium">Notes <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Textarea id={notesId} value={draft.text.notes} rows={2} maxLength={CHALLENGE_NOTES_LIMIT} disabled={pending.has('draft')}
                placeholder="Trigger, rule, or fallback plan"
                className="min-h-[60px] resize-y bg-background/75 text-xs"
                onChange={event => setDraft({ ...draft, text: { ...draft.text, notes: event.target.value } })} />
            </div>
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            <div className="flex items-center justify-end gap-1.5">
              <Button type="button" size="sm" variant="ghost" className="h-8 px-2.5 text-xs" disabled={pending.has('draft')} onClick={clearDraft}>Cancel</Button>
              <Button type="submit" size="sm" className="h-8 px-3 text-xs" disabled={!draft.text.title.trim() || pending.has('draft')}>{pending.has('draft') ? 'Saving…' : draft.source ? 'Save' : 'Add challenge'}</Button>
            </div>
          </form>}
          <ChallengeLoadState results={results} />
          {!draft && !results.loading && !results.error && !results.challenges.length && (
            <p className="rounded-xl border border-dashed border-border/75 px-3.5 py-4 text-center text-xs text-muted-foreground">
              {readOnly ? 'No challenges recorded on this closed day.' : 'No challenges yet. Add a clear target or rule for today.'}
            </p>
          )}
          <ul className="space-y-2" data-keyboard-primary tabIndex={-1} aria-label="Today’s challenge list">
            {results.challenges.map(challenge => {
              const busy = pending.has(challenge.id);
              const { card } = challengeSurface[challenge.status];
              const update = (action: () => Promise<void>) =>
                run(challenge.id, action, () => toast.error('Could not change this challenge. Please retry.'));
              return <li key={challenge.id} className={cn('space-y-1.5 rounded-xl border px-2.5 py-2 transition-colors motion-reduce:transition-none sm:space-y-2 sm:px-3 sm:py-2.5', card)}>
                <div className="flex items-start justify-between gap-1.5 sm:gap-2">
                  <div className="min-w-0 flex-1">
                    <h4 className="break-words text-[12.5px] font-semibold leading-snug text-foreground sm:text-sm">{challenge.title}</h4>
                    {challenge.notes && <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-snug text-muted-foreground sm:text-xs sm:leading-relaxed">{challenge.notes}</p>}
                  </div>
                  {readOnly ? (
                    <ChallengeOutcome status={challenge.status} />
                  ) : (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className={cn('size-7 rounded-lg', challenge.pinned ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}
                        aria-pressed={challenge.pinned}
                        aria-label={challenge.pinned ? `Unpin ${challenge.title}` : `Pin ${challenge.title} to Today`}
                        title={challenge.pinned ? 'Unpin from Today' : 'Pin to Today'}
                        disabled={busy}
                        onClick={() => update(() => actions.pin(challenge.id, !challenge.pinned))}
                      >
                        <Pin aria-hidden="true" className={cn('size-3.5', challenge.pinned && 'fill-current')} />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7 rounded-lg text-muted-foreground hover:text-foreground"
                        disabled={busy || Boolean(draft)}
                        onClick={() => beginEditing(challenge)}
                        data-keyboard-item={challenge.id}
                        aria-label={`Edit ${challenge.title}`}
                        title="Edit"
                      >
                        <Pencil aria-hidden="true" className="size-3.5" />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-7 rounded-lg text-muted-foreground hover:text-destructive"
                            disabled={busy || draft?.source?.id === challenge.id}
                            aria-label={`Delete ${challenge.title}`}
                            title="Delete"
                          >
                            <Trash2 aria-hidden="true" className="size-3.5" />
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
                  )}
                </div>
                {!readOnly && (
                  <div className="flex flex-wrap items-start justify-between gap-1.5 border-t border-border/40 pt-1.5 sm:gap-2 sm:pt-2">
                    <ChallengeOutcomeControls
                      compact
                      title={challenge.title}
                      status={challenge.status}
                      busy={busy}
                      disabled={outcomesLocked}
                      disabledReason="Start your day first to mark challenge outcomes"
                      onChange={status => update(() => actions.setStatus(challenge.id, status))}
                    />
                    <ChallengeDateActions
                      compact
                      challenge={challenge}
                      isToday
                      busy={busy || draft?.source?.id === challenge.id}
                      onKeep={() => setFeedback(`Kept “${challenge.title}” for today.`)}
                      onMove={dateId => {
                        setFeedback('');
                        void run(challenge.id, () => actions.reschedule(challenge, dateId), message => toast.error(message))
                          .then(saved => {
                            if (!saved) return;
                            setFeedback(`Challenge scheduled for ${formatTaskDate(dateId)}.`);
                            if (challenge.status === 'open') addRef.current?.focus();
                          });
                      }}
                    />
                  </div>
                )}
              </li>;
            })}
          </ul>
        </div>}
      </div>
    </DialogContent>
  </Dialog>;
}
