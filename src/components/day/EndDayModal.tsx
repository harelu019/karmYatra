// Owns the Day Closure review, including its tracked-time summary and journal draft.

import { useDraftJournal } from '@/hooks/useDraftJournal';
import { JournalPrompts, JournalRatingRow } from '@/components/JournalPrompts';
import { journalPatch, journalRatingOutOfFive } from '@/utils/journalMethods';
import { mergeBreakSessions } from '@/utils/cycleBreaks';
import { useChillSessions } from '@/hooks/useChillSessions';
import { ChillClock } from '@/components/chill/ChillClock';
import { DayReviewItem, DayReviewGrid } from './DayReviewItem';
import { DayReviewHabits } from './DayReviewHabits';
import { DayReviewChallenges } from './DayReviewChallenges';
import { DayReviewGoals, DayReviewPromises } from './DayReviewCommitments';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { shiftTaskDate, formatTaskTime } from '@/utils/taskLists';
import { getOccurrenceDate, getTaskSeriesId } from '@/utils/taskRecurrence';
import { partitionDayReviewSections, type DayReviewSection } from '@/utils/dayReviewSections';
import { TomorrowPrioritiesPicker } from './TomorrowPrioritiesPicker';
import { START_DAY_RECOMMENDED_PRIORITIES, toggleStartDayPriority } from '@/utils/startDayPriorities';
import { Check, ChevronDown, Coffee, Hourglass, Sunrise, Timer, type LucideIcon } from 'lucide-react';
import { KaalchakraExperience } from '@/components/kaalchakra/KaalchakraExperience';
import { KaalchakraDayReview } from '@/context/KaalchakraContext';
import { EveningReviewShell } from './EveningReviewShell';
import { activityDateId } from '@/utils/activityDay';
import React, { useState, useMemo, useRef, useEffect, useLayoutEffect } from "react";
import {
  MoonStar,
  CheckCircle2,
  Clock,
  Sparkles,
  Target,
  X,
  Star,
  BookOpen,
  Calendar,
  AlertTriangle,
  RotateCcw,
  XCircle,
  Sun,
  Flame,
} from "lucide-react";
import { useDayCycle } from "../../hooks/useDayCycle";
import { useTasks } from "../../hooks/useTasks";
import { useFocusSessions } from "../../hooks/useFocusSessions";
import { useFocusTimer } from "../../hooks/useFocusTimer";
import { useCategories } from "../../hooks/useCategories";
import { useReflections, ReflectionEntry } from "../../hooks/useReflections";
import { useHabits } from "../../hooks/useHabits";
import { formatDurationMinutes, formatDurationSeconds } from "../../utils/focusTime";
import { resolveCategoryReference } from "../../utils/categoryResolution";
import { toast } from "@/lib/toast";
import { format, parseISO } from "date-fns";
import { useAuth } from "../../context/AuthContext";
import { localCache } from "../../lib/localCache";
import { fireDayCelebration } from "../../lib/confetti";
import { isDaySaving } from "../../lib/dayClosure";
import { carriesTask, planTaskTriage, restoreTaskTriage, type TaskTriageAction } from '@/lib/dayClosureIntent';
import { buildDayReviewSummary, focusSecondsWithin, getReviewDayBounds } from "../../utils/dayReviewSummary";
import { computeTodayWakingTimelineSummary } from '@/utils/todayDurationTotals';
import { remainingWakingMinutesUntilDayEnd } from '@/utils/dayWindow';
import { computeHistoricalPlanningInsights } from '@/utils/planningFeedback';
import { useWallClock } from '@/hooks/useWallClock';
import { useSettings } from "../../context/SettingsContext";
import { computeDayTimingStatus, formatVarianceLabel } from "@/utils/dayScheduleTiming";
import { doc, onSnapshot } from '@/lib/dataStore';
import { db } from '@/lib/firebase';
import type { DayRecord } from '@/types/dayCycle';
import { blocksDayReview, pausedFocusForDayReview } from '@/utils/dayReviewTimer';
import { journalForReview, reviewJournalSource, restoreReviewDraft, reviewConflicts, resolveReviewConflicts, type ReflectionField, type ReviewDraft, type ReviewReflection } from '@/lib/dayClosureDraft';

interface EndDayModalProps {
  isOpen: boolean;
  onClose: () => void;
  dateId?: string;
}

