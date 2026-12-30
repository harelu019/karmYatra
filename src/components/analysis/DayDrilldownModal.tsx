import { JournalPrompts } from '@/components/JournalPrompts';
import { DayRating } from '@/components/DayRating';
import { JournalRecoveryToolbar } from '@/components/journal/JournalRecoveryToolbar';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/context/SettingsContext';
import {
  appendJournalSnapshot,
  createJournalUndoHistory,
  evaluateClearGuard,
  hasMeaningfulJournalData,
  loadJournalSnapshots,
  pushJournalUndoState,
  reflectionHasMeaningfulContent,
  saveJournalSnapshots,
  stepJournalRedo,
  stepJournalUndo,
  type JournalRevisionState,
  type JournalSnapshot,
  type JournalUndoHistory,
} from '@/lib/journalSafety';
import { journalForEntry, journalPatch, journalRatingScale, type JournalContent } from '@/utils/journalMethods';
import { totalChillSeconds } from '@/utils/chillTime';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useExitRetainedValue } from '@/components/ui/use-exit-retained-value';
import { format, parseISO } from 'date-fns';
import {
  AlertCircle,
  CalendarRange,
  CheckCircle2,
  Clock,
  Coffee,
  Flame,
  ListChecks,
  MessageSquareText,
  PencilLine,
  RotateCcw,
  Save,
  Star,
  Sunrise,
  X,
} from 'lucide-react';
import { Link } from 'wouter';
import { useActivityDay } from '@/hooks/useActivityDay';
import { useCategories } from '@/hooks/useCategories';
import { useChillSessions } from '@/hooks/useChillSessions';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useDayChallenges } from '@/hooks/useDayChallenges';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { useHistoricalDayActivity } from '@/hooks/useHistoricalDayActivity';
import { useHabits } from '@/hooks/useHabits';
import { useReflections, type ReflectionEntry } from '@/hooks/useReflections';
import { useTasks } from '@/hooks/useTasks';
import { toast } from '@/lib/toast';
import { calendarDayBounds, calendarFocusBlocks } from '@/utils/calendarFocusBlocks';
import { formatVarianceLabel } from '@/utils/dayScheduleTiming';
import { formatDurationSeconds } from '@/utils/focusTime';
import { getHistoricalHabitsForDateWithMeta } from '@/utils/habitLibrary';
import { CHALLENGE_STATUS_LABELS } from '@/utils/dayChallenges';

interface DayDrilldownModalProps {
  dateId: string | null;
  onClose: () => void;
  readOnly?: boolean;
  onReopenDay?: () => Promise<void> | void;
}

function formatClockRange(fromMs: number, toMs: number): string {
  return `${format(new Date(fromMs), 'HH:mm')}–${format(new Date(toMs), 'HH:mm')}`;
}

function formatIsoClock(iso?: string): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return format(new Date(ms), 'HH:mm');
}

export function DayDrilldownModal({ dateId, onClose, readOnly = false, onReopenDay }: DayDrilldownModalProps) {
  const renderedDate = useExitRetainedValue(dateId);
  return renderedDate && <DayDrilldownDialog dateId={renderedDate} open={Boolean(dateId)} onClose={onClose} readOnly={readOnly} onReopenDay={onReopenDay} />;
}

