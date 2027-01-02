// Owns the Day Closure review, sharing Today's live journal state and collapsible section summaries.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { format, parseISO } from "date-fns";
import {
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  CloudOff,
  Flame,
  Hourglass,
  LoaderCircle,
  MoonStar,
  Sparkles,
  Star,
  Sun,
  Target,
  Timer,
  Coffee,
  Sunrise,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { reportNonFatal } from "@/lib/diagnostics";
import { useDraftJournal } from "@/hooks/useDraftJournal";
import { useUnifiedJournal } from "@/hooks/useUnifiedJournal";
import { useSmoothCompletion } from "@/hooks/useSmoothCompletion";
import { useFlipList } from "@/hooks/useFlipList";
import { JournalPrompts, JournalRatingRow } from "@/components/JournalPrompts";
import { JournalRecoveryToolbar } from "@/components/journal/JournalRecoveryToolbar";
import { journalPatch, journalRatingOutOfFive, journalRatingScale } from "@/utils/journalMethods";
import { countAnsweredPrompts, countJournalWords } from "@/lib/journalSafety";
import { mergeBreakSessions } from "@/utils/cycleBreaks";
import { useChillSessions } from "@/hooks/useChillSessions";
import { ChillClock } from "@/components/chill/ChillClock";
import { DayReviewItem, DayReviewGrid } from "./DayReviewItem";
import { DayReviewSection } from "./DayReviewSection";
import { DayReviewHabits } from "./DayReviewHabits";
import { DayReviewChallenges } from "./DayReviewChallenges";
import { DayReviewGoals, DayReviewPromises } from "./DayReviewCommitments";
import { collectTaskHierarchy, shiftTaskDate, formatTaskTime } from "@/utils/taskLists";
import { computeEffectiveEstimateMinutes } from "@/utils/taskHierarchy";
import { getOccurrenceDate, getTaskSeriesId, isPartOfRecurrenceSeries } from "@/utils/taskRecurrence";
import { type DayReviewSection as DayReviewSectionKey } from "@/utils/dayReviewSections";
import { captureFocusQueueSnapshot } from "@/utils/focusQueueLifecycle";
import {
  formatCalendarSectionPreview,
  formatDayRatingPreview,
  formatReflectionPreview,
  formatSummarySectionPreview,
  formatTomorrowPrioritiesPreview,
  formatTomorrowTasksPreview,
  formatUnfinishedTasksPreview,
  resolveTaskTriageVisualTone,
  type TaskTriageVisualTone,
} from "@/utils/dayClosurePresentation";
import { TomorrowPrioritiesPicker } from "./TomorrowPrioritiesPicker";
import { countPriorityFamilies, togglePriorityFamily } from "@/utils/startDayPriorities";
import { GoalCalendarExperience } from "@/components/goal-calendar/GoalCalendarExperience";
import { GoalCalendarDayReview } from "@/context/GoalCalendarContext";
import { EveningReviewShell } from "./EveningReviewShell";
import { ResponsivePopup } from "@/components/ui/ResponsivePopup";
import { activityDateId } from "@/utils/activityDay";
import { resolveTargetDayRecordSource } from "@/utils/dayRecordCache";
import { hasGoalCalendarCross } from "@/utils/goalCalendar";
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
import { useAuth } from "../../context/AuthContext";
import { localCache } from "../../lib/localCache";
import { fireDayCelebration } from "../../lib/confetti";
import { isDaySaving } from "../../lib/dayClosure";
import { buildBulkTaskTriage, carriesTask, planTaskTriage, resolveParentSeriesId, restoreTaskTriage, type TaskTriageAction } from "@/lib/dayClosureIntent";
import { buildDayReviewSummary, focusSecondsWithin, getReviewDayBounds } from "../../utils/dayReviewSummary";
import { computeTodayWakingTimelineSummary } from "@/utils/todayDurationTotals";
import { formatShortClock, remainingWakingMinutesUntilDayEnd } from "@/utils/dayWindow";
import { computeHistoricalPlanningInsights } from "@/utils/planningFeedback";
import { useWallClock } from "@/hooks/useWallClock";
import { useSettings } from "../../context/SettingsContext";
import { computeDayTimingStatus, formatVarianceLabel } from "@/utils/dayScheduleTiming";
import { doc, onSnapshot } from "@/lib/dataStore";
import { db } from "@/lib/firebase";
import type { DayRecord } from "@/types/dayCycle";
import { activeFocusForDayReview } from "@/utils/dayReviewTimer";
import type { ActiveFocusSession } from "@/types/focus";
import type { ReviewDraft } from "@/lib/dayClosureDraft";
import { cn } from "@/lib/utils";

interface EndDayModalProps {
  isOpen: boolean;
  onClose: () => void;
  dateId?: string;
}

const TRIAGE_BUTTON_SELECTED: Record<TaskTriageVisualTone | "neutral", string> = {
  keep: "border-amber-500/55 bg-amber-500/15 text-amber-800 dark:text-amber-200",
  carry: "border-sky-500/55 bg-sky-500/15 text-sky-800 dark:text-sky-200",
  drop: "border-rose-500/55 bg-rose-500/15 text-rose-800 dark:text-rose-200",
  neutral: "border-primary/45 bg-primary/12 text-primary",
};

function TriageButton({
  selected,
  tone = "neutral",
  onClick,
  children,
}: {
  selected: boolean;
  tone?: TaskTriageVisualTone | "neutral";
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "neu-control inline-flex min-h-7 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:active:scale-100 sm:min-h-8 sm:gap-1.5 sm:text-xs",
        selected
          ? TRIAGE_BUTTON_SELECTED[tone]
          : "border-border/70 bg-card/80 text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

// Keep the closure metrics shaped like Today so time and progress are easy to scan.
function DayReviewMetric({
  icon: Icon,
  label,
  value,
  detail,
  tone = "neutral",
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
  tone?: "neutral" | "focus" | "break" | "success" | "sky" | "amber" | "violet" | "primary";
}) {
  const tones = {
    neutral: "border-border/60 bg-card/60",
    focus: "border-emerald-500/30 bg-emerald-500/[0.045]",
    break: "border-teal-500/30 bg-teal-500/[0.045]",
    success: "border-emerald-500/25 bg-emerald-500/[0.035]",
    sky: "border-sky-500/25 bg-sky-500/[0.035]",
    amber: "border-amber-500/25 bg-amber-500/[0.035]",
    violet: "border-violet-500/25 bg-violet-500/[0.035]",
    primary: "border-primary/25 bg-primary/[0.035]",
  };
  const iconTones = {
    neutral: "text-muted-foreground",
    focus: "text-emerald-600 dark:text-emerald-300",
    break: "text-teal-700 dark:text-teal-300",
    success: "text-emerald-600 dark:text-emerald-300",
    sky: "text-sky-700 dark:text-sky-300",
    amber: "text-amber-700 dark:text-amber-300",
    violet: "text-violet-700 dark:text-violet-300",
    primary: "text-primary",
  };
  return (
    <div className={`day-review-metric neu-panel min-w-0 rounded-xl border p-2 sm:rounded-2xl sm:p-3 ${tones[tone]}`}>
      <div className="flex items-center justify-between gap-1.5 text-[9.5px] font-semibold uppercase tracking-wider text-muted-foreground sm:gap-2 sm:text-[10px]">
        <span className="truncate">{label}</span>
        <Icon aria-hidden="true" className={`size-3 shrink-0 sm:size-3.5 ${iconTones[tone]}`} />
      </div>
      <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-foreground sm:mt-1 sm:text-lg">{value}</p>
      <p className="mt-0.5 truncate text-[10px] tabular-nums text-muted-foreground" title={detail}>
        {detail}
      </p>
    </div>
  );
}

const DONE_BADGE_CLASS = "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30";

function ActiveFocusClock({ session }: { session: ActiveFocusSession }) {
  const now = useWallClock(1000, session.status === "running");
  const elapsed = session.status === "running"
    ? Math.floor(session.elapsedSeconds + Math.max(0, (now - session.lastTickAt) / 1000))
    : Math.floor(session.elapsedSeconds);
  return <span className="font-mono tabular-nums">{formatDurationSeconds(elapsed)}</span>;
}

export function EndDayModal({ isOpen, onClose, dateId }: EndDayModalProps) {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { openDay, todayId, queueDayReview, dayRecords, pendingReviews, setTopPrioritiesForDate } = useDayCycle();
  const reviewDate = useRef<string | null>(null);
  if (!isOpen) reviewDate.current = null;
  else if (!reviewDate.current || (dateId && dateId !== reviewDate.current)) {
    reviewDate.current = dateId || openDay?.dateId || todayId;
  }
  const targetDateId = reviewDate.current || dateId || openDay?.dateId || todayId;
  const journalDraft = useDraftJournal(isOpen ? user?.uid ?? "" : "", targetDateId);
  const [targetDay, setTargetDay] = useState<{ dateId: string; record?: DayRecord; loaded: boolean; error?: string }>({
    dateId: targetDateId,
    loaded: false,
  });
  const cachedDayRecord = useMemo(
    () => resolveTargetDayRecordSource(dayRecords, targetDateId).record,
    [dayRecords, targetDateId],
  );
  const targetDayRecord =
    cachedDayRecord ?? (targetDay.dateId === targetDateId ? targetDay.record : undefined);
  const { allTasks, getTasksForDate, setTaskStatus, addTask, loading: tasksLoading, error: tasksError } = useTasks();
  const { sessions, loading: sessionsLoading, error: sessionsError } = useFocusSessions();
  const {
    activeSession,
    chill,
    remoteChill,
    remoteConflict,
    pendingFocusRecords,
    getChill,
    stopChill,
    assertActiveFocusForDayReview,
    releaseActiveFocusForDayReview,
    setPendingRatingSession,
    clearFocusQueue,
  } = useFocusTimer();
  const { sessions: chillSessions, loading: chillLoading, error: chillError } = useChillSessions();
  const { allCategories } = useCategories();
  // The closure dialog is present on Today even when closed, so do not keep its habit listeners alive in the background.
  const {
    scheduledHabits,
    savedHabitsLoading,
    savedHabitsError,
    historyLogs,
    loading: habitsLoading,
    templatesLoading,
    error: habitsError,
    updateHistoryState,
  } = useHabits(targetDateId, isOpen);
  const { reflections, isLoaded: reflectionsLoaded, error: reflectionsError, saveReflection } = useReflections();
  const { settings, updateSetting } = useSettings();
  const reviewClock = useWallClock(60_000, isOpen, 0, true);
  const [reviewStart, reviewEnd] = getReviewDayBounds(targetDateId, settings.dayBoundaryHour);
  const runningChillInReview = [chill, remoteChill].some(
    (session) => session && session.startedAt < reviewEnd && Date.now() >= reviewStart,
  );
  const assertTimersForReview = () => {
    const currentChill = getChill() ?? remoteChill;
    if (currentChill && currentChill.startedAt < reviewEnd && Date.now() >= reviewStart) {
      throw new Error("Stop and log Break before closing this day.");
    }
    assertActiveFocusForDayReview(activeSession);
  };
  const pausedFocus = useMemo(() => {
    const record = activeFocusForDayReview(activeSession, user?.uid ?? "", reviewClock);
    const [start, end] = getReviewDayBounds(targetDateId, settings.dayBoundaryHour);
    return record && focusSecondsWithin(record, start, end) > 0 ? record : undefined;
  }, [activeSession, user?.uid, targetDateId, settings.dayBoundaryHour, reviewClock]);
  const pausedFocusToSave =
    pausedFocus &&
    !sessions.some(
      (session) => session.id === pausedFocus.id && session.durationSeconds >= pausedFocus.durationSeconds,
    )
      ? pausedFocus
      : undefined;
  const reviewSessions = useMemo(
    () =>
      pausedFocusToSave
        ? [...sessions.filter((session) => session.id !== pausedFocusToSave.id), pausedFocusToSave]
        : sessions,
    [sessions, pausedFocusToSave],
  );
  const wakingTimeline = useMemo(
    () =>
      isOpen
        ? computeTodayWakingTimelineSummary({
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
            actualEndTime: targetDayRecord?.status === "closed" ? targetDayRecord.endedAt : undefined,
            isDayNotStarted: targetDayRecord?.status === "not_started",
            isDayOpen: targetDayRecord?.status === "open" && !targetDayRecord?.endedAt,
          })
        : null,
    [
      isOpen,
      reviewSessions,
      pendingFocusRecords,
      chillSessions,
      activeSession,
      chill,
      remoteChill,
      remoteConflict,
      targetDateId,
      settings,
      reviewClock,
      targetDayRecord?.startedAt,
      targetDayRecord?.endedAt,
      targetDayRecord?.status,
    ],
  );

  const [habitSaving, setHabitSaving] = useState(false);
  const [challengeSaving, setChallengeSaving] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const [isClosing, setIsClosing] = useState(false);
  const [ritualDate, setRitualDate] = useState<string | null>(null);
  const [draftReadyKey, setDraftReadyKey] = useState<string | null>(null);
  // All collapsible sections default to collapsed when Day Closure opens.
  const [expandedSections, setExpandedSections] = useState<Partial<Record<DayReviewSectionKey, boolean>>>({});

  const completion = useSmoothCompletion(`end-day-${targetDateId}`);
  const taskTransitionPending =
    completion.completingTaskIds.size > 0 || completion.reopeningTaskIds.size > 0;
  const reviewItemSaving = habitSaving || challengeSaving || taskTransitionPending;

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

  const tomorrowTasks = useMemo(
    () => (isOpen ? getTasksForDate(tomorrowId).filter((task) => task.status === "pending") : []),
    [getTasksForDate, isOpen, tomorrowId],
  );
  const todayTasks = useMemo(() => getTasksForDate(targetDateId), [getTasksForDate, targetDateId]);
  const planningInsights = useMemo(
    () =>
      isOpen
        ? computeHistoricalPlanningInsights({
            allTasks,
            dayTasks: todayTasks,
            sessions: reviewSessions,
            todayId: targetDateId,
            settings,
            now: reviewClock,
          })
        : null,
    [isOpen, allTasks, todayTasks, reviewSessions, targetDateId, settings, reviewClock],
  );
  const existingReflection = useMemo(
    () => reflections.find((e: ReflectionEntry) => e.date === targetDateId),
    [reflections, targetDateId],
  );
  const queuedReview = pendingReviews.find((review) => review.uid === user?.uid && review.dateId === targetDateId);
  const queuedReflection = queuedReview?.writes.find((write) => write.collection === "reflections")?.patch as
    | Partial<ReflectionEntry>
    | undefined;

  // Shared live journal pipeline: matches TodayJournalModal so edits flow both ways immediately.
  const unifiedJournal = useUnifiedJournal({
    isOpen,
    uid: user?.uid ?? "",
    dateId: targetDateId,
    existingReflection,
    journalLoaded: reflectionsLoaded,
    draft: journalDraft,
    settingsMethod: settings.journalMethod,
    onUpdateSettingMethod: async (method) => {
      await updateSetting("journalMethod", method);
    },
    onSave: saveReflection,
    queuedReflection,
  });

  const pendingTasks = useMemo(() => todayTasks.filter((t) => t.status === "pending"), [todayTasks]);
  const completedTasks = useMemo(() => todayTasks.filter((task) => task.status === "finished"), [todayTasks]);
  const orderedDayTasks = useMemo(() => [...pendingTasks, ...completedTasks], [pendingTasks, completedTasks]);
  const taskFlipKey = useMemo(
    () => orderedDayTasks.map((task) => `${task.id}:${task.status}`).join("|"),
    [orderedDayTasks],
  );
  const tasksFlip = useFlipList<HTMLDivElement>(taskFlipKey);
  const todayTasksById = useMemo(() => new Map(todayTasks.map((task) => [task.id, task])), [todayTasks]);
  const allTasksById = useMemo(() => new Map([...allTasks, ...todayTasks].map((task) => [task.id, task])), [allTasks, todayTasks]);
  const todayHierarchy = useMemo(() => collectTaskHierarchy(todayTasks), [todayTasks]);
  const rootPendingTasks = useMemo(
    () => pendingTasks.filter((task) => !task.parentTaskId || !todayTasksById.has(task.parentTaskId)),
    [pendingTasks, todayTasksById],
  );
  const rootCompletedTasks = useMemo(
    () => completedTasks.filter((task) => !task.parentTaskId || !todayTasksById.has(task.parentTaskId)),
    [completedTasks, todayTasksById],
  );

  const [triageActions, setTriageActions] = useState<Record<string, TaskTriageAction>>({});
  const savedKeptTaskIds = useMemo(() => new Set(targetDayRecord?.keptTaskIds ?? []), [targetDayRecord?.keptTaskIds]);
  const effectiveTriage = useMemo(
    () =>
      Object.assign(
        Object.fromEntries<TaskTriageAction>(Array.from(savedKeptTaskIds, (id) => [id, "keep"])),
        triageActions,
      ),
    [savedKeptTaskIds, triageActions],
  );
  const triageEdited = useRef(false);

  // Keep every hook unconditional above the early !isOpen / blocksDayReview returns so toggling Day Closure never trips React hook-order checks (#310).
  const { carried, planned } = useMemo(
    () => (isOpen ? planTaskTriage(pendingTasks, tomorrowTasks, effectiveTriage, todayTasks) : { carried: [], planned: [] }),
    [isOpen, pendingTasks, tomorrowTasks, effectiveTriage, todayTasks],
  );
  const tomorrowRows = useMemo(
    () => [...planned.map((task) => ({ task, carry: false })), ...carried.map((task) => ({ task, carry: true }))],
    [planned, carried],
  );
  const tomorrowFlipKey = useMemo(
    () => tomorrowRows.map(({ task, carry }) => `${task.id}:${carry ? "1" : "0"}`).join("|"),
    [tomorrowRows],
  );
  const tomorrowFlip = useFlipList<HTMLUListElement>(tomorrowFlipKey);
  const tomorrowRowMap = useMemo(
    () => new Map(tomorrowRows.map((entry) => [entry.task.id, entry])),
    [tomorrowRows],
  );
  const tomorrowHierarchy = useMemo(
    () => collectTaskHierarchy(tomorrowRows.map((entry) => entry.task)),
    [tomorrowRows],
  );
  const rootTomorrowRows = useMemo(() => {
    const contextLookup = new Map<string, (typeof todayTasks)[number]>();
    for (const task of todayTasks) contextLookup.set(task.id, task);
    for (const task of tomorrowTasks) contextLookup.set(task.id, task);
    for (const entry of tomorrowRows) contextLookup.set(entry.task.id, entry.task);

    // Track recurring parent series replaced by a carried parent so stale recurring children never render as orphan cards.
    const replacedParentSeries = new Set<string>();
    for (const task of carried) {
      if ((effectiveTriage[task.id] ?? "carry") !== "carry-both") {
        replacedParentSeries.add(getTaskSeriesId(task));
      }
    }
    for (const { task } of tomorrowRows) {
      if (task.recurrenceCarry === "replace") {
        replacedParentSeries.add(getTaskSeriesId(task));
      }
    }

    return tomorrowRows.filter(({ task, carry }) => {
      if (task.parentTaskId && tomorrowRowMap.has(task.parentTaskId)) return false;
      if (!carry && task.parentTaskId && (task.id.startsWith("recsub_") || task.id.startsWith("rec_") || isPartOfRecurrenceSeries(task))) {
        const parentSeriesId = resolveParentSeriesId(task, contextLookup);
        if (parentSeriesId && replacedParentSeries.has(parentSeriesId)) return false;
      }
      return true;
    });
  }, [tomorrowRows, tomorrowRowMap, todayTasks, tomorrowTasks, carried, effectiveTriage]);

  const carriedTaskIdSet = useMemo(() => new Set(carried.map((task) => task.id)), [carried]);
  const tomorrowPriorityCandidates = useMemo(() => {
    const seen = new Set<string>();
    return [...planned, ...carried].filter((task) => {
      if (seen.has(task.id)) return false;
      seen.add(task.id);
      return true;
    });
  }, [planned, carried]);

  const updateTriage = (update: React.SetStateAction<Record<string, TaskTriageAction>>) => {
    tomorrowFlip.captureSnapshot();
    triageEdited.current = true;
    setTriageActions(update);
  };

  const setTaskAndChildrenTriage = (taskId: string, action: TaskTriageAction) => {
    const pendingChildren = (todayHierarchy.childrenByParentId.get(taskId) ?? [])
      .filter((child) => child.status === "pending");
    updateTriage((previous) => {
      const next = { ...previous, [taskId]: action };
      for (const child of pendingChildren) {
        next[child.id] = action;
      }
      return next;
    });
  };

  useEffect(() => {
    if (!isOpen || !user?.uid) return;
    // Reuse the live record already subscribed by useDayCycle when it is inside the hot window.
    if (cachedDayRecord) {
      setTargetDay({ dateId: targetDateId, loaded: true, record: cachedDayRecord });
      return;
    }
    setTargetDay({ dateId: targetDateId, loaded: false });
    return onSnapshot(
      doc(db, "users", user.uid, "dayRecords", targetDateId),
      (snapshot) => {
        setTargetDay({
          dateId: targetDateId,
          loaded: true,
          record: snapshot.exists() ? (snapshot.data() as DayRecord) : undefined,
        });
      },
      () =>
        setTargetDay({
          dateId: targetDateId,
          loaded: true,
          error: "This day’s priorities could not be loaded. Reopen the review to retry.",
        }),
    );
  }, [isOpen, user?.uid, targetDateId, cachedDayRecord]);

  const initializedKey = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen) {
      initializedKey.current = null;
      setDraftReadyKey(null);
      setExpandedSections((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }
    if (!reflectionsLoaded || !journalDraft.isReady || !user?.uid) return;
    const key = `${user.uid}:${targetDateId}`;
    if (initializedKey.current === key) return;
    const draft = localCache.get<ReviewDraft>(user.uid, `endDayDraft:${targetDateId}`);
    triageEdited.current = Boolean(draft?.triage && Object.keys(draft.triage).length);
    setTriageActions(triageEdited.current ? draft!.triage : restoreTaskTriage(queuedReview));
    setRitualDate(null);
    setExpandedSections((prev) => (Object.keys(prev).length === 0 ? prev : {}));
    initializedKey.current = key;
    setDraftReadyKey(key);
    setIsSubmitting(false);
    setIsClosing(false);
    setSubmitError(null);
    submittingRef.current = false;
  }, [isOpen, targetDateId, user?.uid, reflectionsLoaded, journalDraft.isReady, queuedReview]);

  useEffect(() => {
    if (isOpen && queuedReview && !triageEdited.current && draftReadyKey === `${user?.uid ?? ""}:${targetDateId}`) {
      setTriageActions(restoreTaskTriage(queuedReview));
    }
  }, [isOpen, queuedReview, draftReadyKey, user?.uid, targetDateId]);

  const keepTriageDraft = () => {
    if (user?.uid && draftReadyKey === `${user.uid}:${targetDateId}` && !isSubmitting && !isClosing) {
      // Persist only task triage in endDayDraft so journal text/rating stays unified in useDraftJournal & useReflections.
      localCache.set(user.uid, `endDayDraft:${targetDateId}`, { triage: triageActions });
    }
  };
  const keepTriageDraftRef = useRef(keepTriageDraft);
  keepTriageDraftRef.current = keepTriageDraft;
  useEffect(() => {
    if (!isOpen || isSubmitting || isClosing || draftReadyKey !== `${user?.uid ?? ""}:${targetDateId}`) return;
    const timer = window.setTimeout(() => keepTriageDraftRef.current(), 400);
    return () => window.clearTimeout(timer);
  }, [isOpen, user?.uid, targetDateId, triageActions, draftReadyKey, isSubmitting, isClosing]);

  const closeReview = () => {
    if (!isSubmitting && !reviewItemSaving && !isClosing) {
      keepTriageDraft();
      journalDraft.flushDraft();
      unifiedJournal.flushAutoSave();
      onClose();
    }
  };

  if (!isOpen) return null;

  const journal = unifiedJournal.content;
  const ratingValue = unifiedJournal.rating;
  const reviewedJournal = journalPatch(journal, ratingValue);

  const snapshot = buildDayReviewSummary({
    dateId: targetDateId,
    todayId,
    dayBoundaryHour: settings.dayBoundaryHour,
    sessions: reviewSessions,
    chillSessions: mergeBreakSessions(chillSessions, activeSession),
    tasks: todayTasks,
    habits: scheduledHabits,
    history: historyLogs,
    priorities: targetDayRecord?.topPriorities || [],
    rating: journalRatingOutOfFive(reviewedJournal) ?? 0,
    ratingScale: journalRatingScale(reviewedJournal),
    categories: allCategories,
  });
  const {
    totalFocusSeconds,
    totalChillSeconds,
    tasksPlanned,
    tasksCompleted,
    habitsTotal,
    habitsCompleted,
    topPrioritiesTotal,
    topPrioritiesCompleted,
    longestSessionSeconds,
    bestFocusHour,
    focusTimePerCategory,
  } = snapshot;
  const timeLeftMinutes = remainingWakingMinutesUntilDayEnd(targetDateId, settings, reviewClock);
  const statsLoading =
    chillLoading ||
    tasksLoading ||
    sessionsLoading ||
    habitsLoading ||
    templatesLoading ||
    savedHabitsLoading ||
    !reflectionsLoaded ||
    targetDay.dateId !== targetDateId ||
    !targetDay.loaded;
  const statsError =
    chillError ||
    tasksError ||
    sessionsError ||
    habitsError ||
    savedHabitsError ||
    reflectionsError ||
    targetDay.error;

  const seriesKeepingBoth = new Set(
    carried.filter((task) => effectiveTriage[task.id] === "carry-both").map(getTaskSeriesId),
  );
  const regularTasksTomorrow = new Map(
    tomorrowTasks.filter((task) => getOccurrenceDate(task) === tomorrowId).map((task) => [getTaskSeriesId(task), task]),
  );
  const collisionOwner = new Map<string, string>();
  for (const task of carried) {
    const seriesId = getTaskSeriesId(task);
    if (regularTasksTomorrow.has(seriesId) && !collisionOwner.has(seriesId)) {
      collisionOwner.set(seriesId, task.id);
    }
  }

  const allPendingKept =
    pendingTasks.length > 0 && pendingTasks.every((task) => (effectiveTriage[task.id] ?? "carry") === "keep");
  const allPendingCarried =
    pendingTasks.length > 0 && pendingTasks.every((task) => carriesTask(effectiveTriage[task.id] ?? "carry"));

  const handleKeepAll = () => {
    tomorrowFlip.captureSnapshot();
    updateTriage(buildBulkTaskTriage(pendingTasks, "keep"));
    toast.success("All unfinished tasks set to keep on today");
  };

  const handleCarryAll = () => {
    tomorrowFlip.captureSnapshot();
    updateTriage(buildBulkTaskTriage(pendingTasks, "carry", seriesKeepingBoth));
    toast.success("All unfinished tasks set to carry forward to tomorrow");
  };

  const resolveCarryCollision = (seriesId: string, action: "carry" | "carry-both") => {
    updateTriage((previous) => ({
      ...previous,
      ...Object.fromEntries(carried.filter((task) => getTaskSeriesId(task) === seriesId).map((task) => [task.id, action])),
    }));
  };

  const selectedTomorrowPriorities = optimisticTomorrowPriorities ?? tomorrowRecord?.topPriorities ?? [];

  const handleToggleTomorrowPriority = async (taskId: string) => {
    if (!tomorrowId || tomorrowPrioritiesSaving) return;
    const result = togglePriorityFamily(selectedTomorrowPriorities, taskId, tomorrowPriorityCandidates);
    setOptimisticTomorrowPriorities(result.next);
    setTomorrowPrioritiesSaving(true);
    try {
      await setTopPrioritiesForDate(tomorrowId, result.next);
    } catch (error) {
      setOptimisticTomorrowPriorities(null);
      toast.error(error instanceof Error ? error.message : "Could not save tomorrow’s priorities.");
    } finally {
      setTomorrowPrioritiesSaving(false);
    }
  };

  const handleQuickAddTomorrowTask = async (title: string) => {
    if (!tomorrowId) return;
    tomorrowFlip.captureSnapshot();
    await addTask({
      title,
      dateId: tomorrowId,
      segmentId: "",
      segmentName: "",
      order: tomorrowTasks.length,
    });
    toast.success("Added task for tomorrow.");
  };

  const handleFinishEndDay = async () => {
    if (submittingRef.current || reviewItemSaving || draftReadyKey !== `${user?.uid ?? ""}:${targetDateId}`) return;
    const uid = user?.uid;
    if (!uid) {
      setSubmitError("Sign in before saving your review.");
      return;
    }
    if (unifiedJournal.clearGuardPending) {
      setExpandedSections((prev) => ({ ...prev, reflection: true }));
      const guardMessage =
        "Your saved journal writing is protected against an accidental blank clear. Restore it or confirm clear inside Today’s journal before closing the day.";
      setSubmitError(guardMessage);
      toast.warning(guardMessage);
      return;
    }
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
      localCache.set(uid, `endDayDraft:${targetDateId}`, { triage: triageActions });
      // Prune any pre-picked priority whose unfinished task was moved back to keep/drop.
      if (tomorrowId && selectedTomorrowPriorities.length > 0) {
        const candidateIds = new Set(tomorrowPriorityCandidates.map((task) => task.id));
        const pruned = selectedTomorrowPriorities.filter((id) => candidateIds.has(id));
        if (pruned.length !== selectedTomorrowPriorities.length) {
          await setTopPrioritiesForDate(tomorrowId, pruned).catch((err) => {
            reportNonFatal('EndDayModal.pruneTomorrowPriorities', err);
          });
        }
      }
      const submitNowMs = Date.now();
      const freshFocusSnapshot = activeFocusForDayReview(activeSession, uid, submitNowMs);
      const focusToPersist =
        freshFocusSnapshot &&
        focusSecondsWithin(freshFocusSnapshot, reviewStart, reviewEnd) > 0 &&
        !sessions.some(
          (session) => session.id === freshFocusSnapshot.id && session.durationSeconds >= freshFocusSnapshot.durationSeconds,
        )
          ? freshFocusSnapshot
          : undefined;
      const savedFocusQueue = captureFocusQueueSnapshot(activeSession, new Date(submitNowMs).toISOString());
      const wasRunningFocus = activeSession?.status === "running" && activeSession.phase === "focus";
      // The dialog closes only after its full recovery intent is in IndexedDB.
      await queueDayReview(
        {
          dateId: targetDateId,
          tasks: pendingTasks,
          triage: effectiveTriage,
          snapshot,
          pausedFocus: focusToPersist,
          allowRunningFocus: wasRunningFocus,
          savedFocusQueue,
          ...(tomorrowId ? { tomorrowDateId: tomorrowId, tomorrowTopPrioritiesBefore: [...selectedTomorrowPriorities] } : {}),
          ...(ritualDate === targetDateId && ritualDate === activityDateId(new Date(), settings.dayBoundaryHour)
            ? { ritual: { dateId: ritualDate } }
            : {}),
          reflection: { ...reviewedJournal, createdAt: existingReflection?.createdAt },
        },
        assertTimersForReview,
      );
      if (journalDraft.hasDraft && !queuedReflection) journalDraft.clearDraft(journalDraft.draft);
      if (freshFocusSnapshot || activeSession?.elapsedSeconds === 0) {
        releaseActiveFocusForDayReview(activeSession);
      }
      if (savedFocusQueue) clearFocusQueue();
      setIsClosing(true);
      window.setTimeout(() => {
        onClose();
        fireDayCelebration();
        if (focusToPersist) {
          setPendingRatingSession({
            recordId: focusToPersist.id,
            alreadyPersisted: true,
            mode: focusToPersist.mode,
            phase: focusToPersist.phase,
            startedAt: focusToPersist.startedAt,
            endedAt: focusToPersist.endedAt,
            durationSeconds: focusToPersist.durationSeconds,
            targetDurationSeconds: focusToPersist.targetDurationSeconds,
            completed: false,
            focusCyclesCompleted: focusToPersist.focusCyclesCompleted,
            focusRunId: focusToPersist.focusRunId,
            activeIntervals: focusToPersist.activeIntervals,
            taskId: focusToPersist.taskId ?? null,
            taskTitle: focusToPersist.taskTitle ?? null,
            segmentId: focusToPersist.segmentId ?? null,
            segmentName: focusToPersist.segmentName ?? null,
            subject: focusToPersist.subject ?? null,
            categoryId: focusToPersist.categoryId ?? null,
            taskAttributions: focusToPersist.taskAttributions,
            habitAttributions: focusToPersist.habitAttributions,
            attributedDayId: focusToPersist.attributedDayId,
            notes: focusToPersist.notes,
            distractions: focusToPersist.distractions,
          });
          setLocation("/focus");
          toast.success("Day closed & focus session saved.", {
            description: "Add your session notes and review in Focus.",
            duration: 6000,
          });
        } else {
          toast.success("Day complete. Every effort counts.", {
            description: "Rest well. Bring what you learned into your next day.",
            duration: 6000,
          });
        }
      }, 360);
      toast.success("Review kept safely on this device. Your day is saving in the background.");
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "Could not keep your review safely. Your draft is still available; please retry.",
      );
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
    kind: "end",
  });
  const endTimingLabel = formatVarianceLabel(endTimingPreview.varianceMinutes, endTimingPreview.status);
  let startedClockText = "";
  if (targetDayRecord?.startedAt) {
    try {
      startedClockText = format(new Date(targetDayRecord.startedAt), "HH:mm");
    } catch {}
  }
  const startVarianceLabel =
    targetDayRecord?.startVarianceMinutes != null
      ? formatVarianceLabel(targetDayRecord.startVarianceMinutes, targetDayRecord.startStatus)
      : "";

  const setSectionOpen = (id: DayReviewSectionKey, open: boolean) => {
    setExpandedSections((prev) => ({ ...prev, [id]: open }));
  };

  const triageCounts = { carry: 0, keep: 0, drop: 0 };
  for (const task of pendingTasks) {
    const tone = resolveTaskTriageVisualTone(effectiveTriage[task.id]);
    triageCounts[tone] += 1;
  }

  const summaryPreview = formatSummarySectionPreview({
    sessionsLoading,
    sessionsError,
    focusLabel: formatDurationSeconds(totalFocusSeconds),
    tasksLoading,
    tasksError,
    tasksCompleted,
    tasksPlanned,
    untrackedLabel:
      !sessionsLoading && !sessionsError && !chillLoading && !chillError && wakingTimeline
        ? formatDurationMinutes(wakingTimeline.untrackedMinutes)
        : null,
  });

  const unfinishedPreview = formatUnfinishedTasksPreview({
    loading: tasksLoading,
    error: tasksError,
    pendingCount: pendingTasks.length,
    completedCount: completedTasks.length,
    triageCounts,
  });

  const ratingPreview = formatDayRatingPreview({
    rating: ratingValue,
    maxStars: journal.method.stars,
  });

  const reflectionPreview = formatReflectionPreview({
    answeredPrompts: countAnsweredPrompts(journal),
    totalPrompts: journal.method.prompts.length,
    words: countJournalWords(journal),
    protectedClear: unifiedJournal.clearGuardPending,
  });

  const tomorrowPreview = formatTomorrowTasksPreview({
    total: tomorrowRows.length,
    carriedCount: carried.length,
  });

  const tomorrowPrioritiesPreview = formatTomorrowPrioritiesPreview({
    selectedCount: countPriorityFamilies(selectedTomorrowPriorities, tomorrowPriorityCandidates),
    candidateCount: tomorrowPriorityCandidates.length,
  });

  const calendarPreview = formatCalendarSectionPreview({
    isClosedWithCross: Boolean(hasGoalCalendarCross(targetDayRecord)),
    isClosedWithoutCross: targetDayRecord?.status === "closed" && !hasGoalCalendarCross(targetDayRecord),
    isPreparedToday: ritualDate === targetDateId && targetDateId === todayId,
    hasPending: Boolean(queuedReview),
  });

  const renderJournalStatus = () => {
    if (!reflectionsLoaded || !journalDraft.isReady) return "Loading journal…";
    if (unifiedJournal.clearGuardPending) return "Saved writing protected · undo or confirm clear";
    if (unifiedJournal.autoSaveState === "pending" || unifiedJournal.autoSaveState === "saving") return "Saving…";
    if (unifiedJournal.autoSaveState === "error") return "Saved on this device · waiting to sync";
    if (unifiedJournal.autoSaveState === "saved" || existingReflection) return "Synced with Today’s journal";
    return "Saves automatically & syncs with Today’s journal";
  };

  const sections: Record<DayReviewSectionKey, React.ReactNode> = {
    summary: (
      <DayReviewSection
        title="Focus & Productivity"
        icon={Sparkles}
        tone="primary"
        summary={summaryPreview}
        open={expandedSections.summary ?? false}
        onOpenChange={(open) => setSectionOpen("summary", open)}
      >
        {/* These cards reuse Today’s simple labels and timer colors for quick scanning. */}
        <div className="end-day-metrics-grid grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5">
          <DayReviewMetric
            icon={Timer}
            tone="focus"
            label="Focus"
            value={sessionsLoading ? "…" : sessionsError ? "—" : formatDurationSeconds(totalFocusSeconds)}
            detail={
              sessionsError
                ? "Focus sessions unavailable"
                : `${snapshot.sessionsCount} ${snapshot.sessionsCount === 1 ? "session" : "sessions"}`
            }
          />
          <DayReviewMetric
            icon={Coffee}
            tone="break"
            label="Break"
            value={chillLoading ? "…" : chillError ? "—" : formatDurationSeconds(totalChillSeconds ?? 0)}
            detail={chillError ? "Break records unavailable" : "Recorded rest"}
          />
          <DayReviewMetric
            icon={CheckCircle2}
            tone="success"
            label="Tasks done"
            value={tasksLoading ? "…" : tasksError ? "—" : `${tasksCompleted}/${tasksPlanned}`}
            detail={
              tasksError
                ? "Task records unavailable"
                : tasksPlanned
                  ? `${Math.round((tasksCompleted / tasksPlanned) * 100)}% completed`
                  : "No tasks"
            }
          />
          <DayReviewMetric
            icon={Flame}
            label="Habits"
            value={
              habitsLoading || templatesLoading || savedHabitsLoading
                ? "…"
                : habitsError || savedHabitsError
                  ? "—"
                  : `${habitsCompleted}/${habitsTotal}`
            }
            detail={habitsTotal ? `${Math.round((habitsCompleted / habitsTotal) * 100)}% completed` : "No scheduled habits"}
          />
          <DayReviewMetric
            icon={Target}
            tone="primary"
            label="Top priorities"
            value={targetDay.dateId === targetDateId && targetDay.loaded ? `${topPrioritiesCompleted}/${topPrioritiesTotal}` : "…"}
            detail={topPrioritiesTotal ? `${Math.round((topPrioritiesCompleted / topPrioritiesTotal) * 100)}% completed` : "None selected"}
          />
          <DayReviewMetric
            icon={Flame}
            tone="amber"
            label="Peak sprint"
            value={longestSessionSeconds > 0 ? formatDurationSeconds(longestSessionSeconds) : "0m"}
            detail={bestFocusHour !== null ? `Best hour: ${formatShortClock(`${String(bestFocusHour).padStart(2, "0")}:00`, settings.timeFormat)}` : "No focus session yet"}
          />
          <DayReviewMetric
            icon={Clock}
            label="Estimate left"
            value={
              tasksLoading || sessionsLoading
                ? "…"
                : tasksError || sessionsError
                  ? "—"
                  : formatDurationMinutes(planningInsights?.adjustedRemainingMinutes ?? 0)
            }
            detail="For unfinished tasks"
          />
          <DayReviewMetric
            icon={Clock}
            tone="sky"
            label="Time left"
            value={timeLeftMinutes === null ? "—" : formatDurationMinutes(timeLeftMinutes)}
            detail={timeLeftMinutes === null ? "Set a day end time" : "Before scheduled day end"}
          />
          <DayReviewMetric
            icon={Hourglass}
            tone="amber"
            label="Untracked"
            value={
              sessionsLoading || sessionsError || chillLoading || chillError
                ? "…"
                : formatDurationMinutes(wakingTimeline?.untrackedMinutes ?? 0)
            }
            detail="Of waking time"
          />
          <DayReviewMetric
            icon={Sunrise}
            tone="violet"
            label="Day spent"
            value={formatDurationMinutes(wakingTimeline?.elapsedWakingMinutes ?? 0)}
            detail={targetDayRecord?.startedAt ? "Since day start" : "Since planned wake time"}
          />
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
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: resolved.color }} />
                  <span>{resolved.displayLabel}:</span>
                  <strong className="font-mono font-bold tabular-nums text-foreground">{Math.round(secs / 60)}m</strong>
                </span>
              );
            })}
          </div>
        )}
      </DayReviewSection>
    ),

    unfinished: (
      <DayReviewSection
        title="Tasks for this day"
        icon={CheckCircle2}
        tone="amber"
        summary={unfinishedPreview}
        open={expandedSections.unfinished ?? false}
        onOpenChange={(open) => setSectionOpen("unfinished", open)}
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
          <span className="text-[11px] text-muted-foreground tabular-nums sm:text-xs">
            {pendingTasks.length} unfinished · {completedTasks.length} completed
          </span>
          {pendingTasks.length > 0 && (
            <div className="grid w-full grid-cols-2 gap-1.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
              <button
                type="button"
                aria-pressed={allPendingKept}
                onClick={handleKeepAll}
                className={cn(
                  "neu-control flex min-h-8 min-w-0 items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold whitespace-nowrap transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:active:scale-100 sm:min-h-9 sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs",
                  allPendingKept
                    ? "border-amber-500/60 bg-amber-500/20 text-amber-800 dark:text-amber-200"
                    : "border-amber-500/35 bg-amber-500/12 text-amber-800 hover:bg-amber-500/20 dark:text-amber-300",
                )}
              >
                <Calendar className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                <span className="truncate">Keep All on Today</span>
              </button>
              <button
                type="button"
                aria-pressed={allPendingCarried}
                onClick={handleCarryAll}
                className={cn(
                  "neu-control flex min-h-8 min-w-0 items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold whitespace-nowrap transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:active:scale-100 sm:min-h-9 sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs",
                  allPendingCarried
                    ? "border-sky-500/60 bg-sky-500/20 text-sky-800 dark:text-sky-200"
                    : "border-sky-500/35 bg-sky-500/12 text-sky-700 hover:bg-sky-500/20 dark:text-sky-300",
                )}
              >
                <Sun className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                <span className="truncate">Carry All to Tomorrow</span>
              </button>
            </div>
          )}
        </div>

        {tasksLoading ? (
          <p role="status" className="text-xs text-muted-foreground">
            Loading tasks…
          </p>
        ) : (
          !tasksError &&
          orderedDayTasks.length === 0 && (
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center gap-3">
              <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-500 shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-foreground">No tasks to review</p>
                <p className="text-[11px] text-muted-foreground">
                  There are no unfinished or completed tasks for this date.
                </p>
              </div>
            </div>
          )
        )}

        {taskTransitionPending && (
          <p role="status" className="sr-only">
            Saving task status…
          </p>
        )}

        {orderedDayTasks.length > 0 && (() => {
          const renderReviewTaskCard = (task: (typeof orderedDayTasks)[number]) => {
            const completed = task.status === "finished";
            const isCompleting = completion.isCompleting(task.id);
            const isReopening = completion.isReopening(task.id);
            const visualCompleted = (completed && !isReopening) || isCompleting;
            const currentAction = effectiveTriage[task.id] ?? "carry";
            const triageTone = resolveTaskTriageVisualTone(currentAction);
            const categoryParent = task.parentTaskId ? allTasksById.get(task.parentTaskId) : undefined;
            const category = allCategories.find((c) => c.id === (categoryParent ? categoryParent.categoryId : task.categoryId));
            const seriesId = getTaskSeriesId(task);
            const collision =
              collisionOwner.get(seriesId) === task.id ? regularTasksTomorrow.get(seriesId) : undefined;
            const keepBoth = seriesKeepingBoth.has(seriesId);
            const linkedChildren = (todayHierarchy.childrenByParentId.get(task.id) ?? [])
              .filter((child) => child.status === "pending" || child.status === "finished");
            const effectiveEstimate = computeEffectiveEstimateMinutes(task, linkedChildren).effectiveEstimatedMinutes;

            // Pending cards rely on their semantic wash + active triage button; only completed cards keep a Done badge.
            const hasDetail = Boolean(effectiveEstimate > 0 || visualCompleted || linkedChildren.length > 0);

            return (
              <DayReviewItem
                key={task.id}
                title={task.title}
                notes={task.notes}
                completed={visualCompleted}
                completing={isCompleting}
                reopening={isReopening}
                triage={triageTone}
                flipId={task.id}
                flipGroup={completed ? "done" : "pending"}
                detail={
                  hasDetail ? (
                    <span className="inline-flex items-center gap-1.5">
                      {linkedChildren.length > 0 && (
                        <span className="rounded-md bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-foreground/80">
                          {linkedChildren.filter((c) => c.status === "finished").length}/{linkedChildren.length} sub
                        </span>
                      )}
                      {effectiveEstimate > 0 ? (
                        <span className="font-mono tabular-nums">~{effectiveEstimate}m</span>
                      ) : null}
                      {visualCompleted && (
                        <span
                          className={cn(
                            "inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold",
                            DONE_BADGE_CLASS,
                          )}
                        >
                          Done
                        </span>
                      )}
                    </span>
                  ) : undefined
                }
                marker={
                  <>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={visualCompleted}
                      aria-label={visualCompleted ? `Reopen ${task.title}` : `Complete ${task.title}`}
                      aria-disabled={completion.isSaving(task.id) || tasksLoading || Boolean(tasksError)}
                      className="task-completion-checkbox completion-checkbox touch-target-expand size-5 shrink-0 self-center aria-disabled:opacity-60 sm:size-6"
                      onClick={(event) => {
                        if (submittingRef.current || tasksLoading || tasksError || completion.isSaving(task.id)) return;
                        const nextStatus = completed ? "pending" : "finished";
                        completion.toggleCompletion(task.id, completed, event.currentTarget, async () => {
                          tasksFlip.captureSnapshot();
                          tomorrowFlip.captureSnapshot();
                          await setTaskStatus(task.id, nextStatus);
                        });
                      }}
                    >
                      <Check aria-hidden="true" />
                    </button>
                    {category && (
                      <span
                        aria-hidden="true"
                        className="size-2 shrink-0 self-center rounded-full"
                        style={{ backgroundColor: category.color }}
                      />
                    )}
                  </>
                }
                actions={
                  !visualCompleted && (
                    <div className="min-w-0 space-y-2">
                      <div
                        role="group"
                        aria-label={`Unfinished task decision for ${task.title}`}
                        className="flex flex-wrap gap-1 sm:gap-1.5"
                      >
                        <TriageButton
                          tone="keep"
                          selected={currentAction === "keep"}
                          onClick={() => setTaskAndChildrenTriage(task.id, "keep")}
                        >
                          <Calendar aria-hidden="true" className="size-3.5" />
                          Keep on this date
                        </TriageButton>
                        <TriageButton
                          tone="carry"
                          selected={carriesTask(currentAction)}
                          onClick={() => setTaskAndChildrenTriage(task.id, keepBoth ? "carry-both" : "carry")}
                        >
                          <Sun aria-hidden="true" className="size-3.5" />
                          Tomorrow
                        </TriageButton>
                        <TriageButton
                          tone="drop"
                          selected={currentAction === "drop"}
                          onClick={() => setTaskAndChildrenTriage(task.id, "drop")}
                        >
                          <XCircle aria-hidden="true" className="size-3.5" />
                          Drop
                        </TriageButton>
                      </div>
                      {collision && (
                        <div
                          role="group"
                          aria-label={`Tomorrow’s recurring task conflict for ${collision.title}`}
                          className="space-y-2 rounded-xl border border-border/70 bg-background/45 p-2.5"
                        >
                          <p className="break-words text-xs text-muted-foreground">
                            “{collision.title}” already repeats tomorrow.
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            <TriageButton
                              tone="carry"
                              selected={!keepBoth}
                              onClick={() => resolveCarryCollision(seriesId, "carry")}
                            >
                              Use carried task
                            </TriageButton>
                            <TriageButton
                              tone="keep"
                              selected={keepBoth}
                              onClick={() => resolveCarryCollision(seriesId, "carry-both")}
                            >
                              Keep both
                            </TriageButton>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                }
              >
                {linkedChildren.length > 0 && (
                  <ul
                    aria-label={`Subtasks for ${task.title}`}
                    className="day-review-subtasks mt-1.5 space-y-1.5 border-l-2 border-border/60 pl-2.5 sm:mt-2.5 sm:space-y-2 sm:pl-3"
                  >
                    {linkedChildren.map((child) => {
                      const childCompleted = child.status === "finished";
                      const childCompleting = completion.isCompleting(child.id);
                      const childReopening = completion.isReopening(child.id);
                      const childVisualCompleted = (childCompleted && !childReopening) || childCompleting;
                      const childAction = effectiveTriage[child.id] ?? "carry";
                      return (
                        <li
                          key={child.id}
                          className={cn(
                            "rounded-xl border border-border/60 bg-background/45 p-2 text-[11.5px] transition-colors sm:p-2.5 sm:text-xs",
                            childVisualCompleted && "opacity-75",
                          )}
                        >
                          <div className="flex min-w-0 items-start gap-2">
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={childVisualCompleted}
                              aria-label={childVisualCompleted ? `Reopen ${child.title}` : `Complete ${child.title}`}
                              aria-disabled={completion.isSaving(child.id) || tasksLoading || Boolean(tasksError)}
                              className="task-completion-checkbox completion-checkbox touch-target-expand mt-0.5 size-4 shrink-0 aria-disabled:opacity-60 sm:size-5"
                              onClick={(event) => {
                                if (submittingRef.current || tasksLoading || tasksError || completion.isSaving(child.id)) return;
                                const nextStatus = childCompleted ? "pending" : "finished";
                                completion.toggleCompletion(child.id, childCompleted, event.currentTarget, async () => {
                                  tasksFlip.captureSnapshot();
                                  tomorrowFlip.captureSnapshot();
                                  await setTaskStatus(child.id, nextStatus);
                                });
                              }}
                            >
                              <Check aria-hidden="true" />
                            </button>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span
                                  className={cn(
                                    "flex min-w-0 items-center gap-1.5 font-medium text-foreground break-words",
                                    childVisualCompleted && "line-through text-muted-foreground",
                                  )}
                                >
                                  <span className="break-words">{child.title}</span>
                                </span>
                                <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] text-muted-foreground">
                                  {child.estimatedMinutes ? `~${child.estimatedMinutes}m` : null}
                                  {childVisualCompleted && (
                                    <span className={cn("rounded border px-1 py-0.5 text-[10px] font-semibold", DONE_BADGE_CLASS)}>
                                      Done
                                    </span>
                                  )}
                                </span>
                              </div>
                              {!childVisualCompleted && (
                                <div
                                  role="group"
                                  aria-label={`Subtask decision for ${child.title}`}
                                  className="mt-1.5 flex flex-wrap gap-1 sm:mt-2"
                                >
                                  <TriageButton
                                    tone="keep"
                                    selected={childAction === "keep"}
                                    onClick={() => updateTriage((previous) => ({ ...previous, [child.id]: "keep" }))}
                                  >
                                    <Calendar aria-hidden="true" className="size-3" />
                                    Keep
                                  </TriageButton>
                                  <TriageButton
                                    tone="carry"
                                    selected={carriesTask(childAction)}
                                    onClick={() => updateTriage((previous) => ({ ...previous, [child.id]: "carry" }))}
                                  >
                                    <Sun aria-hidden="true" className="size-3" />
                                    Tomorrow
                                  </TriageButton>
                                  <TriageButton
                                    tone="drop"
                                    selected={childAction === "drop"}
                                    onClick={() => updateTriage((previous) => ({ ...previous, [child.id]: "drop" }))}
                                  >
                                    <XCircle aria-hidden="true" className="size-3" />
                                    Drop
                                  </TriageButton>
                                </div>
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </DayReviewItem>
            );
          };

          // Two sibling masonry grids share one FLIP container so CSS columns pack tightly while pending↔completed moves stay animated.
          return (
            <div ref={tasksFlip.containerRef} className="space-y-3">
              {rootPendingTasks.length > 0 && (
                <DayReviewGrid>{rootPendingTasks.map(renderReviewTaskCard)}</DayReviewGrid>
              )}
              {rootPendingTasks.length > 0 && rootCompletedTasks.length > 0 && (
                <div className="flex items-center gap-2.5 pt-1" role="separator" aria-label="Completed tasks">
                  <span className="h-px flex-1 bg-border/60" />
                  <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground tabular-nums">
                    Completed · {completedTasks.length}
                  </span>
                  <span className="h-px flex-1 bg-border/60" />
                </div>
              )}
              {rootCompletedTasks.length > 0 && (
                <DayReviewGrid>{rootCompletedTasks.map(renderReviewTaskCard)}</DayReviewGrid>
              )}
            </div>
          );
        })()}
      </DayReviewSection>
    ),

    rating: journal.method.stars ? (
      <DayReviewSection
        title="Day rating"
        icon={Star}
        tone="amber"
        summary={ratingPreview}
        open={expandedSections.rating ?? false}
        onOpenChange={(open) => setSectionOpen("rating", open)}
      >
        <JournalRatingRow
          value={ratingValue}
          max={journal.method.stars}
          onChange={unifiedJournal.handleRatingChange}
        />
      </DayReviewSection>
    ) : null,

    reflection: (
      <DayReviewSection
        title="Today’s journal"
        icon={BookOpen}
        tone="primary"
        summary={reflectionPreview}
        badge={
          unifiedJournal.clearGuardPending ? (
            <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
              Protected
            </span>
          ) : undefined
        }
        open={expandedSections.reflection ?? false}
        onOpenChange={(open) => setSectionOpen("reflection", open)}
      >
        <section className="space-y-2 sm:space-y-3" onKeyDown={unifiedJournal.handleKeyDown}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-foreground">{journal.method.name}</h3>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground" aria-live="polite">
              {(unifiedJournal.autoSaveState === "pending" || unifiedJournal.autoSaveState === "saving") && (
                <LoaderCircle className="h-3 w-3 animate-spin text-primary" aria-hidden="true" />
              )}
              {(unifiedJournal.autoSaveState === "saved" || (existingReflection && !unifiedJournal.clearGuardPending)) &&
                unifiedJournal.autoSaveState !== "pending" &&
                unifiedJournal.autoSaveState !== "saving" &&
                unifiedJournal.autoSaveState !== "error" && (
                  <Check className="h-3 w-3 text-emerald-500" aria-hidden="true" />
                )}
              {(unifiedJournal.autoSaveState === "error" || unifiedJournal.clearGuardPending) && (
                <CloudOff className="h-3 w-3 text-amber-500" aria-hidden="true" />
              )}
              <span>{renderJournalStatus()}</span>
            </span>
          </div>

          <JournalRecoveryToolbar
            canUndo={unifiedJournal.canUndo}
            canRedo={unifiedJournal.canRedo}
            snapshots={unifiedJournal.snapshots}
            clearGuardPending={unifiedJournal.clearGuardPending}
            disabled={!reflectionsLoaded || !journalDraft.isReady || isSubmitting}
            onUndo={() => {
              if (unifiedJournal.undo()) toast.info("Reverted last journal change.");
            }}
            onRedo={() => {
              if (unifiedJournal.redo()) toast.info("Restored undone change.");
            }}
            onRestoreSnapshot={(snap) => {
              unifiedJournal.restoreSnapshot(snap);
              toast.success("Snapshot restored to journal.");
            }}
            onRestoreLatest={() => {
              if (unifiedJournal.restoreLatestSnapshot()) toast.success("Previous journal writing restored.");
            }}
            onConfirmClear={() => {
              unifiedJournal.confirmClearEntry();
              toast.info("Journal cleared. Earlier text stays available in History.");
            }}
          />

          <JournalPrompts content={journal} onChange={unifiedJournal.handleContentChange} />
        </section>
      </DayReviewSection>
    ),

    calendar: (
      <DayReviewSection
        title="Goal Calendar"
        icon={Calendar}
        tone="amber"
        summary={calendarPreview}
        open={expandedSections.calendar ?? false}
        onOpenChange={(open) => setSectionOpen("calendar", open)}
      >
        <section aria-label="Goal Calendar">
          <GoalCalendarDayReview>
            <GoalCalendarExperience
              key={targetDateId}
              compact
              reviewDate={targetDateId}
              preparedDate={ritualDate === todayId ? ritualDate : null}
              onPrepare={(date) => {
                if (date === targetDateId) setRitualDate(date);
              }}
              onReset={() => setRitualDate(null)}
            />
          </GoalCalendarDayReview>
        </section>
      </DayReviewSection>
    ),

    tomorrow: (
      <DayReviewSection
        title="Tomorrow’s tasks"
        icon={Sun}
        tone="sky"
        summary={tomorrowPreview}
        open={expandedSections.tomorrow ?? false}
        onOpenChange={(open) => setSectionOpen("tomorrow", open)}
      >
        {rootTomorrowRows.length ? (
          <DayReviewGrid ref={tomorrowFlip.containerRef}>
            {rootTomorrowRows.map(({ task, carry }) => {
              const linkedChildren = tomorrowHierarchy.childrenByParentId.get(task.id) ?? [];
              const completed = task.status === "finished";
              const isCompleting = completion.isCompleting(task.id);
              const isReopening = completion.isReopening(task.id);
              const visualCompleted = (completed && !isReopening) || isCompleting;
              const parentRef = task.parentTaskId ? allTasksById.get(task.parentTaskId) : undefined;
              const category = allCategories.find((c) => c.id === (parentRef ? parentRef.categoryId : task.categoryId));
              const parentRefTitle = parentRef && !parentRef.deletedAt ? parentRef.title : undefined;
              return (
                <DayReviewItem
                  key={task.id}
                  title={task.title}
                  notes={task.notes}
                  completed={visualCompleted}
                  completing={isCompleting}
                  reopening={isReopening}
                  triage={carry ? "carry" : undefined}
                  flipId={task.id}
                  flipGroup={carry ? "carried" : "planned"}
                  marker={
                    <>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={visualCompleted}
                        aria-label={visualCompleted ? `Reopen ${task.title}` : `Complete ${task.title}`}
                        aria-disabled={completion.isSaving(task.id) || tasksLoading || Boolean(tasksError)}
                        className="task-completion-checkbox completion-checkbox touch-target-expand size-5 shrink-0 self-center aria-disabled:opacity-60 sm:size-6"
                        onClick={(event) => {
                          if (submittingRef.current || tasksLoading || tasksError || completion.isSaving(task.id)) return;
                          const nextStatus = completed ? "pending" : "finished";
                          completion.toggleCompletion(task.id, completed, event.currentTarget, async () => {
                            tasksFlip.captureSnapshot();
                            tomorrowFlip.captureSnapshot();
                            await setTaskStatus(task.id, nextStatus);
                          });
                        }}
                      >
                        <Check aria-hidden="true" />
                      </button>
                      {category && (
                        <span
                          aria-hidden="true"
                          className="size-2 shrink-0 self-center rounded-full"
                          style={{ backgroundColor: category.color }}
                        />
                      )}
                    </>
                  }
                  detail={
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      {parentRefTitle && (
                        <span className="rounded-md bg-muted/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                          Subtask of “{parentRefTitle}”
                        </span>
                      )}
                      {linkedChildren.length > 0 && (
                        <span className="rounded-md bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-foreground/80">
                          {linkedChildren.length} sub
                        </span>
                      )}
                      {carry ? (
                        <span className="inline-flex items-center rounded-md border border-sky-500/30 bg-sky-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                          Carry forward
                        </span>
                      ) : task.scheduledTime ? (
                        <span>{formatTaskTime(task.scheduledTime)}</span>
                      ) : null}
                    </span>
                  }
                  actions={
                    !visualCompleted && (
                      <div className="flex flex-wrap gap-1.5">
                        <TriageButton
                          tone="drop"
                          selected={false}
                          onClick={() => {
                            if (carry) {
                              setTaskAndChildrenTriage(task.id, "drop");
                            } else {
                              tomorrowFlip.captureSnapshot();
                              void setTaskStatus(task.id, "dropped").catch((error) => {
                                toast.error(error instanceof Error ? error.message : "Could not drop this task.");
                              });
                            }
                          }}
                        >
                          <XCircle aria-hidden="true" className="size-3.5" />
                          Drop
                        </TriageButton>
                      </div>
                    )
                  }
                >
                  {linkedChildren.length > 0 && (
                    <ul
                      aria-label={`Subtasks for ${task.title}`}
                      className="day-review-subtasks mt-1.5 space-y-1.5 border-l-2 border-border/60 pl-2.5 sm:mt-2.5 sm:space-y-2 sm:pl-3"
                    >
                      {linkedChildren.map((child) => {
                        const childEntry = tomorrowRowMap.get(child.id);
                        const childCarry = Boolean(childEntry?.carry);
                        const childCompleted = child.status === "finished";
                        const childCompleting = completion.isCompleting(child.id);
                        const childReopening = completion.isReopening(child.id);
                        const childVisualCompleted = (childCompleted && !childReopening) || childCompleting;
                        const childCategory = allCategories.find((c) => c.id === (task.categoryId ?? child.categoryId));
                        return (
                          <li
                            key={child.id}
                            className="rounded-xl border border-border/60 bg-background/45 p-2 text-[11.5px] sm:p-2.5 sm:text-xs"
                          >
                            <div className="flex min-w-0 items-start gap-2">
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={childVisualCompleted}
                                aria-label={childVisualCompleted ? `Reopen ${child.title}` : `Complete ${child.title}`}
                                aria-disabled={completion.isSaving(child.id) || tasksLoading || Boolean(tasksError)}
                                className="task-completion-checkbox completion-checkbox touch-target-expand mt-0.5 size-4 shrink-0 aria-disabled:opacity-60 sm:size-5"
                                onClick={(event) => {
                                  if (submittingRef.current || tasksLoading || tasksError || completion.isSaving(child.id)) return;
                                  const nextStatus = childCompleted ? "pending" : "finished";
                                  completion.toggleCompletion(child.id, childCompleted, event.currentTarget, async () => {
                                    tasksFlip.captureSnapshot();
                                    tomorrowFlip.captureSnapshot();
                                    await setTaskStatus(child.id, nextStatus);
                                  });
                                }}
                              >
                                <Check aria-hidden="true" />
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <span
                                    className={cn(
                                      "flex min-w-0 items-center gap-1.5 font-medium text-foreground break-words",
                                      childVisualCompleted && "line-through text-muted-foreground",
                                    )}
                                  >
                                    {childCategory && (
                                      <span
                                        aria-hidden="true"
                                        className="size-1.5 shrink-0 rounded-full"
                                        style={{ backgroundColor: childCategory.color }}
                                      />
                                    )}
                                    <span className="break-words">{child.title}</span>
                                  </span>
                                  <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] text-muted-foreground">
                                    {childCarry && (
                                      <span className="rounded border border-sky-500/30 bg-sky-500/12 px-1 py-0.5 font-sans text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                                        Carry forward
                                      </span>
                                    )}
                                    {child.estimatedMinutes ? `~${child.estimatedMinutes}m` : null}
                                  </span>
                                </div>
                                {!childVisualCompleted && (
                                  <div className="mt-1.5 flex flex-wrap gap-1">
                                    <TriageButton
                                      tone="drop"
                                      selected={false}
                                      onClick={() => {
                                        if (childCarry) {
                                          updateTriage((previous) => ({ ...previous, [child.id]: "drop" }));
                                        } else {
                                          tomorrowFlip.captureSnapshot();
                                          void setTaskStatus(child.id, "dropped").catch((error) => {
                                            toast.error(error instanceof Error ? error.message : "Could not drop this subtask.");
                                          });
                                        }
                                      }}
                                    >
                                      <XCircle aria-hidden="true" className="size-3" />
                                      Drop
                                    </TriageButton>
                                  </div>
                                )}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </DayReviewItem>
              );
            })}
          </DayReviewGrid>
        ) : (
          <p className="text-xs text-muted-foreground">No tasks planned for tomorrow.</p>
        )}
      </DayReviewSection>
    ),

    tomorrowPriorities: tomorrowId ? (
      <DayReviewSection
        title="Tomorrow’s top priorities"
        icon={Target}
        tone="primary"
        summary={tomorrowPrioritiesPreview}
        open={expandedSections.tomorrowPriorities ?? false}
        onOpenChange={(open) => setSectionOpen("tomorrowPriorities", open)}
      >
        <TomorrowPrioritiesPicker
          tomorrowDateId={tomorrowId}
          tasks={tomorrowPriorityCandidates}
          carriedTaskIds={carriedTaskIdSet}
          selectedPriorities={selectedTomorrowPriorities}
          onTogglePriority={handleToggleTomorrowPriority}
          onQuickAddTask={handleQuickAddTomorrowTask}
          categories={allCategories}
          saving={tomorrowPrioritiesSaving}
        />
      </DayReviewSection>
    ) : null,

    goals: (
      <DayReviewGoals
        open={expandedSections.goals ?? false}
        onOpenChange={(open) => setSectionOpen("goals", open)}
      />
    ),

    challenges: (
      <DayReviewChallenges
        key={targetDateId}
        dateId={targetDateId}
        todayId={todayId}
        onBusyChange={setChallengeSaving}
        open={expandedSections.challenges ?? false}
        onOpenChange={(open) => setSectionOpen("challenges", open)}
      />
    ),

    promises: (
      <DayReviewPromises
        key={targetDateId}
        open={expandedSections.promises ?? false}
        onOpenChange={(open) => setSectionOpen("promises", open)}
      />
    ),

    habits: (
      <DayReviewHabits
        habits={scheduledHabits}
        history={historyLogs}
        dateId={targetDateId}
        todayId={todayId}
        loading={habitsLoading || templatesLoading || savedHabitsLoading}
        error={habitsError || savedHabitsError}
        onUpdate={updateHistoryState}
        onBusyChange={setHabitSaving}
        open={expandedSections.habits ?? false}
        onOpenChange={(open) => setSectionOpen("habits", open)}
      />
    ),
  };

  const renderedSections = settings.dayReviewSections.filter((id) => Boolean(sections[id]));
  const expandedCount = renderedSections.filter((id) => Boolean(expandedSections[id])).length;
  const allExpanded = renderedSections.length > 0 && expandedCount === renderedSections.length;

  const toggleExpandAll = () => {
    if (allExpanded) {
      setExpandedSections({});
      return;
    }
    const next: Partial<Record<DayReviewSectionKey, boolean>> = {};
    for (const id of renderedSections) next[id] = true;
    setExpandedSections(next);
  };

  return (
    <EveningReviewShell open={isOpen} onClose={closeReview} busy={isSubmitting || reviewItemSaving} closing={isClosing}>
      <div className="app-popup-surface end-day-panel neu-panel relative my-auto w-full max-w-4xl max-h-[92dvh] flex flex-col rounded-2xl border border-border/80 bg-card shadow-2xl overflow-hidden select-none sm:rounded-3xl">
        {/* ── Sticky Header ── */}
        <ResponsivePopup.Header className="day-review-header shrink-0 flex items-start justify-between gap-2 px-3 py-2.5 border-b border-border/50 bg-card/95 surface-tint sm:items-center sm:px-6 sm:py-4">
          <div className="flex items-start gap-2 min-w-0 sm:items-center sm:gap-3">
            <div className="p-1.5 rounded-xl bg-indigo-500/15 text-indigo-400 shadow-xs shrink-0 sm:p-2.5 sm:rounded-2xl">
              <MoonStar className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
                <h2 className="text-sm font-bold text-foreground tracking-tight sm:text-lg">Day Closure</h2>
                <p className="text-[11px] text-muted-foreground sm:text-xs">{formattedDate}</p>
              </div>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] leading-tight text-muted-foreground tabular-nums sm:gap-x-2 sm:text-[11px]">
                {startedClockText && (
                  <>
                    <span>
                      Started {startedClockText}
                      {startVarianceLabel ? ` (${startVarianceLabel})` : ""}
                    </span>
                    <span aria-hidden="true" className="hidden sm:inline">·</span>
                  </>
                )}
                <span>
                  Expected close {endTimingPreview.expectedTime} ({endTimingPreview.graceMinutes}m grace)
                </span>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span
                  className={
                    endTimingPreview.status === "on_time"
                      ? "font-semibold text-emerald-600 dark:text-emerald-400"
                      : "font-semibold text-amber-600 dark:text-amber-400"
                  }
                >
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
            className="neu-control flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors sm:h-10 sm:w-10"
          >
            <X className="w-4 h-4" />
          </button>
        </ResponsivePopup.Header>

        {/* ── Scrollable Body ── */}
        <ResponsivePopup.Body
          ref={(node) => {
            if (node) node.inert = isSubmitting || draftReadyKey !== `${user?.uid ?? ""}:${targetDateId}`;
          }}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2.5 sm:p-6"
        >
          {(runningChillInReview || pausedFocusToSave) && (
            <div className="mb-3 space-y-2 sm:mb-4 sm:space-y-2.5">
              {runningChillInReview && chill && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-600/25 px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm">
                  <span>
                    Break is running{" "}
                    <strong className="ml-1 font-mono">
                      <ChillClock session={chill} />
                    </strong>
                  </span>
                  <button
                    type="button"
                    className="neu-control rounded-lg bg-teal-700 px-2.5 py-1.5 font-semibold text-white hover:bg-teal-800 sm:px-3 sm:py-2"
                    onClick={() => {
                      if (chill) stopChill(Date.now(), chill.id);
                    }}
                  >
                    End Break
                  </button>
                </div>
              )}
              {runningChillInReview && !chill && remoteChill && (
                <p role="status" className="rounded-xl border border-teal-600/25 px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm">
                  Break is running on another device. Stop it there to include it in this review.
                </p>
              )}
              {(pausedFocusToSave || (activeSession?.status === "running" && activeSession.phase === "focus")) && activeSession && (
                <p role="status" className="flex flex-wrap items-center gap-1.5 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-xs leading-relaxed text-foreground/85 sm:px-4 sm:py-3">
                  <Timer className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span>
                    {activeSession.status === "running" ? "Focus session running" : "Focus session paused"} (
                    <ActiveFocusClock session={activeSession} />)
                    {activeSession.taskTitle ? ` on "${activeSession.taskTitle}"` : ""}. Closing your day will auto-save it and take you to Focus for notes and your review.
                  </span>
                </p>
              )}
            </div>
          )}

          {renderedSections.length > 0 && (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 px-0.5 sm:mb-3.5">
              <p className="text-[11px] text-muted-foreground tabular-nums sm:text-xs">
                {expandedCount}/{renderedSections.length} sections open · tap any card to review
              </p>
              <button
                type="button"
                onClick={toggleExpandAll}
                className="neu-control inline-flex min-h-7 items-center gap-1 rounded-xl border border-border/70 bg-card/70 px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground sm:min-h-9 sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-xs"
              >
                {allExpanded ? (
                  <>
                    <ChevronsDownUp className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                    <span>Collapse all</span>
                  </>
                ) : (
                  <>
                    <ChevronsUpDown className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                    <span>Expand all</span>
                  </>
                )}
              </button>
            </div>
          )}

          <div className="space-y-2 sm:space-y-3">
            {renderedSections.map((sectionId) => (
              <React.Fragment key={sectionId}>{sections[sectionId]}</React.Fragment>
            ))}
          </div>

          {statsLoading && (
            <p role="status" className="px-1 pt-3 text-xs text-muted-foreground">
              Loading the saved records for this day…
            </p>
          )}
          {(submitError || statsError) && (
            <p role="alert" className="px-1 pt-3 text-xs text-rose-500">
              {submitError || statsError} Your review stays open so you can retry.
            </p>
          )}
        </ResponsivePopup.Body>

        {/* ── Sticky Footer ── */}
        <ResponsivePopup.Footer className="day-review-footer shrink-0 flex items-center justify-between px-3 py-2.5 border-t border-border/50 bg-card/95 surface-tint sm:px-6 sm:py-4">
          <button
            type="button"
            onClick={closeReview}
            disabled={isSubmitting || reviewItemSaving}
            className="neu-control min-h-8 px-3 py-1.5 rounded-xl text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors disabled:opacity-50 sm:min-h-10 sm:px-4 sm:py-2"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleFinishEndDay}
            disabled={
              isSubmitting ||
              reviewItemSaving ||
              runningChillInReview ||
              statsLoading ||
              Boolean(statsError) ||
              draftReadyKey !== `${user?.uid ?? ""}:${targetDateId}`
            }
            className="neu-control flex min-h-8 items-center gap-1.5 px-4 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-lg shadow-primary/25 hover:shadow-xl hover:scale-[1.01] active:scale-[0.99] transition-all disabled:opacity-50 sm:min-h-10 sm:gap-2 sm:px-6 sm:py-2.5 sm:text-sm"
          >
            <MoonStar className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span>{isSubmitting ? "Saving…" : "Close day"}</span>
          </button>
        </ResponsivePopup.Footer>
      </div>
    </EveningReviewShell>
  );
}