function TriageButton({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={selected} onClick={onClick}
    className={`inline-flex min-h-8 items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none ${selected ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border/70 bg-card text-muted-foreground hover:text-foreground'}`}>
    {children}
  </button>;
}

// Keep the closure metrics shaped like Today so time and progress are easy to scan.
function DayReviewMetric({ icon: Icon, label, value, detail, tone = 'neutral' }: {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
  tone?: 'neutral' | 'focus' | 'break' | 'success' | 'sky' | 'amber' | 'violet' | 'primary';
}) {
  const tones = {
    neutral: 'border-border/60 bg-card/60',
    focus: 'border-emerald-500/30 bg-emerald-500/[0.045]',
    break: 'border-teal-500/30 bg-teal-500/[0.045]',
    success: 'border-emerald-500/25 bg-emerald-500/[0.035]',
    sky: 'border-sky-500/25 bg-sky-500/[0.035]',
    amber: 'border-amber-500/25 bg-amber-500/[0.035]',
    violet: 'border-violet-500/25 bg-violet-500/[0.035]',
    primary: 'border-primary/25 bg-primary/[0.035]',
  };
  const iconTones = {
    neutral: 'text-muted-foreground', focus: 'text-emerald-600 dark:text-emerald-300',
    break: 'text-teal-700 dark:text-teal-300', success: 'text-emerald-600 dark:text-emerald-300',
    sky: 'text-sky-700 dark:text-sky-300', amber: 'text-amber-700 dark:text-amber-300',
    violet: 'text-violet-700 dark:text-violet-300', primary: 'text-primary',
  };
  return <div className={`day-review-metric min-w-0 rounded-2xl border p-3 ${tones[tone]}`}>
    <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
      <span className="truncate">{label}</span>
      <Icon aria-hidden="true" className={`size-3.5 shrink-0 ${iconTones[tone]}`} />
    </div>
    <p className="mt-1 font-mono text-base font-bold tabular-nums text-foreground sm:text-lg">{value}</p>
    <p className="mt-0.5 truncate text-[10px] tabular-nums text-muted-foreground" title={detail}>{detail}</p>
  </div>;
}

export function EndDayModal({ isOpen, onClose, dateId }: EndDayModalProps) {
  const { user } = useAuth();
  const { openDay, todayId, queueDayReview, dayRecords, pendingReviews, setTopPrioritiesForDate } = useDayCycle();
  const reviewDate = useRef<string | null>(null);
  if (!isOpen) reviewDate.current = null;
  else if (!reviewDate.current || dateId && dateId !== reviewDate.current) reviewDate.current = dateId || openDay?.dateId || todayId;
  const targetDateId = reviewDate.current || dateId || openDay?.dateId || todayId;
  const journalDraft = useDraftJournal(isOpen ? user?.uid ?? '' : '', targetDateId);
  const [targetDay, setTargetDay] = useState<{ dateId: string; record?: DayRecord; loaded: boolean; error?: string }>({ dateId: targetDateId, loaded: false });
  const targetDayRecord = targetDay.dateId === targetDateId ? targetDay.record : dayRecords.find(record => record.dateId === targetDateId);
  const { allTasks, getTasksForDate, setTaskStatus, addTask, loading: tasksLoading, error: tasksError } = useTasks();
  const { sessions, loading: sessionsLoading, error: sessionsError } = useFocusSessions();
  const { activeSession, chill, remoteChill, remoteConflict, pendingFocusRecords, getChill, stopChill, assertPausedTimerForDayReview, releasePausedTimerForDayReview } = useFocusTimer();
  const { sessions: chillSessions, loading: chillLoading, error: chillError } = useChillSessions();
  const { allCategories } = useCategories();
  // The closure dialog is present on Today even when closed, so do not keep its habit listeners alive in the background.
  const { scheduledHabits, savedHabitsLoading, savedHabitsError, historyLogs, loading: habitsLoading, templatesLoading, error: habitsError, updateHistoryState } = useHabits(targetDateId, isOpen);
  const { reflections, isLoaded: reflectionsLoaded, error: reflectionsError } = useReflections();
  const { settings } = useSettings();
  const reviewClock = useWallClock(60_000, isOpen);
  const [reviewStart, reviewEnd] = getReviewDayBounds(targetDateId, settings.dayBoundaryHour);
  const runningChillInReview = [chill, remoteChill].some(session => session && session.startedAt < reviewEnd && Date.now() >= reviewStart);
  const assertTimersForReview = () => {
    const currentChill = getChill() ?? remoteChill;
    if (currentChill && currentChill.startedAt < reviewEnd && Date.now() >= reviewStart) {
      throw new Error('Stop and log Break before closing this day.');
    }
    assertPausedTimerForDayReview(activeSession);
  };
  const pausedFocus = useMemo(() => {
    const record = pausedFocusForDayReview(activeSession, user?.uid ?? '');
    const [start, end] = getReviewDayBounds(targetDateId, settings.dayBoundaryHour);
    return record && focusSecondsWithin(record, start, end) > 0 ? record : undefined;
  }, [activeSession, user?.uid, targetDateId, settings.dayBoundaryHour]);
  const pausedFocusToSave = pausedFocus && !sessions.some(session => session.id === pausedFocus.id && session.durationSeconds >= pausedFocus.durationSeconds) ? pausedFocus : undefined;
  const reviewSessions = useMemo(() => pausedFocusToSave
    ? [...sessions.filter(session => session.id !== pausedFocusToSave.id), pausedFocusToSave]
    : sessions, [sessions, pausedFocusToSave]);
  const wakingTimeline = useMemo(() => isOpen ? computeTodayWakingTimelineSummary({
    sessions: reviewSessions,
    pendingFocusRecords,
    chillSessions,
    activeSession,
    chill,
    remoteChill,
    remoteConflict,
    todayId: targetDateId,
    settings,
    now: reviewClock,
    actualStartTime: targetDayRecord?.startedAt,
    actualEndTime: targetDayRecord?.status === 'closed' ? targetDayRecord.endedAt : undefined,
    isDayNotStarted: targetDayRecord?.status === 'not_started',
  }) : null, [isOpen, reviewSessions, pendingFocusRecords, chillSessions, activeSession, chill, remoteChill, remoteConflict,
    targetDateId, settings, reviewClock, targetDayRecord?.startedAt, targetDayRecord?.endedAt, targetDayRecord?.status]);

  const [dayRating, setDayRating] = useState<number>(0);
  const [journalText, setJournalText] = useState<string>();
  const [habitSaving, setHabitSaving] = useState(false);
  const [challengeSaving, setChallengeSaving] = useState(false);
  const [taskUpdate, setTaskUpdate] = useState<{ id: string; status: 'pending' | 'finished'; committedAt?: number } | null>(null);
  const taskUpdateLock = useRef(false);
  const taskStatusFocus = useRef<HTMLButtonElement | null>(null);
  const reviewItemSaving = habitSaving || challengeSaving || taskUpdate !== null;
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const [isClosing, setIsClosing] = useState(false);
  const [ritualDate, setRitualDate] = useState<string | null>(null);
  const [draftReadyKey, setDraftReadyKey] = useState<string | null>(null);
  const dirtyRef = useRef<Partial<Record<ReflectionField, boolean>>>({});
  const baseRef = useRef<ReviewReflection>({ good: "", wrong: "", improve: "", rating: 4 });
  const [resolutionVersion, setResolutionVersion] = useState(0);

  // Journal reflection states
  const [tomorrowExpanded, setTomorrowExpanded] = useState(true);
  const tomorrowId = shiftTaskDate(targetDateId, 1);
  const tomorrowRecord = useMemo(
    () => dayRecords.find((record) => record.dateId === tomorrowId),
    [dayRecords, tomorrowId],
  );
  const [tomorrowPrioritiesSaving, setTomorrowPrioritiesSaving] = useState(false);
  const [optimisticTomorrowPriorities, setOptimisticTomorrowPriorities] = useState<string[] | null>(null);
  useEffect(() => {
    setOptimisticTomorrowPriorities(null);
  }, [tomorrowId, tomorrowRecord?.topPriorities]);
  const tomorrowTasks = useMemo(() => isOpen ? getTasksForDate(tomorrowId).filter(task => task.status === "pending") : [], [getTasksForDate, isOpen, tomorrowId]);
  const todayTasks = useMemo(() => getTasksForDate(targetDateId), [getTasksForDate, targetDateId]);
  const planningInsights = useMemo(() => isOpen ? computeHistoricalPlanningInsights({
    allTasks,
    dayTasks: todayTasks,
    sessions: reviewSessions,
    todayId: targetDateId,
    settings,
    now: reviewClock,
  }) : null, [isOpen, allTasks, todayTasks, reviewSessions, targetDateId, settings, reviewClock]);
  const existingReflection = useMemo(
    () => reflections.find((e: ReflectionEntry) => e.date === targetDateId),
    [reflections, targetDateId]
  );

  const [goodText, setGoodText] = useState(existingReflection?.good || "");
  const [wrongText, setWrongText] = useState(existingReflection?.wrong || "");
  const [improveText, setImproveText] = useState(existingReflection?.improve || "");

  const pendingTasks = useMemo(
    () => todayTasks.filter((t) => t.status === "pending"),
    [todayTasks]
  );
  const completedTasks = useMemo(() => todayTasks.filter(task => task.status === 'finished'), [todayTasks]);

  useEffect(() => {
    if (!taskUpdate?.committedAt) return;
    const task = todayTasks.find(task => task.id === taskUpdate.id);
    const finish = () => {
      taskUpdateLock.current = false;
      setTaskUpdate(null);
    };
    if (!task || task.status === taskUpdate.status) {
      finish();
      return;
    }
    const timer = window.setTimeout(() => {
      toast.error('The task list has not refreshed yet. Check the task status before closing the day.');
      finish();
    }, Math.max(0, taskUpdate.committedAt + 5000 - Date.now()));
    return () => window.clearTimeout(timer);
  }, [taskUpdate, todayTasks]);

  useLayoutEffect(() => {
    const button = taskStatusFocus.current;
    if (button?.isConnected && document.activeElement === document.body) button.focus({ preventScroll: true });
    if (!taskUpdate) taskStatusFocus.current = null;
  }, [taskUpdate, todayTasks]);

  const updateTaskStatus = async (id: string, completed: boolean, button: HTMLButtonElement) => {
    if (taskUpdateLock.current || submittingRef.current || tasksLoading || tasksError) return;
    taskUpdateLock.current = true;
    if (document.activeElement === button) taskStatusFocus.current = button;
    const status = completed ? 'pending' : 'finished';
    setTaskUpdate({ id, status });
    try {
      await setTaskStatus(id, status);
      setTaskUpdate({ id, status, committedAt: Date.now() });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update this task. Please try again.');
      taskUpdateLock.current = false;
      setTaskUpdate(null);
    }
  };

  const [triageActions, setTriageActions] = useState<Record<string, TaskTriageAction>>({});
  const savedKeptTaskIds = useMemo(() => new Set(targetDayRecord?.keptTaskIds ?? []), [targetDayRecord?.keptTaskIds]);
  const effectiveTriage = useMemo(() => Object.assign(
    Object.fromEntries<TaskTriageAction>(Array.from(savedKeptTaskIds, id => [id, 'keep'])), triageActions,
  ), [savedKeptTaskIds, triageActions]);
  const triageEdited = useRef(false);
  const updateTriage = (update: React.SetStateAction<Record<string, TaskTriageAction>>) => {
    triageEdited.current = true;
    setTriageActions(update);
  };
  // Keep every hook unconditional above the early !isOpen / blocksDayReview returns so toggling Day Closure never trips React hook-order checks (#310).
  const { carried, planned } = useMemo(
    () => (isOpen ? planTaskTriage(pendingTasks, tomorrowTasks, effectiveTriage) : { carried: [], planned: [] }),
    [isOpen, pendingTasks, tomorrowTasks, effectiveTriage],
  );
  const carriedTaskIdSet = useMemo(() => new Set(carried.map((task) => task.id)), [carried]);
  const tomorrowPriorityCandidates = useMemo(() => {
    const seen = new Set<string>();
    return [...planned, ...carried].filter((task) => {
      if (seen.has(task.id)) return false;
      seen.add(task.id);
      return true;
    });
  }, [planned, carried]);

  useEffect(() => {
    if (!isOpen || !user?.uid) return;
    setTargetDay({ dateId: targetDateId, loaded: false });
    return onSnapshot(doc(db, 'users', user.uid, 'dayRecords', targetDateId), snapshot => {
      setTargetDay({ dateId: targetDateId, loaded: true, record: snapshot.exists() ? snapshot.data() as DayRecord : undefined });
    }, () => setTargetDay({ dateId: targetDateId, loaded: true, error: 'This day’s priorities could not be loaded. Reopen the review to retry.' }));
  }, [isOpen, user?.uid, targetDateId]);

  const queuedReview = pendingReviews.find(review => review.uid === user?.uid && review.dateId === targetDateId);
  const queuedReflection = queuedReview?.writes.find(write => write.collection === 'reflections')?.patch;
  const source = reviewJournalSource(journalDraft.isReady ? journalDraft.draft : '', existingReflection, queuedReflection);
  const initializedKey = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen) { initializedKey.current = null; setDraftReadyKey(null); setTomorrowExpanded(true); return; }
    if (!reflectionsLoaded || !journalDraft.isReady || !user?.uid) return;
    const key = `${user.uid}:${targetDateId}`;
    if (initializedKey.current === key) return;
    const draft = localCache.get<ReviewDraft>(user.uid, `endDayDraft:${targetDateId}`);
    const restored = restoreReviewDraft(draft, source);
    dirtyRef.current = restored.dirty;
    baseRef.current = restored.base;
    setGoodText(restored.values.good); setWrongText(restored.values.wrong);
    setImproveText(restored.values.improve); setDayRating(restored.values.rating); setJournalText(restored.values.journal);
    triageEdited.current = Boolean(draft?.triage && Object.keys(draft.triage).length);
    setTriageActions(triageEdited.current ? draft!.triage : restoreTaskTriage(queuedReview));
    setRitualDate(null);
    initializedKey.current = key;
    setDraftReadyKey(key);
    setIsSubmitting(false); setIsClosing(false); setSubmitError(null); submittingRef.current = false;
  }, [isOpen, targetDateId, user?.uid, reflectionsLoaded, journalDraft.isReady]);

  useEffect(() => {
    if (isOpen && queuedReview && !triageEdited.current && draftReadyKey === `${user?.uid ?? ''}:${targetDateId}`) {
      setTriageActions(restoreTaskTriage(queuedReview));
    }
  }, [isOpen, queuedReview, draftReadyKey, user?.uid, targetDateId]);

  // Reflect later cache/network hydration and same-day saves only in untouched fields.
  useEffect(() => {
    if (!isOpen || !user?.uid || draftReadyKey !== `${user.uid}:${targetDateId}` || initializedKey.current !== draftReadyKey) return;
    const dirty = dirtyRef.current;
    if (!dirty.good) setGoodText(source.good);
    if (!dirty.wrong) setWrongText(source.wrong);
    if (!dirty.improve) setImproveText(source.improve);
    if (!dirty.rating) setDayRating(source.rating);
    if (!dirty.journal) setJournalText(source.journal);
    for (const field of ['good', 'wrong', 'improve', 'rating', 'journal'] as const) {
      if (!dirty[field]) Object.assign(baseRef.current, { [field]: source[field] });
    }
  }, [isOpen, user?.uid, targetDateId, draftReadyKey, source.good, source.wrong, source.improve, source.rating, source.journal, journalText, goodText, wrongText, improveText, dayRating]);

  const values: ReviewReflection = {
    good: dirtyRef.current.good ? goodText : source.good,
    wrong: dirtyRef.current.wrong ? wrongText : source.wrong,
    improve: dirtyRef.current.improve ? improveText : source.improve,
    rating: dirtyRef.current.rating ? dayRating : source.rating,
    journal: dirtyRef.current.journal ? journalText : source.journal,
  };
  const journal = journalForReview(values, settings.journalMethod);
  const reviewedJournal = journalPatch(journal, values.rating);
  const conflicts = draftReadyKey === `${user?.uid ?? ''}:${targetDateId}`
    ? reviewConflicts(values, dirtyRef.current, baseRef.current, source) : [];
  const resolveConflicts = (choice: 'saved' | 'review') => {
    const resolved = resolveReviewConflicts(conflicts, choice, dirtyRef.current, baseRef.current, source);
    dirtyRef.current = resolved.dirty;
    baseRef.current = resolved.base;
    setResolutionVersion(version => version + 1);
  };
  const markEdited = (field: ReflectionField) => {
    if (!dirtyRef.current[field]) Object.assign(baseRef.current, { [field]: source[field] });
    dirtyRef.current[field] = true;
  };
  const draftData = () => ({ ...values, triage: triageActions, dirty: { ...dirtyRef.current }, base: { ...baseRef.current } });

  const keepDraft = () => {
    if (user?.uid && draftReadyKey === `${user.uid}:${targetDateId}` && !isSubmitting && !isClosing) {
      localCache.set(user.uid, `endDayDraft:${targetDateId}`, draftData());
    }
  };
  useEffect(() => {
    if (!isOpen || isSubmitting || isClosing || draftReadyKey !== `${user?.uid ?? ''}:${targetDateId}`) return;
    const timer = window.setTimeout(keepDraft, 400);
    return () => window.clearTimeout(timer);
  }, [isOpen, user?.uid, targetDateId, goodText, wrongText, improveText, dayRating, triageActions, ritualDate, draftReadyKey, isSubmitting, isClosing, source.good, source.wrong, source.improve, source.rating, source.journal, journalText, resolutionVersion]);
  const draftSnapshot = useRef<{ uid: string; dateId: string; data: Record<string, unknown>; writable: boolean } | null>(null);
  if (isOpen && user?.uid && draftReadyKey === `${user.uid}:${targetDateId}`) {
    draftSnapshot.current = { uid: user.uid, dateId: targetDateId, data: draftData(), writable: !isSubmitting && !isClosing };
  }
  useEffect(() => {
    const owner = user?.uid, date = targetDateId;
    return () => { const snapshot = draftSnapshot.current; if (isOpen && snapshot?.writable && snapshot.uid === owner && snapshot.dateId === date) localCache.set(snapshot.uid, `endDayDraft:${date}`, snapshot.data); };
  }, [isOpen, user?.uid, targetDateId]);
  const closeReview = () => { if (!isSubmitting && !taskUpdateLock.current && !reviewItemSaving && !isClosing) { keepDraft(); onClose(); } };

  if (!isOpen) return null;

  // Active Timer Guard
  if (blocksDayReview(activeSession)) {
    return (
      <EveningReviewShell open={isOpen} onClose={closeReview}>
        <div className="app-popup-surface w-full max-w-md rounded-3xl border border-rose-500/30 bg-card p-6 shadow-2xl space-y-4 text-center">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-500 mx-auto flex items-center justify-center">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-foreground">
            Focus Timer Running
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Pause or complete your running timer to review and finish your day.
            Paused focus time will be included in Day Closure.
          </p>
          <button
            onClick={closeReview}
            className="w-full py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition shadow-md"
          >
            Return to Focus
          </button>
        </div>
      </EveningReviewShell>
    );
  }

  const snapshot = buildDayReviewSummary({
    dateId: targetDateId, todayId, dayBoundaryHour: settings.dayBoundaryHour, sessions: reviewSessions, chillSessions: mergeBreakSessions(chillSessions, activeSession),
    tasks: todayTasks, habits: scheduledHabits,
    history: historyLogs, priorities: targetDayRecord?.topPriorities || [], rating: journalRatingOutOfFive(reviewedJournal) ?? 0,
    categories: allCategories,
  });
  const { totalFocusSeconds, totalChillSeconds, tasksPlanned, tasksCompleted, habitsTotal, habitsCompleted,
    topPrioritiesTotal, topPrioritiesCompleted, longestSessionSeconds, bestFocusHour, focusTimePerCategory } = snapshot;
  const timeLeftMinutes = remainingWakingMinutesUntilDayEnd(targetDateId, settings, reviewClock);
  const statsLoading = chillLoading || tasksLoading || sessionsLoading || habitsLoading || templatesLoading || savedHabitsLoading || !reflectionsLoaded || targetDay.dateId !== targetDateId || !targetDay.loaded;
  const statsError = chillError || tasksError || sessionsError || habitsError || savedHabitsError || reflectionsError || targetDay.error;

  const seriesKeepingBoth = new Set(carried.filter(task => effectiveTriage[task.id] === 'carry-both').map(getTaskSeriesId));
  const regularTasksTomorrow = new Map(tomorrowTasks.filter(task => getOccurrenceDate(task) === tomorrowId).map(task => [getTaskSeriesId(task), task]));
  const collisionOwner = new Map<string, string>();
  for (const task of carried) {
    const seriesId = getTaskSeriesId(task);
    if (regularTasksTomorrow.has(seriesId) && !collisionOwner.has(seriesId)) collisionOwner.set(seriesId, task.id);
  }

  const handleCarryAll = () => {
    updateTriage(Object.fromEntries(pendingTasks.map(task => [task.id, seriesKeepingBoth.has(getTaskSeriesId(task)) ? 'carry-both' : 'carry'])));
    toast.success("All unfinished tasks set to carry forward to tomorrow");
  };

  const resolveCarryCollision = (seriesId: string, action: 'carry' | 'carry-both') => {
    updateTriage(previous => ({ ...previous, ...Object.fromEntries(carried
      .filter(task => getTaskSeriesId(task) === seriesId).map(task => [task.id, action])) }));
  };

  const recommendedPrioritiesLimit = settings.topPrioritiesCount || START_DAY_RECOMMENDED_PRIORITIES;
  const selectedTomorrowPriorities = optimisticTomorrowPriorities ?? tomorrowRecord?.topPriorities ?? [];

  const handleToggleTomorrowPriority = async (taskId: string) => {
    if (!tomorrowId || tomorrowPrioritiesSaving) return;
    const result = toggleStartDayPriority(selectedTomorrowPriorities, taskId, recommendedPrioritiesLimit);
    if (result.added && result.isOverRecommendedLimit) {
      toast.warning(
        `You’ve chosen ${result.next.length} priorities for tomorrow (recommended limit is ${recommendedPrioritiesLimit}).`,
      );
    }
    setOptimisticTomorrowPriorities(result.next);
    setTomorrowPrioritiesSaving(true);
    try {
      await setTopPrioritiesForDate(tomorrowId, result.next);
    } catch (error) {
      setOptimisticTomorrowPriorities(null);
      toast.error(error instanceof Error ? error.message : 'Could not save tomorrow’s priorities.');
    } finally {
      setTomorrowPrioritiesSaving(false);
    }
  };

  const handleQuickAddTomorrowTask = async (title: string) => {
    if (!tomorrowId) return;
    await addTask({
      title,
      dateId: tomorrowId,
      segmentId: '',
      segmentName: '',
      order: tomorrowTasks.length,
    });
    toast.success('Added task for tomorrow.');
  };

  const handleFinishEndDay = async () => {
    if (submittingRef.current || taskUpdateLock.current || reviewItemSaving || conflicts.length || draftReadyKey !== `${user?.uid ?? ""}:${targetDateId}`) return;
    const uid = user?.uid;
    if (!uid) { setSubmitError("Sign in before saving your review."); return; }
    if (isDaySaving(`${uid}:${targetDateId}`)) {
      toast.info("Your review is already saving. Its progress appears in the saved reviews panel.");
      return;
    }
    try {
      assertTimersForReview();
      if (statsLoading || statsError) throw new Error(statsError || "Wait for this day's saved records to finish loading.");
      submittingRef.current = true;
      setIsSubmitting(true);
      setSubmitError(null);
      localCache.set(uid, `endDayDraft:${targetDateId}`, draftData());
      // Prune any pre-picked priority whose unfinished task was moved back to keep/drop.
      if (tomorrowId && selectedTomorrowPriorities.length > 0) {
        const candidateIds = new Set(tomorrowPriorityCandidates.map((task) => task.id));
        const pruned = selectedTomorrowPriorities.filter((id) => candidateIds.has(id));
        if (pruned.length !== selectedTomorrowPriorities.length) {
          await setTopPrioritiesForDate(tomorrowId, pruned).catch(() => {});
        }
      }
      // The dialog closes only after its full recovery intent is in IndexedDB.
      await queueDayReview({
        dateId: targetDateId, tasks: pendingTasks, triage: effectiveTriage, snapshot, pausedFocus: pausedFocusToSave,
        ...(ritualDate === targetDateId && ritualDate === activityDateId(new Date(), settings.dayBoundaryHour) ? { ritual: { dateId: ritualDate } } : {}),
        reflection: { ...reviewedJournal,
          createdAt: existingReflection?.createdAt },
      }, assertTimersForReview);
      if (journalDraft.hasDraft && !queuedReflection) journalDraft.clearDraft(journalDraft.draft);
      if (pausedFocus || activeSession?.elapsedSeconds === 0) releasePausedTimerForDayReview(activeSession);
      setIsClosing(true);
      window.setTimeout(() => { onClose(); fireDayCelebration(); toast.success("Day complete. Every effort counts.", { description: "Rest well. Bring what you learned into your next day.", duration: 6000 }); }, 360);
      toast.success("Review kept safely on this device. Your day is saving in the background.");
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Could not keep your review safely. Your draft is still available; please retry.");
      setIsSubmitting(false);
      submittingRef.current = false;
    }
  };



  let formattedDate = targetDateId;
  try {
    formattedDate = format(parseISO(targetDateId), "EEEE, MMMM d, yyyy");
  } catch {}

  const endTimingPreview = computeDayTimingStatus({
    dateId: targetDateId,
    timestampIso: new Date().toISOString(),
    expectedTime: settings.dayEndTime,
    dayStartTime: settings.dayStartTime,
    graceMinutes: settings.dayScheduleGraceMinutes,
    kind: 'end',
  });
  const endTimingLabel = formatVarianceLabel(endTimingPreview.varianceMinutes, endTimingPreview.status);
  let startedClockText = '';
  if (targetDayRecord?.startedAt) {
    try {
      startedClockText = format(new Date(targetDayRecord.startedAt), 'HH:mm');
    } catch {}
  }
  const startVarianceLabel = targetDayRecord?.startVarianceMinutes != null
    ? formatVarianceLabel(targetDayRecord.startVarianceMinutes, targetDayRecord.startStatus)
    : '';

  const tomorrowRows = [...planned.map(task => ({ task, carry: false })), ...carried.map(task => ({ task, carry: true }))];
  const sections: Record<DayReviewSection, React.ReactNode> = {
    summary: (
      <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Focus & Productivity
              </h3>
            </div>

            {/* These cards reuse Today’s simple labels and timer colors for quick scanning. */}
            <div className="end-day-metrics-grid grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <DayReviewMetric icon={Timer} tone="focus" label="Focus" value={sessionsLoading ? '…' : sessionsError ? '—' : formatDurationSeconds(totalFocusSeconds)}
                detail={sessionsError ? 'Focus sessions unavailable' : `${snapshot.sessionsCount} ${snapshot.sessionsCount === 1 ? 'session' : 'sessions'}`} />
              <DayReviewMetric icon={Coffee} tone="break" label="Break" value={chillLoading ? '…' : chillError ? '—' : formatDurationSeconds(totalChillSeconds ?? 0)}
                detail={chillError ? 'Break records unavailable' : 'Recorded rest'} />
              <DayReviewMetric icon={CheckCircle2} tone="success" label="Tasks done"
                value={tasksLoading ? '…' : tasksError ? '—' : `${tasksCompleted}/${tasksPlanned}`}
                detail={tasksError ? 'Task records unavailable' : tasksPlanned ? `${Math.round((tasksCompleted / tasksPlanned) * 100)}% completed` : 'No tasks'} />
              <DayReviewMetric icon={Flame} label="Habits"
                value={habitsLoading || templatesLoading || savedHabitsLoading ? '…' : habitsError || savedHabitsError ? '—' : `${habitsCompleted}/${habitsTotal}`}
                detail={habitsTotal ? `${Math.round((habitsCompleted / habitsTotal) * 100)}% completed` : 'No scheduled habits'} />
              <DayReviewMetric icon={Target} tone="primary" label="Top priorities"
                value={targetDay.dateId === targetDateId && targetDay.loaded ? `${topPrioritiesCompleted}/${topPrioritiesTotal}` : '…'}
                detail={topPrioritiesTotal ? `${Math.round((topPrioritiesCompleted / topPrioritiesTotal) * 100)}% completed` : 'None selected'} />
              <DayReviewMetric icon={Flame} tone="amber" label="Peak sprint"
                value={longestSessionSeconds > 0 ? formatDurationSeconds(longestSessionSeconds) : '0m'}
                detail={bestFocusHour !== null ? `Best hour: ${bestFocusHour}:00` : 'No focus session yet'} />
              <DayReviewMetric icon={Clock} label="Estimate left"
                value={tasksLoading || sessionsLoading ? '…' : tasksError || sessionsError ? '—' : formatDurationMinutes(planningInsights?.adjustedRemainingMinutes ?? 0)}
                detail="For unfinished tasks" />
              <DayReviewMetric icon={Clock} tone="sky" label="Time left"
                value={timeLeftMinutes === null ? '—' : formatDurationMinutes(timeLeftMinutes)}
                detail={timeLeftMinutes === null ? 'Set a day end time' : 'Before scheduled day end'} />
              <DayReviewMetric icon={Hourglass} tone="amber" label="Untracked"
                value={sessionsLoading || sessionsError || chillLoading || chillError ? '…' : formatDurationMinutes(wakingTimeline?.untrackedMinutes ?? 0)}
                detail="Of waking time" />
              <DayReviewMetric icon={Sunrise} tone="violet" label="Day spent"
                value={formatDurationMinutes(wakingTimeline?.elapsedWakingMinutes ?? 0)}
                detail={targetDayRecord?.startedAt ? 'Since day start' : 'Since planned wake time'} />
            </div>

            {/* Category Focus Distribution Chips */}
            {Object.keys(focusTimePerCategory).length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Focus category breakdown:
                </span>
                {Object.entries(focusTimePerCategory).map(([catId, secs]) => {
                  const resolved = resolveCategoryReference({ categoryId: catId }, allCategories);
                  return (
                    <span
                      key={catId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border border-border/60 bg-muted/30"
                    >
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: resolved.color }}
                      />
                      <span>{resolved.displayLabel}:</span>
                      <strong className="font-mono font-bold tabular-nums text-foreground">
                        {Math.round(secs / 60)}m
                      </strong>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
    ),
    unfinished: (
      <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Target aria-hidden="true" className="size-4 shrink-0 text-amber-500" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Tasks for this day
                </h3>
                <span className="text-xs text-muted-foreground">{pendingTasks.length} unfinished · {completedTasks.length} completed</span>
              </div>
              {pendingTasks.length > 0 && (
                <button
                  type="button"
                  onClick={handleCarryAll}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 text-xs font-bold transition-colors"
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Carry All to Tomorrow</span>
                </button>
              )}
            </div>

            {tasksLoading ? <p role="status" className="text-xs text-muted-foreground">Loading tasks…</p>
              : !tasksError && pendingTasks.length + completedTasks.length === 0 && (
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center gap-3">
                <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-500 shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-bold text-foreground">
                    No tasks to review
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    There are no unfinished or completed tasks for this date.
                  </p>
                </div>
              </div>
            )}
            {taskUpdate && <p role="status" className="sr-only">Saving task status…</p>}
            {pendingTasks.length + completedTasks.length > 0 && (
              <DayReviewGrid>
                {[...pendingTasks, ...completedTasks].map((task, index) => {
                  const completed = task.status === 'finished';
                  const currentAction = effectiveTriage[task.id] ?? 'carry';
                  const category = allCategories.find((c) => c.id === task.categoryId);
                  const seriesId = getTaskSeriesId(task);
                  const collision = collisionOwner.get(seriesId) === task.id ? regularTasksTomorrow.get(seriesId) : undefined;
                  const keepBoth = seriesKeepingBoth.has(seriesId);

                  return (
                    <React.Fragment key={task.id}>
                      {completed && index === pendingTasks.length && index > 0 && <li aria-hidden="true" className="day-review-bento-break" />}
                      <DayReviewItem title={task.title} notes={task.notes} completed={completed}
                        detail={task.estimatedMinutes ? '~' + task.estimatedMinutes + 'm' : undefined}
                        marker={<>
                          <button type="button" role="checkbox" aria-checked={completed}
                            aria-label={completed ? `Reopen ${task.title}` : `Complete ${task.title}`}
                            aria-disabled={taskUpdate !== null || tasksLoading || Boolean(tasksError)}
                            className="task-completion-checkbox size-6 shrink-0 self-center aria-disabled:opacity-60"
                            onClick={event => { void updateTaskStatus(task.id, completed, event.currentTarget); }}>
                            <Check aria-hidden="true" />
                          </button>
                          {category && <span aria-hidden="true" className="size-2 shrink-0 self-center rounded-full" style={{ backgroundColor: category.color }} />}
                        </>}
                        actions={!completed && <div className="min-w-0 space-y-2.5">
                          <div role="group" aria-label={`Unfinished task decision for ${task.title}`} className="flex flex-wrap gap-1.5">
                            <TriageButton selected={currentAction === 'keep'} onClick={() => updateTriage(previous => ({ ...previous, [task.id]: 'keep' }))}>
                              <Calendar aria-hidden className="size-3.5" />Keep on this date
                            </TriageButton>
                            <TriageButton selected={carriesTask(currentAction)} onClick={() => updateTriage(previous => ({ ...previous, [task.id]: keepBoth ? 'carry-both' : 'carry' }))}>
                              <Sun aria-hidden className="size-3.5" />Tomorrow
                            </TriageButton>
                            <TriageButton selected={currentAction === 'drop'} onClick={() => updateTriage(previous => ({ ...previous, [task.id]: 'drop' }))}>
                              <XCircle aria-hidden className="size-3.5" />Drop
                            </TriageButton>
                          </div>
                          {collision && <div role="group" aria-label={`Tomorrow’s recurring task conflict for ${collision.title}`} className="space-y-2 rounded-xl border border-border/70 bg-background/45 p-2.5">
                            <p className="break-words text-xs text-muted-foreground">“{collision.title}” already repeats tomorrow.</p>
                            <div className="flex flex-wrap gap-1.5">
                              <TriageButton selected={!keepBoth} onClick={() => resolveCarryCollision(seriesId, 'carry')}>Use carried task</TriageButton>
                              <TriageButton selected={keepBoth} onClick={() => resolveCarryCollision(seriesId, 'carry-both')}>Keep both</TriageButton>
                            </div>
                          </div>}
                        </div>} />
                    </React.Fragment>
                  );
                })}
              </DayReviewGrid>
            )}
          </div>
    ),
    rating: journal.method.stars ? (
      <JournalRatingRow value={values.rating} max={journal.method.stars} onChange={value => {
        markEdited('rating');
        setDayRating(value);
      }} />
    ) : null,
    reflection: (
      <section className="space-y-3">
        <h3 className="text-sm font-semibold">{journal.method.name}</h3>
        <JournalPrompts content={journal} onChange={content => {
          markEdited('journal');
          setJournalText(JSON.stringify(content));
        }} />
      </section>
    ),
    calendar: (
      <section aria-label="Goal Calendar">
        <KaalchakraDayReview>
          <KaalchakraExperience key={targetDateId} compact reviewDate={targetDateId} preparedDate={ritualDate === todayId ? ritualDate : null} onPrepare={date => { if (date === targetDateId) setRitualDate(date); }} onReset={() => setRitualDate(null)} />
        </KaalchakraDayReview>
      </section>
    ),
    tomorrow: <Collapsible open={tomorrowExpanded} onOpenChange={setTomorrowExpanded}>
      <CollapsibleTrigger className="group flex w-full items-center justify-between gap-2 rounded-xl px-2 py-2 text-left text-sm font-semibold hover:bg-muted/40 focus-visible:outline-ring">
        <span>Tomorrow’s tasks <span className="ml-1 text-xs font-normal text-muted-foreground">{tomorrowRows.length}</span></span>
        <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="day-review-collapse overflow-hidden">
        {tomorrowRows.length ? <DayReviewGrid className="px-1 py-2">
          {tomorrowRows.map(({ task, carry }) => <DayReviewItem key={task.id} title={task.title} notes={task.notes}
            detail={carry ? 'Carry forward' : task.scheduledTime ? formatTaskTime(task.scheduledTime) : undefined} />)}
        </DayReviewGrid> : <p className="px-2 py-2 text-xs text-muted-foreground">No tasks planned for tomorrow.</p>}
      </CollapsibleContent>
    </Collapsible>,
    tomorrowPriorities: tomorrowId ? (
      <TomorrowPrioritiesPicker
        tomorrowDateId={tomorrowId}
        tasks={tomorrowPriorityCandidates}
        carriedTaskIds={carriedTaskIdSet}
        selectedPriorities={selectedTomorrowPriorities}
        onTogglePriority={handleToggleTomorrowPriority}
        onQuickAddTask={handleQuickAddTomorrowTask}
        categories={allCategories}
        recommendedLimit={recommendedPrioritiesLimit}
        saving={tomorrowPrioritiesSaving}
      />
    ) : null,
    goals: <DayReviewGoals />,
    challenges: <DayReviewChallenges key={targetDateId} dateId={targetDateId} todayId={todayId} onBusyChange={setChallengeSaving} />,
    promises: <DayReviewPromises key={targetDateId} />,
    habits: <DayReviewHabits habits={scheduledHabits}
      history={historyLogs} dateId={targetDateId} todayId={todayId} loading={habitsLoading || templatesLoading || savedHabitsLoading} error={habitsError || savedHabitsError} onUpdate={updateHistoryState} onBusyChange={setHabitSaving} />,
  };

  const { left: leftSectionIds, right: rightSectionIds } = partitionDayReviewSections(settings.dayReviewSections);
  const renderedLeftSections = leftSectionIds.filter((id) => Boolean(sections[id]));
  const renderedRightSections = rightSectionIds.filter((id) => Boolean(sections[id]));
  const twoColumnDesktop = renderedLeftSections.length > 0 && renderedRightSections.length > 0;

  return (
    <EveningReviewShell open={isOpen} onClose={closeReview} busy={isSubmitting || reviewItemSaving} closing={isClosing}>
      <div className="app-popup-surface end-day-panel relative w-full max-w-6xl max-h-[92dvh] flex flex-col rounded-3xl border border-border/80 bg-card shadow-2xl overflow-hidden select-none">

        {/* ── Sticky Header ── */}
        <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-4 border-b border-border/50 bg-card/95 surface-tint">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-indigo-500/15 text-indigo-400 shadow-xs">
              <MoonStar className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-foreground tracking-tight">
                Day Closure
              </h2>
              <p className="text-xs text-muted-foreground">
                {formattedDate}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums">
                {startedClockText && (
                  <>
                    <span>Started {startedClockText}{startVarianceLabel ? ` (${startVarianceLabel})` : ''}</span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span>Expected close {endTimingPreview.expectedTime} ({endTimingPreview.graceMinutes}m grace)</span>
                <span aria-hidden="true">·</span>
                <span className={endTimingPreview.status === 'on_time' ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'font-semibold text-amber-600 dark:text-amber-400'}>
                  Closing now: {endTimingLabel}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeReview}
            disabled={isSubmitting || reviewItemSaving}
            aria-label="Close Day Closure"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ── Scrollable Responsive Two-Column Body ── */}
        <div ref={node => { if (node) node.inert = isSubmitting || draftReadyKey !== `${user?.uid ?? ""}:${targetDateId}`; }} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
          {(runningChillInReview || pausedFocusToSave) && (
            <div className="mb-5 space-y-2.5">
              {runningChillInReview && chill && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-600/25 px-4 py-3 text-sm">
                <span>Break is running <strong className="ml-1 font-mono"><ChillClock session={chill} /></strong></span>
                <button type="button" className="rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800" onClick={() => { if (chill) stopChill(Date.now(), chill.id); }}>End Break</button>
              </div>}
              {runningChillInReview && !chill && remoteChill && <p role="status" className="rounded-xl border border-teal-600/25 px-4 py-3 text-sm">Break is running on another device. Stop it there to include it in this review.</p>}
              {pausedFocusToSave && <p role="status" className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
                Your paused {formatDurationSeconds(pausedFocusToSave.durationSeconds)} focus session is included below. Completing this review will log it and clear the paused timer.
              </p>}
            </div>
          )}

          <div
            data-day-closure-columns={twoColumnDesktop ? '2' : '1'}
            className={twoColumnDesktop
              ? 'grid grid-cols-1 gap-6 items-start lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.95fr)]'
              : 'grid grid-cols-1 gap-6 items-start'}
          >
            {renderedLeftSections.length > 0 && (
              <div className="day-review-column min-w-0 space-y-5">
                {renderedLeftSections.map((sectionId, idx) => (
                  <div key={sectionId} className={idx > 0 ? 'border-t border-border/50 pt-5' : undefined}>
                    {sections[sectionId]}
                  </div>
                ))}
              </div>
            )}
            {renderedRightSections.length > 0 && (
              <div className="day-review-column min-w-0 space-y-5">
                {renderedRightSections.map((sectionId, idx) => (
                  <div key={sectionId} className={idx > 0 ? 'border-t border-border/50 pt-5' : undefined}>
                    {sections[sectionId]}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {statsLoading && <p role="status" className="px-6 pb-3 text-xs text-muted-foreground">Loading the saved records for this day…</p>}
        {conflicts.length > 0 && <div role="alert" className="space-y-2 px-6 pb-3 text-xs text-amber-600">
          <p>Your journal and unfinished Day Closure edits differ. Choose which version to use before closing the day:</p>
          {conflicts.map(field => <div key={field} className="rounded-lg border border-amber-500/30 p-2">
            <strong>{field === 'good' ? 'Wins' : field === 'wrong' ? 'Difficulties' : field === 'improve' ? 'Improvements' : field === 'journal' ? 'Journal responses' : 'Rating'}</strong>
            <p>Journal: {String(source[field]) || '(empty)'}</p><p>Day Closure: {String(values[field]) || '(empty)'}</p>
          </div>)}
          <div className="flex gap-2"><button type="button" className="rounded-lg border px-3 py-2" onClick={() => resolveConflicts('saved')}>Use journal</button><button type="button" className="rounded-lg border px-3 py-2" onClick={() => resolveConflicts('review')}>Keep Day Closure edits</button></div>
        </div>}
        {(submitError || statsError) && <p role="alert" className="px-6 pb-3 text-xs text-rose-500">{submitError || statsError} Your review stays open so you can retry.</p>}
        {/* ── Sticky Footer ── */}
        <div className="shrink-0 flex items-center justify-between px-6 py-4 border-t border-border/50 bg-card/95 surface-tint">
          <button
            type="button"
            onClick={closeReview}
            disabled={isSubmitting || reviewItemSaving}
            className="px-4 py-2 rounded-xl text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors disabled:opacity-50"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleFinishEndDay}
            disabled={isSubmitting || reviewItemSaving || runningChillInReview || statsLoading || Boolean(statsError) || conflicts.length > 0 || draftReadyKey !== `${user?.uid ?? ""}:${targetDateId}`}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs sm:text-sm font-bold shadow-lg shadow-primary/25 hover:shadow-xl hover:scale-[1.01] active:scale-[0.99] transition-all disabled:opacity-50"
          >
            <MoonStar className="w-4 h-4" />
            <span>{isSubmitting ? "Saving…" : "Close day"}</span>
          </button>
        </div>

      </div>
    </EveningReviewShell>
  );
}