function DayDrilldownDialog({ dateId, open, onClose, readOnly = false, onReopenDay }: {
  dateId: string;
  open: boolean;
  onClose: () => void;
  readOnly?: boolean;
  onReopenDay?: () => Promise<void> | void;
}) {
  const opener = useRef<HTMLElement | null>(null);
  const { boundaryHour, todayId: clockTodayId } = useActivityDay();
  const { reflections, saveReflection } = useReflections();
  const { sessions: recentFocusSessions } = useFocusSessions();
  const { sessions: chillSessions } = useChillSessions();
  const { allTasks, trashedTasks } = useTasks();
  const historicalDay = useHistoricalDayActivity(dateId, open, boundaryHour);
  const { savedHabits, allHabitRecords, segments: daySegments, allDayHabits, historyLogs } = useHabits(dateId);
  const { dayRecords, activeDayId } = useDayCycle();
  const todayId = activeDayId ?? clockTodayId;
  const challengeResults = useDayChallenges(dateId, dateId, open);
  const { categories } = useCategories();

  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const { settings } = useSettings();
  const [editing, setEditing] = useState(false);
  const [draftContent, setDraftContent] = useState<JournalContent>(() => journalForEntry());
  const [draftRating, setDraftRating] = useState(0);
  const [savingReflection, setSavingReflection] = useState(false);
  const [savingFavorite, setSavingFavorite] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [undoHistory, setUndoHistory] = useState<JournalUndoHistory>(createJournalUndoHistory);
  const [snapshots, setSnapshots] = useState<JournalSnapshot[]>([]);
  const [clearGuardPending, setClearGuardPending] = useState(false);
  const [clearConfirmed, setClearConfirmed] = useState(false);

  const dayRecord = useMemo(
    () => (dateId ? dayRecords.find((r) => r.dateId === dateId) ?? historicalDay.dayRecord : historicalDay.dayRecord),
    [dayRecords, dateId, historicalDay.dayRecord],
  );

  const reflection = useMemo(
    () => (dateId ? reflections.find((r) => r.date === dateId) ?? historicalDay.reflection : historicalDay.reflection),
    [reflections, dateId, historicalDay.reflection],
  );

  const focusSessions = useMemo(() => {
    const byId = new Map(historicalDay.focusSessions.map((session) => [session.id, session]));
    for (const session of recentFocusSessions) byId.set(session.id, session);
    return [...byId.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  }, [historicalDay.focusSessions, recentFocusSessions]);

  useEffect(() => {
    setEditing(false);
    const initialContent = journalForEntry(reflection, settings.journalMethod);
    const initialRating = reflection?.rating ?? 0;
    setDraftContent(initialContent);
    setDraftRating(initialRating);
    setUndoHistory(createJournalUndoHistory());
    setClearGuardPending(false);
    setClearConfirmed(false);
    if (uid && dateId) {
      const existingSnaps = loadJournalSnapshots(uid, dateId);
      const seeded = hasMeaningfulJournalData(initialContent, initialRating)
        ? appendJournalSnapshot(existingSnaps, { content: initialContent, rating: initialRating, reason: 'autosave' })
        : existingSnaps;
      if (seeded !== existingSnaps) saveJournalSnapshots(uid, dateId, seeded);
      setSnapshots(seeded);
    } else {
      setSnapshots([]);
    }
  }, [uid, dateId, reflection, settings.journalMethod]);

  const timelineBlocks = useMemo(() => {
    if (!dateId) return [];
    return calendarFocusBlocks(focusSessions, dateId, chillSessions, null, Date.now(), settings.minSessionDurationSeconds, boundaryHour).sort((a, b) => a.from - b.from);
  }, [dateId, focusSessions, chillSessions, settings.minSessionDurationSeconds, boundaryHour]);

  const focusTotalSec = useMemo(
    () =>
      timelineBlocks
        .filter((b) => b.kind === 'focus')
        .reduce((acc, b) => acc + Math.max(0, Math.round((b.to - b.from) / 1000)), 0),
    [timelineBlocks],
  );

  const chillTotalSec = useMemo(
    () => dateId ? totalChillSeconds(chillSessions, ...calendarDayBounds(dateId, boundaryHour)) : 0,
    [chillSessions, dateId, boundaryHour],
  );

  const dayTasks = useMemo(() => {
    if (!dateId) return [];
    const seen = new Set<string>();
    const combined = [...historicalDay.tasks, ...allTasks, ...trashedTasks].filter((t) => {
      if (t.isInbox || seen.has(t.id)) return false;
      const isOnDate = t.dateId === dateId;
      const movedFromDate =
        t.dateId !== dateId &&
        (t.originalDateId === dateId || Boolean(t.moveHistory?.some((m) => m.from === dateId)));
      if (!isOnDate && !movedFromDate) return false;
      seen.add(t.id);
      return true;
    });
    return combined
      .map((task) => ({
        task,
        movedAway: task.dateId !== dateId,
        moveTo: task.dateId !== dateId ? task.dateId : undefined,
      }))
      .sort((a, b) => Number(a.movedAway) - Number(b.movedAway) || Number(Boolean(a.task.deletedAt)) - Number(Boolean(b.task.deletedAt)));
  }, [historicalDay.tasks, allTasks, trashedTasks, dateId]);

  const dayHabits = useMemo(() => {
    if (!dateId) return [];
    const placements = [...allDayHabits, ...daySegments.flatMap((s) => s.habits)];
    return getHistoricalHabitsForDateWithMeta(savedHabits, placements, allHabitRecords, historyLogs, dateId, todayId).map((meta) => {
      const log = historyLogs[meta.habit.id]?.[dateId];
      return {
        id: meta.habit.id,
        name: meta.habit.name,
        status: log?.status ?? 'pending',
        lifecycleStatus: meta.lifecycleStatus,
        isSystem: meta.isSystem,
      };
    });
  }, [savedHabits, allDayHabits, daySegments, allHabitRecords, historyLogs, dateId, todayId]);

  const plannedBlocks = useMemo(
    () =>
      daySegments
        .filter((seg) => !seg.isDefaultSleep)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [daySegments],
  );

  const distractions = useMemo(() => {
    if (!dateId) return [];
    const items: string[] = [];
    timelineBlocks.forEach((b) => {
      if (b.kind === 'focus' && b.session?.distractions?.length) {
        b.session.distractions.forEach((d) => {
          if (d?.trim()) items.push(d.trim());
        });
      }
    });
    return items;
  }, [timelineBlocks, dateId]);

  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const updateDraftState = (nextContent: JournalContent, nextRating: number, confirmed = false) => {
    const prevState: JournalRevisionState = { content: draftContent, rating: draftRating };
    const nextState: JournalRevisionState = { content: nextContent, rating: nextRating };
    if (hasMeaningfulJournalData(prevState.content, prevState.rating) && !hasMeaningfulJournalData(nextContent, nextRating) && uid && dateId) {
      setSnapshots((prev) => {
        const nextSnaps = appendJournalSnapshot(prev, { content: prevState.content, rating: prevState.rating, reason: 'before-clear' });
        if (nextSnaps !== prev) saveJournalSnapshots(uid, dateId, nextSnaps);
        return nextSnaps;
      });
    }
    setUndoHistory((prev) => pushJournalUndoState(prev, prevState, nextState));
    setDraftContent(nextContent);
    setDraftRating(nextRating);
    setClearConfirmed(confirmed);
    const guard = evaluateClearGuard({
      nextContent,
      nextRating,
      hadSavedNonEmptyBaseline: reflectionHasMeaningfulContent(reflection),
      clearConfirmed: confirmed,
    });
    setClearGuardPending(guard.shouldHoldAutoSave);
  };

  async function handleSaveJournal(forceClear = false) {
    if (!dateId) return;
    const guard = evaluateClearGuard({
      nextContent: draftContent,
      nextRating: draftRating,
      hadSavedNonEmptyBaseline: reflectionHasMeaningfulContent(reflection),
      clearConfirmed: forceClear || clearConfirmed,
    });
    if (guard.shouldHoldAutoSave) {
      setClearGuardPending(true);
      toast.warning('Your previous journal entry is protected. Restore it or click Confirm clear to save an empty entry.');
      return;
    }

    if (uid && hasMeaningfulJournalData(draftContent, draftRating)) {
      setSnapshots((prev) => {
        const nextSnaps = appendJournalSnapshot(prev, { content: draftContent, rating: draftRating, reason: 'autosave' });
        if (nextSnaps !== prev) saveJournalSnapshots(uid, dateId, nextSnaps);
        return nextSnaps;
      });
    }

    setSavingReflection(true);
    try {
      const next: ReflectionEntry = {
        date: dateId,
        ...reflection,
        ...journalPatch(draftContent, draftRating),
        createdAt: reflection?.createdAt ?? new Date().toISOString(),
        ...(reflection?.favorite !== undefined ? { favorite: reflection.favorite } : {}),
      };
      await saveReflection(next);
      setEditing(false);
      setClearGuardPending(false);
      setClearConfirmed(false);
      toast.success('Journal entry updated.');
    } catch {
      toast.error('Could not save reflection.');
    } finally {
      setSavingReflection(false);
    }
  }

  async function handleToggleFavorite() {
    if (!reflection) return;
    setSavingFavorite(true);
    try {
      await saveReflection({ ...reflection, favorite: !reflection.favorite });
      toast.success(reflection.favorite ? 'Removed from favourites.' : 'Added to favourites.');
    } catch {
      toast.error('Could not update this favourite.');
    } finally {
      setSavingFavorite(false);
    }
  }

  if (typeof document === 'undefined') return null;

  const formattedDate = dateId
    ? (() => {
        try {
          return format(parseISO(dateId), 'EEEE, MMMM d, yyyy');
        } catch {
          return dateId;
        }
      })()
    : '';

  const currentDayTasks = dayTasks.filter((item) => !item.movedAway && !item.task.deletedAt);
  const movedAwayCount = dayTasks.filter((item) => item.movedAway).length;
  const trashedCount = dayTasks.filter((item) => !item.movedAway && Boolean(item.task.deletedAt)).length;
  const finishedTasks = currentDayTasks.filter((item) => item.task.status === 'finished').length;
  const completedHabits = dayHabits.filter((h) => h.status === 'finished').length;

  const startClock = formatIsoClock(dayRecord?.startedAt);
  const endClock = formatIsoClock(dayRecord?.endedAt);
  const startVariance = formatVarianceLabel(dayRecord?.startVarianceMinutes, dayRecord?.startStatus);
  const endVariance = formatVarianceLabel(dayRecord?.endVarianceMinutes, dayRecord?.endStatus);

  return <Dialog open={open} onOpenChange={next => { if (!next && !savingReflection) onClose(); }}>
    <DialogContent hideClose aria-describedby={undefined}
      overlayClassName="bg-[var(--app-scrim-bg)]"
      onOpenAutoFocus={() => {
        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }}
      onCloseAutoFocus={event => {
        if (opener.current?.isConnected && opener.current !== document.body) {
          event.preventDefault();
          opener.current.focus({ preventScroll: true });
        }
      }}
      className="bottom-0 top-auto flex max-h-[90dvh] max-w-none translate-y-0 flex-col gap-0 overflow-hidden rounded-t-2xl rounded-b-none bg-card p-0 sm:bottom-auto sm:top-1/2 sm:w-[calc(100%-2rem)] sm:max-w-4xl sm:-translate-y-1/2 sm:rounded-2xl">
            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-border/60 px-5 py-4 shrink-0">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                  Day Timeline & Reflection
                </p>
                <DialogTitle className="mt-0.5 truncate text-base font-bold text-foreground sm:text-lg">
                  {formattedDate}
                </DialogTitle>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                  <span>Focus {formatDurationSeconds(focusTotalSec)}</span>
                  <span>·</span>
                  <span>Break {chillTotalSec > 0 && chillTotalSec < 60 ? `${chillTotalSec}s` : formatDurationSeconds(chillTotalSec)}</span>
                  <span>·</span>
                  <span>
                    Tasks {finishedTasks}/{currentDayTasks.length}
                    {movedAwayCount > 0 ? ` (${movedAwayCount} moved)` : ''}
                    {trashedCount > 0 ? ` (${trashedCount} trashed)` : ''}
                  </span>
                  <span>·</span>
                  <span>Habits {completedHabits}/{dayHabits.length}</span>
                  <span>·</span>
                  <span>Challenges {challengeResults.challenges.length}</span>
                  {plannedBlocks.length > 0 && (
                    <>
                      <span>·</span>
                      <span>{plannedBlocks.length} planned {plannedBlocks.length === 1 ? 'block' : 'blocks'}</span>
                    </>
                  )}
                  {reflection?.rating ? (
                    <>
                      <span>·</span>
                      <span className="inline-flex items-center gap-0.5 font-semibold text-amber-500">
                        <Star className="h-3 w-3 fill-amber-500" />
                        {reflection.rating}/{journalRatingScale(reflection)}
                      </span>
                    </>
                  ) : null}
                </div>
                {dayRecord && (startClock || endClock || dayRecord.reopenedAt) && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-muted-foreground">
                    <span className="inline-flex items-center gap-1 text-foreground">
                      <Sunrise className="h-3 w-3 text-amber-500" />
                      {dayRecord.status === 'closed' ? 'Day Closed' : dayRecord.status === 'open' ? 'Open Track' : 'Not Started'}
                    </span>
                    {startClock && (
                      <span>
                        Started <strong className="font-semibold text-foreground">{startClock}</strong>
                        {dayRecord.expectedStartTime ? ` vs ${dayRecord.expectedStartTime}` : ''}
                        {startVariance ? ` (${startVariance})` : ''}
                      </span>
                    )}
                    {endClock && (
                      <span>
                        Closed <strong className="font-semibold text-foreground">{endClock}</strong>
                        {dayRecord.expectedEndTime ? ` vs ${dayRecord.expectedEndTime}` : ''}
                        {endVariance ? ` (${endVariance})` : ''}
                      </span>
                    )}
                    {dayRecord.reopenedAt && (
                      <span className="text-amber-600 dark:text-amber-400">Reopened</span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {readOnly && onReopenDay && (
                  <button
                    type="button"
                    disabled={reopening}
                    onClick={async () => {
                      setReopening(true);
                      try {
                        await onReopenDay();
                        onClose();
                      } finally {
                        setReopening(false);
                      }
                    }}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-background/70 px-3 py-1 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{reopening ? 'Reopening…' : 'Reopen Day'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close day detail"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Side-by-Side Body */}
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 scrollbar-thin">
              {historicalDay.loading && (
                <p role="status" className="mb-3 rounded-lg border border-border/50 bg-muted/25 px-3 py-2 text-[11px] text-muted-foreground">
                  Checking this activity day for older saved records…
                </p>
              )}
              {historicalDay.failedSources.length > 0 && (
                <p role="status" className="mb-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                  Some older records could not be loaded ({historicalDay.failedSources.join(', ')}). Details from the current device cache are still shown where available.
                </p>
              )}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Left Column: Journal Reflection + Habits & Tasks */}
                <div className="flex flex-col gap-4 lg:col-span-6">
                  <section className="rounded-xl border border-border/60 bg-muted/20 p-4">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        <MessageSquareText className="h-3.5 w-3.5 text-primary" />
                        <span>Daily Reflection</span>
                      </h3>
                      <div className="flex items-center gap-1">
                        {!readOnly && reflection && <button type="button" disabled={savingFavorite} onClick={() => void handleToggleFavorite()} aria-pressed={Boolean(reflection.favorite)} aria-label={reflection.favorite ? 'Remove day from favourites' : 'Add day to favourites'} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-amber-600 hover:bg-amber-500/10 disabled:opacity-50 dark:text-amber-300">
                          <Star className={`h-3.5 w-3.5 ${reflection.favorite ? 'fill-current' : ''}`} />
                        </button>}
                        {readOnly ? (
                          <span className="text-[11px] text-muted-foreground">Read-only</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setEditing((v) => !v)}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/10"
                          >
                            <PencilLine className="h-3 w-3" />
                            <span>{editing ? 'Cancel' : reflection ? 'Edit' : 'Write'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {editing && !readOnly ? (
                      <div className="space-y-3" onKeyDown={(event) => {
                        const mod = event.metaKey || event.ctrlKey;
                        if (!mod || event.altKey) return;
                        if (event.key.toLowerCase() === 'z' && !event.shiftKey && undoHistory.past.length > 0) {
                          event.preventDefault();
                          const stepped = stepJournalUndo(undoHistory, { content: draftContent, rating: draftRating });
                          if (stepped) {
                            setUndoHistory(stepped.history);
                            setDraftContent(stepped.state.content);
                            setDraftRating(stepped.state.rating);
                            setClearGuardPending(false);
                          }
                        } else if (((event.key.toLowerCase() === 'z' && event.shiftKey) || event.key.toLowerCase() === 'y') && undoHistory.future.length > 0) {
                          event.preventDefault();
                          const stepped = stepJournalRedo(undoHistory, { content: draftContent, rating: draftRating });
                          if (stepped) {
                            setUndoHistory(stepped.history);
                            setDraftContent(stepped.state.content);
                            setDraftRating(stepped.state.rating);
                          }
                        }
                      }}>
                        <JournalRecoveryToolbar
                          compact
                          canUndo={undoHistory.past.length > 0}
                          canRedo={undoHistory.future.length > 0}
                          snapshots={snapshots}
                          clearGuardPending={clearGuardPending}
                          disabled={savingReflection}
                          onUndo={() => {
                            const stepped = stepJournalUndo(undoHistory, { content: draftContent, rating: draftRating });
                            if (stepped) {
                              setUndoHistory(stepped.history);
                              setDraftContent(stepped.state.content);
                              setDraftRating(stepped.state.rating);
                              setClearGuardPending(false);
                            }
                          }}
                          onRedo={() => {
                            const stepped = stepJournalRedo(undoHistory, { content: draftContent, rating: draftRating });
                            if (stepped) {
                              setUndoHistory(stepped.history);
                              setDraftContent(stepped.state.content);
                              setDraftRating(stepped.state.rating);
                            }
                          }}
                          onRestoreSnapshot={(snapshot) => {
                            updateDraftState({ method: snapshot.method, answers: [...snapshot.answers] }, snapshot.rating);
                            toast.success('Snapshot restored into draft.');
                          }}
                          onRestoreLatest={() => {
                            const stepped = stepJournalUndo(undoHistory, { content: draftContent, rating: draftRating });
                            if (stepped) {
                              setUndoHistory(stepped.history);
                              setDraftContent(stepped.state.content);
                              setDraftRating(stepped.state.rating);
                              setClearGuardPending(false);
                              return;
                            }
                            if (snapshots[0]) {
                              updateDraftState({ method: snapshots[0].method, answers: [...snapshots[0].answers] }, snapshots[0].rating);
                            }
                          }}
                          onConfirmClear={() => {
                            void handleSaveJournal(true);
                          }}
                        />
                        {draftContent.method.stars !== 0 && (
                          <DayRating
                            size="sm"
                            value={draftRating}
                            max={draftContent.method.stars}
                            onChange={(val) => updateDraftState(draftContent, val)}
                          />
                        )}
                        <JournalPrompts content={draftContent} onChange={(next) => updateDraftState(next, draftRating)} />
                        <div className="flex justify-end">
                          <button type="button" disabled={savingReflection} onClick={() => void handleSaveJournal()}
                            className="ui-control inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50">
                            <Save className="h-3.5 w-3.5" />{savingReflection ? 'Saving…' : 'Save reflection'}
                          </button>
                        </div>
                      </div>
                    ) : reflection ? <JournalPrompts content={journalForEntry(reflection)} /> :
                      <p className="text-xs text-muted-foreground">No journal reflection recorded for {dateId}.</p>}

                    {dayRecord?.intentionsForTomorrow?.trim() && (
                      <div className="mt-3 border-t border-border/40 pt-2.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Day Closure Note / Tomorrow&apos;s Intention
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-foreground whitespace-pre-wrap">
                          {dayRecord.intentionsForTomorrow}
                        </p>
                      </div>
                    )}
                  </section>

                  {/* Habits + Tasks summary */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <section className="rounded-xl border border-border/60 bg-muted/15 p-3.5">
                      <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        <Flame className="h-3.5 w-3.5 text-emerald-500" />
                        <span>Habits ({completedHabits}/{dayHabits.length})</span>
                      </h4>
                      {dayHabits.length > 0 ? (
                        <ul className="space-y-1.5 text-xs">
                          {dayHabits.map((h) => (
                            <li key={h.id} className="flex items-start justify-between gap-2">
                              <span
                                className={`min-w-0 truncate ${
                                  h.status === 'finished' ? 'text-foreground' : 'text-muted-foreground'
                                }`}
                              >
                                {h.name}
                                {h.lifecycleStatus !== 'active' && (
                                  <span className="ml-1 font-mono text-[10px] text-muted-foreground/75">
                                    · {h.lifecycleStatus === 'deleted' ? 'Deleted' : 'Archived'}
                                  </span>
                                )}
                              </span>
                              <span
                                className={`shrink-0 font-mono text-[10px] font-semibold uppercase ${
                                  h.status === 'finished'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : h.status === 'skipped'
                                      ? 'text-muted-foreground'
                                      : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {h.status}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">No habits scheduled.</p>
                      )}
                    </section>

                    <section className="rounded-xl border border-border/60 bg-muted/15 p-3.5">
                      <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        <ListChecks className="h-3.5 w-3.5 text-primary" />
                        <span>Tasks ({finishedTasks}/{currentDayTasks.length})</span>
                      </h4>
                      {dayTasks.length > 0 ? (
                        <ul className="space-y-1.5 text-xs">
                          {dayTasks.map(({ task: t, movedAway, moveTo }) => (
                            <li key={t.id} className="flex items-center gap-1.5">
                              <CheckCircle2
                                className={`h-3 w-3 shrink-0 ${
                                  !movedAway && !t.deletedAt && t.status === 'finished'
                                    ? 'text-emerald-500'
                                    : 'text-muted-foreground/40'
                                }`}
                              />
                              <span
                                className={`min-w-0 truncate ${
                                  !movedAway && !t.deletedAt && t.status === 'finished'
                                    ? 'text-muted-foreground line-through'
                                    : movedAway || t.deletedAt
                                      ? 'text-muted-foreground'
                                      : 'text-foreground'
                                }`}
                              >
                                {t.title}
                              </span>
                              <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                                {movedAway
                                  ? `Moved → ${moveTo}${t.rescheduleCount && t.rescheduleCount > 1 ? ` · ${t.rescheduleCount}×` : ''}`
                                  : t.deletedAt
                                    ? 'In Trash'
                                    : t.status === 'finished'
                                      ? 'Done'
                                      : t.status === 'dropped'
                                        ? 'Dropped'
                                        : 'Pending'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">No tasks scheduled.</p>
                      )}
                    </section>
                  </div>

                  <section aria-labelledby="day-challenges-title" className="rounded-xl border border-border/60 bg-muted/15 p-3.5">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h4 id="day-challenges-title" className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                        <span>Daily Challenges ({challengeResults.challenges.length})</span>
                      </h4>
                    </div>
                    {challengeResults.loading ? (
                      <p role="status" className="text-xs text-muted-foreground">Loading challenges…</p>
                    ) : challengeResults.error ? (
                      <p role="status" className="text-xs text-muted-foreground">Challenges could not be loaded for this day.</p>
                    ) : challengeResults.challenges.length ? (
                      <ul className="space-y-2">
                        {challengeResults.challenges.map(challenge => (
                          <li key={challenge.id} className="rounded-lg border border-border/45 bg-card/55 px-3 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="min-w-0 flex-1 break-words text-xs font-medium text-foreground">{challenge.title}</p>
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${challenge.status === 'met' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : challenge.status === 'unmet' ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'}`}>
                                {CHALLENGE_STATUS_LABELS[challenge.status]}
                              </span>
                            </div>
                            {challenge.notes && <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-muted-foreground">{challenge.notes}</p>}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-muted-foreground">No daily Challenges recorded for this activity day.</p>
                    )}
                  </section>
                </div>

                {/* Right Column: Planned Schedule Blocks + Chronological Focus & Chill Timeline */}
                <div className="flex flex-col gap-3 lg:col-span-6">
                  {plannedBlocks.length > 0 && (
                    <section className="rounded-xl border border-border/60 bg-muted/15 p-3.5">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          <CalendarRange className="h-3.5 w-3.5 text-primary" />
                          <span>Planned Day Schedule</span>
                        </h3>
                        <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                          {plannedBlocks.length} {plannedBlocks.length === 1 ? 'block' : 'blocks'}
                        </span>
                      </div>
                      <ul className="divide-y divide-border/40 text-xs">
                        {plannedBlocks.map((seg) => (
                          <li key={seg.id} className="flex items-center justify-between gap-2 py-1.5">
                            <span className="min-w-0 truncate font-medium text-foreground">
                              {seg.name}
                            </span>
                            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                              {seg.startTime}–{seg.endTime}
                              {seg.endsNextDay ? ' (+1d)' : ''}
                              {seg.isLogged ? ' · Logged' : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  <section className="flex-1 rounded-xl border border-border/60 bg-muted/20 p-4">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        <Clock className="h-3.5 w-3.5 text-primary" />
                        <span>Recorded Timeline</span>
                      </h3>
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        Boundary {boundaryHour}:00 · {timelineBlocks.filter((b) => b.kind === 'focus').length} focus blocks
                      </span>
                    </div>

                    {timelineBlocks.length > 0 ? (
                      <div className="divide-y divide-border/40">
                        {timelineBlocks.map((block) => {
                          const durSeconds = Math.max(1, Math.round((block.to - block.from) / 1000));
                          const cat = block.session?.subject
                            ? categoryById.get(block.session.subject)
                            : undefined;
                          const isChill = block.kind === 'chill' || block.kind === 'chill-running';
                          const isBreak = block.kind === 'break';

                          return (
                            <div key={block.id} className="flex items-start justify-between gap-3 py-2 text-xs">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  {isChill ? (
                                    <Coffee className="h-3.5 w-3.5 shrink-0 text-teal-500" />
                                  ) : (
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-full"
                                      style={{
                                        backgroundColor: isBreak
                                          ? 'hsl(var(--muted-foreground))'
                                          : cat?.color ?? 'hsl(var(--primary))',
                                      }}
                                    />
                                  )}
                                  <span
                                    className={`truncate font-medium ${
                                      isBreak ? 'text-muted-foreground' : 'text-foreground'
                                    }`}
                                  >
                                    {block.title}
                                  </span>
                                  {cat && (
                                    <span className="shrink-0 text-[11px] text-muted-foreground">
                                      ({cat.name})
                                    </span>
                                  )}
                                </div>
                                {block.session?.notes && (
                                  <p className="mt-0.5 pl-4 text-[11px] text-muted-foreground line-clamp-2">
                                    {block.session.notes}
                                  </p>
                                )}
                              </div>

                              <div className="shrink-0 text-right font-mono tabular-nums">
                                <p className="text-[11px] text-foreground">
                                  {durSeconds < 60 ? `${durSeconds}s` : formatDurationSeconds(durSeconds)}
                                </p>
                                <p className="text-[10px] text-muted-foreground">
                                  {formatClockRange(block.from, block.to)}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="rounded-lg border border-dashed border-border/60 px-4 py-8 text-center text-xs text-muted-foreground">
                        {historicalDay.failedSources.includes('focusSessions')
                          ? `Focus and break records could not be loaded for ${dateId}.`
                          : `No chronological focus or break blocks recorded on ${dateId}.`}
                      </div>
                    )}

                    {distractions.length > 0 && (
                      <div className="mt-3 border-t border-border/50 pt-3">
                        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                          <AlertCircle className="h-3.5 w-3.5" />
                          <span>Logged Distractions ({distractions.length})</span>
                        </p>
                        <ul className="space-y-1 text-xs text-muted-foreground">
                          {distractions.map((item, idx) => (
                            <li key={idx}>• {item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                </div>
              </div>
            </div>

            {/* Footer links */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-muted/15 px-5 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
              <div className="flex items-center gap-3 text-xs">
                <Link
                  href={`/tasks?date=${dateId}`}
                  onClick={onClose}
                  className="font-semibold text-primary hover:underline"
                >
                  Open in Tasks
                </Link>
                <span className="text-border">·</span>
                <Link
                  href="/flashback"
                  onClick={onClose}
                  className="font-semibold text-muted-foreground hover:text-foreground"
                >
                  Open Flashback
                </Link>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="ui-control rounded-xl bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Close
              </button>
            </div>
    </DialogContent>
  </Dialog>;
}
