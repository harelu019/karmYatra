import { journalFields } from '@/utils/journalMethods';
import { Coffee } from 'lucide-react';
import { useChillSessions } from '@/hooks/useChillSessions';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { computeTodayBreakSummary, computeTodayFocusSummary, msUntilNextTodayDurationMinute } from '@/utils/todayDurationTotals';
import { prefersReducedMotion } from '@/lib/confetti';
import { cn } from '@/lib/utils';
import { useSettings } from '@/context/SettingsContext';
import { availableWorkMinutes, timeLeftInDayMinutes, workHoursPercent } from '@/utils/timeLeftInDay';
import { useWallClock } from "@/hooks/useWallClock";
import * as React from 'react';
import { useEffect, useState, useMemo } from 'react';
import { format, subDays } from 'date-fns';
import { AnimatePresence, motion } from 'framer-motion';
import { collapseMotion, surfaceMotion } from '@/lib/uiMotion';
import { useTaskReorder } from '@/hooks/useTaskReorder';
import { useTaskReorderGesture } from '@/hooks/useTaskReorderGesture';
import { ReorderInstructions } from '@/components/tasks/ReorderInstructions';
import { toast } from '@/lib/toast';
import {
  MoonStar,
  Check,
  CheckCircle2,
  Clock,
  ChevronDown,
  ChevronUp,
  Timer,
  BookOpen,
} from 'lucide-react';
import { useTasks } from '@/hooks/useTasks';
import { useCategories } from '@/hooks/useCategories';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { computeHistoricalPlanningInsights, getRecordedMinutesByTask } from '@/utils/planningFeedback';
import { useDayCycle } from '@/hooks/useDayCycle';
import { SegmentTask } from '@/types/tasks';
import { YesterdayReflectionBanner } from '@/components/today/YesterdayReflectionBanner';
import { WeeklyReviewNudge } from '@/components/analysis/WeeklyReviewNudge';
import { SubjectFilterBar } from '@/components/today/SubjectFilterBar';
import { TodayTaskItem } from '@/components/today/TodayTaskItem';
import { TaskInspectorDrawer } from '@/components/today/TaskInspectorDrawer';
import { ForgottenDayBanner } from '@/components/day/ForgottenDayBanner';
import { StartDayModal } from '@/components/day/StartDayModal';
import { EndDayModal } from '@/components/day/EndDayModal';
import { useLocation } from 'wouter';
import { useHabits } from '@/hooks/useHabits';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { useReflections } from '@/hooks/useReflections';
import { useDraftJournal } from '@/hooks/useDraftJournal';
import { useAuth } from '@/context/AuthContext';
import { TodayFocusNotes } from '@/components/today/TodayFocusNotes';
import { TodayJournalModal } from '@/components/today/TodayJournalModal';
import { PinnedChallenges, TodayChallengesEntry, TodayChallengesPanel } from '@/components/today/TodayChallenges';
import { useChallengeActions, useDayChallenges } from '@/hooks/useDayChallenges';
import { OverdueTasksCard } from '@/components/day/OverdueTasksCard';
import type { TimeSegment } from '@/types/habits';

function minuteOfDay(value: string): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

function segmentIsActive(segment: TimeSegment, minute: number): boolean {
  const start = minuteOfDay(segment.startTime);
  const end = minuteOfDay(segment.endTime);
  if (start === null || end === null || segment.isLogged) return false;
  return segment.endsNextDay || end <= start
    ? minute >= start
    : minute >= start && minute < end;
}

function formatMinutesToHours(mins: number): string {
  if (mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `~${h}h ${m}m`;
  if (h > 0) return `~${h}h`;
  return `~${m}m`;
}

export default function HomePage() {
  const [location, setLocation] = useLocation();
  const { todayId, currentDayState } = useDayCycle();
  const completion = useSmoothCompletion();
  const taskApi = useTasks();
  const { allTasks, todayTasks, toggleTaskStatus, reorderTasks } = taskApi;
  const { categories } = useCategories();
  const { sessions } = useFocusSessions();
  const { sessions: chillSessions } = useChillSessions();
  const { chill, activeSession, pendingFocusRecords, remoteConflict, remoteChill } = useFocusTimer();
  const { segments, previousDaySegments, historyLogs, updateHistoryState } = useHabits(todayId);
  const { user } = useAuth();
  const { reflections, saveReflection, isLoaded: journalLoaded } = useReflections();
  const journalDraft = useDraftJournal(user?.uid ?? '', todayId);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [inspectingTask, setInspectingTask] = useState<SegmentTask | null>(null);
  const [showCompleted, setShowCompleted] = useState<boolean>(false);
  const [startDayModalOpen, setStartDayModalOpen] = useState(false);
  const [endDayModalOpen, setEndDayModalOpen] = useState(false);
  const [journalModalOpen, setJournalModalOpen] = useState(false);
  const [challengesDate, setChallengesDate] = useState<string | null>(null);
  const challengesOpen = challengesDate === todayId;
  const desktopChallengeTrigger = React.useRef<HTMLDivElement>(null);
  const mobileChallengeTrigger = React.useRef<HTMLDivElement>(null);
  const todayChallenges = useDayChallenges(todayId);
  const challengeActions = useChallengeActions();
  const challengesEntry = <TodayChallengesEntry completed={todayChallenges.challenges.filter(challenge => challenge.status === 'met').length}
    count={todayChallenges.challenges.length} open={challengesOpen} onClick={() => setChallengesDate(todayId)} />;
  const now = new Date(useWallClock());
  const { settings } = useSettings();
  const dayMinutesLeft = timeLeftInDayMinutes(todayId, settings.sleepBlockStart, settings.dayBoundaryHour, now.getTime());
  const availableMinutes = availableWorkMinutes(settings.sleepBlockEnabled, settings.sleepBlockStart, settings.sleepBlockEnd);

  // Split tasks into active vs completed
  const activeTasks = useMemo(() => {
    return todayTasks.filter((t) => t.status === 'pending');
  }, [todayTasks]);

  const completedTasks = useMemo(() => {
    return todayTasks.filter((t) => t.status === 'finished');
  }, [todayTasks]);

  const taskOrder = useTaskReorder(activeTasks, todayId);
  const orderedActiveTasks = taskOrder.items;

  // Filter active tasks by category if selected
  const filteredActiveTasks = useMemo(() => {
    if (!selectedCategoryId) return orderedActiveTasks;
    return orderedActiveTasks.filter((t) => t.categoryId === selectedCategoryId);
  }, [orderedActiveTasks, selectedCategoryId]);

  // Stats calculation
  const totalEstimateRemaining = useMemo(() => {
    return activeTasks.reduce((acc, t) => acc + (t.estimatedMinutes || 25), 0);
  }, [activeTasks]);

  const recordedMinutesByTask = useMemo(() => getRecordedMinutesByTask(sessions), [sessions]);

  const historicalInsights = useMemo(
    () =>
      computeHistoricalPlanningInsights({
        allTasks,
        dayTasks: todayTasks,
        sessions,
        todayId,
        settings,
        now: now.getTime(),
      }),
    [allTasks, todayTasks, sessions, todayId, settings, now],
  );

  const currentBlock = useMemo(() => {
    const minute = now.getHours() * 60 + now.getMinutes();
    const activeToday = segments
      .filter((segment) => segmentIsActive(segment, minute))
      .sort((a, b) => (minuteOfDay(b.startTime) ?? 0) - (minuteOfDay(a.startTime) ?? 0))[0];
    if (activeToday) return { segment: activeToday, dateId: todayId, fromPreviousDay: false };

    const activeOvernight = previousDaySegments
      .filter((segment) => {
        const end = minuteOfDay(segment.endTime);
        return !segment.isLogged && segment.endsNextDay && end !== null && minute < end;
      })
      .sort((a, b) => (minuteOfDay(b.startTime) ?? 0) - (minuteOfDay(a.startTime) ?? 0))[0];
    return activeOvernight
      ? { segment: activeOvernight, dateId: format(subDays(now, 1), 'yyyy-MM-dd'), fromPreviousDay: true }
      : null;
  }, [now, segments, previousDaySegments, todayId]);

  const currentBlockHabits = currentBlock?.segment.habits.filter((habit) => !habit.archivedAt) ?? [];
  const currentBlockTasks = useMemo(() => {
    if (!currentBlock) return [];
    const { segment, dateId, fromPreviousDay } = currentBlock;
    const start = minuteOfDay(segment.startTime);
    const end = minuteOfDay(segment.endTime);
    return allTasks.filter((task) => {
      if (task.status === 'dropped') return false;
      if (task.segmentId === segment.id) return true;
      if (task.segmentId || !task.scheduledTime || start === null || end === null) return false;
      const scheduled = minuteOfDay(task.scheduledTime);
      if (scheduled === null) return false;
      if (fromPreviousDay) return task.dateId === todayId && scheduled < end;
      const withinBlock = segment.endsNextDay || end <= start
        ? scheduled >= start
        : scheduled >= start && scheduled < end;
      return task.dateId === dateId && withinBlock;
    });
  }, [allTasks, currentBlock, todayId]);
  const currentBlockDone = currentBlockTasks.filter((task) => task.status === 'finished').length
    + currentBlockHabits.filter((habit) => historyLogs[habit.id]?.[currentBlock?.dateId ?? todayId]?.status === 'finished').length;
  const todayReflection = useMemo(() => reflections.find((entry) => entry.date === todayId), [reflections, todayId]);
  const journalPreview = (todayReflection ? journalFields(todayReflection).map(field => field.text) : [])
    .find((value) => value?.trim())?.trim();

  const onTodayTab = location === '/';
  const [liveDurationNow, setLiveDurationNow] = useState<number>(() => Date.now());
  const effectiveDurationNow = Math.max(now.getTime(), liveDurationNow);

  const focusSummary = useMemo(
    () =>
      computeTodayFocusSummary({
        sessions,
        pendingFocusRecords,
        activeSession,
        chill,
        remoteConflict,
        todayId,
        dayBoundaryHour: settings.dayBoundaryHour,
        now: effectiveDurationNow,
      }),
    [sessions, pendingFocusRecords, activeSession, chill, remoteConflict, todayId, settings.dayBoundaryHour, effectiveDurationNow],
  );

  const breakSummary = useMemo(
    () =>
      computeTodayBreakSummary({
        chillSessions,
        activeSession,
        chill,
        remoteChill,
        remoteConflict,
        todayId,
        dayBoundaryHour: settings.dayBoundaryHour,
        now: effectiveDurationNow,
      }),
    [chillSessions, activeSession, chill, remoteChill, remoteConflict, todayId, settings.dayBoundaryHour, effectiveDurationNow],
  );

  const isAnyTodayTimerRunning = focusSummary.status === 'running' || breakSummary.status === 'running';
  const reduceMotion = Boolean(settings.reduceMotion || settings.performanceMode || prefersReducedMotion());

  // Sync immediately when returning to the Today tab or when timer state changes.
  useEffect(() => {
    if (!onTodayTab) return;
    setLiveDurationNow(Date.now());
  }, [onTodayTab, activeSession?.status, activeSession?.phase, chill?.id, remoteConflict?.sessionId, remoteChill?.id]);

  // Advance minute-by-minute ONLY while on the Today tab and a timer is running.
  useEffect(() => {
    if (!onTodayTab || !isAnyTodayTimerRunning) return;
    let timerId: number | undefined;

    const scheduleNextMinute = () => {
      window.clearTimeout(timerId);
      if (document.visibilityState === 'hidden') return;
      const currentNow = Date.now();
      const currentFocus = computeTodayFocusSummary({
        sessions,
        pendingFocusRecords,
        activeSession,
        chill,
        remoteConflict,
        todayId,
        dayBoundaryHour: settings.dayBoundaryHour,
        now: currentNow,
      });
      const currentBreak = computeTodayBreakSummary({
        chillSessions,
        activeSession,
        chill,
        remoteChill,
        remoteConflict,
        todayId,
        dayBoundaryHour: settings.dayBoundaryHour,
        now: currentNow,
      });
      const delay = msUntilNextTodayDurationMinute(currentFocus, currentBreak);
      if (delay === null) return;
      timerId = window.setTimeout(() => {
        setLiveDurationNow(Date.now());
      }, delay);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setLiveDurationNow(Date.now());
        scheduleNextMinute();
      } else {
        window.clearTimeout(timerId);
      }
    };

    scheduleNextMinute();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [
    onTodayTab,
    isAnyTodayTimerRunning,
    effectiveDurationNow,
    sessions,
    pendingFocusRecords,
    chillSessions,
    activeSession,
    chill,
    remoteChill,
    remoteConflict,
    todayId,
    settings.dayBoundaryHour,
  ]);

  const handleReorder = (visibleOrder: string[]) => {
    // Replace only the visible slots when a category filter is active.
    const visibleIds = new Set(filteredActiveTasks.map((task) => task.id));
    let visibleIndex = 0;
    taskOrder.reorder(orderedActiveTasks.map(task => visibleIds.has(task.id) ? visibleOrder[visibleIndex++] ?? task.id : task.id));
  };

  const handleReorderEnd = () => {
    void taskOrder.commit(async (ids, baseline) => {
      const byId = new Map(activeTasks.map((task) => [task.id, task]));
      const next = ids.map((id) => byId.get(id)).filter((task): task is SegmentTask => Boolean(task));
      return reorderTasks(next, baseline);
    }).catch((error) => toast.error(error instanceof Error ? error.message : 'Could not save task order. Please try again.'));
  };

  const taskReorder = useTaskReorderGesture({
    ids: filteredActiveTasks.map(task => task.id), busy: taskOrder.busy,
    scope: `${todayId}:${selectedCategoryId ?? ''}`, onReorder: handleReorder, scheduleInTodayAgenda: true,
    onCommit: handleReorderEnd, onCancel: taskOrder.cancel,
  });

  const handleStartFocus = (task: SegmentTask) => {
    setLocation(`/focus?taskId=${task.id}`);
  };

  return (
    <div className="workspace-page flex min-h-full w-full flex-col gap-5">
      {/* Forgotten Day Banner if night boundary passed without closing */}
      <ForgottenDayBanner onOpenEndDay={() => setEndDayModalOpen(true)} />

      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_290px]">
      <div className="flex min-w-0 flex-col gap-5">

      {/* ── 1. Top Section: Yesterday's Reflection & Weekly Review Nudge ── */}
      <YesterdayReflectionBanner />
      <WeeklyReviewNudge />
      <div ref={mobileChallengeTrigger} className="xl:hidden">{challengesEntry}</div>
      <PinnedChallenges challenges={todayChallenges.challenges} />

      {/* ── 2. Time & Day Metrics Bar (Compact Modular Card Deck) ── */}
      <div className="app-panel rounded-2xl border border-border/70 p-2.5 sm:p-3 shadow-xs">
        <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
          {/* Date & Active Task Status */}
          <div className="flex items-center justify-between gap-3 shrink-0 px-1 py-0.5 xl:justify-start">
            <div className="min-w-0">
              <span className="font-serif text-sm sm:text-base font-bold tracking-tight text-foreground whitespace-nowrap">
                {format(new Date(`${todayId}T12:00:00`), 'EEEE, MMMM d')}
              </span>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="font-medium text-foreground/80">
                  {activeTasks.length} active {activeTasks.length === 1 ? 'task' : 'tasks'}
                </span>
                <span className="text-muted-foreground/40">·</span>
                <span className="font-mono text-[11px]">
                  {completedTasks.length}/{todayTasks.length} done
                </span>
              </div>
            </div>
          </div>

          {/* Single-Row Compact Modular Metrics Cards */}
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-5 sm:gap-2 flex-1 xl:max-w-[760px]">
            {/* 1. Estimate Remaining */}
            <div
              className="flex flex-col justify-between rounded-xl border border-border/50 bg-card/60 dark:bg-card/40 p-2 sm:px-2.5 sm:py-2 transition-all hover:border-primary/30 hover:bg-card"
              title={
                historicalInsights.projectedMultiplier > 1
                  ? `30-day average runs ${historicalInsights.overrunPercent}% over estimate (${formatMinutesToHours(historicalInsights.adjustedRemainingMinutes)} likely)`
                  : 'Planned task minutes remaining today'
              }
            >
              <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span className="truncate">Estimate</span>
                <Clock className={`h-3 w-3 shrink-0 ${historicalInsights.lateEveningCaution ? 'text-amber-500' : 'text-primary'}`} />
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="font-mono text-sm sm:text-base font-bold tabular-nums text-foreground">
                  {formatMinutesToHours(totalEstimateRemaining)}
                </span>
              </div>
              <span className="text-[10px] text-muted-foreground truncate">
                {historicalInsights.projectedMultiplier > 1 && totalEstimateRemaining > 0
                  ? `~${formatMinutesToHours(historicalInsights.adjustedRemainingMinutes)} likely`
                  : 'remaining'}
              </span>
            </div>

            {/* 2. Time Left in Day */}
            <div
              className="flex flex-col justify-between rounded-xl border border-border/50 bg-card/60 dark:bg-card/40 p-2 sm:px-2.5 sm:py-2 transition-all hover:border-sky-500/30 hover:bg-card"
              title="Percentage of scheduled waking hours remaining"
            >
              <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span className="truncate">Time Left</span>
                <MoonStar className="h-3 w-3 shrink-0 text-sky-400" />
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="font-mono text-sm sm:text-base font-bold tabular-nums text-foreground">
                  {dayMinutesLeft === null ? 'Sleep off' : dayMinutesLeft === 0 ? '0m' : `${Math.floor(dayMinutesLeft / 60) ? `${Math.floor(dayMinutesLeft / 60)}h ` : ''}${dayMinutesLeft % 60}m`}
                </span>
              </div>
              <span className="text-[10px] text-muted-foreground truncate">
                {workHoursPercent(dayMinutesLeft === null || availableMinutes === null ? null : Math.min(dayMinutesLeft, availableMinutes), availableMinutes)} of day
              </span>
            </div>

            {/* 3. Focus Today */}
            <button
              type="button"
              onClick={() => setLocation('/focus?tab=focus')}
              data-timer-status={focusSummary.status}
              className={cn(
                'flex flex-col justify-between rounded-xl border p-2 sm:px-2.5 sm:py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring',
                focusSummary.status === 'running'
                  ? 'border-emerald-500/55 bg-emerald-500/[0.09] ring-1 ring-emerald-500/20 dark:border-emerald-400/50 dark:bg-emerald-500/[0.12]'
                  : focusSummary.status === 'paused'
                    ? 'border-emerald-500/35 bg-emerald-500/[0.05] dark:bg-emerald-500/[0.07]'
                    : 'border-border/50 bg-card/60 dark:bg-card/40 hover:border-emerald-500/40 hover:bg-card',
              )}
              title={
                focusSummary.status === 'running'
                  ? `Focus session running (${focusSummary.activeSessionMinutes}m current session) · Click to open Focus`
                  : focusSummary.status === 'paused'
                    ? `Focus session paused (${focusSummary.activeSessionMinutes}m current session) · Click to open Focus`
                    : 'Percentage of scheduled waking hours recorded as focus · Click to open Focus'
              }
            >
              <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span className={cn(
                  'inline-flex items-center gap-1.5 truncate',
                  focusSummary.status !== 'idle' && 'text-emerald-700 dark:text-emerald-300',
                )}>
                  {focusSummary.status === 'running' && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500',
                        !reduceMotion && 'animate-pulse',
                      )}
                    />
                  )}
                  <span className="truncate">Focus</span>
                </span>
                <Timer className="h-3 w-3 shrink-0 text-emerald-500" />
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                <span className={cn(
                  'font-mono text-sm sm:text-base font-bold tabular-nums',
                  focusSummary.status !== 'idle' ? 'text-emerald-700 dark:text-emerald-300' : 'text-foreground',
                )}>
                  {formatMinutesToHours(focusSummary.totalMinutes)}
                </span>
              </div>
              <span className={cn(
                'text-[10px] truncate tabular-nums',
                focusSummary.status !== 'idle'
                  ? 'font-medium text-emerald-700/90 dark:text-emerald-300/90'
                  : 'text-muted-foreground',
              )}>
                {focusSummary.status === 'running'
                  ? `Running · ${workHoursPercent(focusSummary.totalMinutes, availableMinutes)}`
                  : focusSummary.status === 'paused'
                    ? `Paused · ${workHoursPercent(focusSummary.totalMinutes, availableMinutes)}`
                    : `${workHoursPercent(focusSummary.totalMinutes, availableMinutes)}${focusSummary.sessionCount ? ` · ${focusSummary.sessionCount} sess` : ''}`}
              </span>
            </button>

            {/* 4. Break Today */}
            <button
              type="button"
              onClick={() => setLocation('/focus?tab=break')}
              data-timer-status={breakSummary.status}
              className={cn(
                'flex flex-col justify-between rounded-xl border p-2 sm:px-2.5 sm:py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring',
                breakSummary.status === 'running'
                  ? 'border-teal-500/55 bg-teal-500/[0.09] ring-1 ring-teal-500/20 dark:border-teal-400/50 dark:bg-teal-500/[0.12]'
                  : breakSummary.status === 'paused'
                    ? 'border-teal-500/35 bg-teal-500/[0.05] dark:bg-teal-500/[0.07]'
                    : 'border-border/50 bg-card/60 dark:bg-card/40 hover:border-teal-500/40 hover:bg-card',
              )}
              title={
                breakSummary.status === 'running'
                  ? `Break session running (${breakSummary.activeSessionMinutes}m current session) · Click to open Break timer`
                  : breakSummary.status === 'paused'
                    ? `Break session paused (${breakSummary.activeSessionMinutes}m current session) · Click to open Break timer`
                    : 'Percentage of scheduled waking hours recorded as breaks · Click to open Break timer'
              }
            >
              <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span className={cn(
                  'inline-flex items-center gap-1.5 truncate',
                  breakSummary.status !== 'idle' && 'text-teal-700 dark:text-teal-300',
                )}>
                  {breakSummary.status === 'running' && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500',
                        !reduceMotion && 'animate-pulse',
                      )}
                    />
                  )}
                  <span className="truncate">Break</span>
                </span>
                <Coffee className="h-3 w-3 shrink-0 text-teal-600 dark:text-teal-300" />
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                <span className={cn(
                  'font-mono text-sm sm:text-base font-bold tabular-nums',
                  breakSummary.status !== 'idle' ? 'text-teal-700 dark:text-teal-300' : 'text-foreground',
                )}>
                  {formatMinutesToHours(breakSummary.totalMinutes)}
                </span>
              </div>
              <span className={cn(
                'text-[10px] truncate tabular-nums',
                breakSummary.status !== 'idle'
                  ? 'font-medium text-teal-700/90 dark:text-teal-300/90'
                  : 'text-muted-foreground',
              )}>
                {breakSummary.status === 'running'
                  ? `Running · ${workHoursPercent(breakSummary.totalMinutes, availableMinutes)}`
                  : breakSummary.status === 'paused'
                    ? `Paused · ${workHoursPercent(breakSummary.totalMinutes, availableMinutes)}`
                    : `${workHoursPercent(breakSummary.totalMinutes, availableMinutes)} recorded`}
              </span>
            </button>

            {/* 5. Completed Tasks */}
            <button
              type="button"
              onClick={() => setShowCompleted((prev) => !prev)}
              className="flex flex-col justify-between rounded-xl border border-border/50 bg-card/60 dark:bg-card/40 p-2 sm:px-2.5 sm:py-2 text-left transition-all hover:border-indigo-500/40 hover:bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              title="Completed tasks today · Click to toggle completed list"
            >
              <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span className="truncate">Done</span>
                <CheckCircle2 className="h-3 w-3 shrink-0 text-indigo-500" />
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="font-mono text-sm sm:text-base font-bold tabular-nums text-foreground">
                  {completedTasks.length}/{todayTasks.length}
                </span>
              </div>
              <span className="text-[10px] text-muted-foreground truncate">
                {todayTasks.length > 0 ? `${Math.round((completedTasks.length / todayTasks.length) * 100)}% complete` : 'all clear'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* ── 3. Subject / Category Filter Bar ── */}
      <SubjectFilterBar
        tasks={activeTasks}
        selectedCategoryId={selectedCategoryId}
        onSelectCategory={setSelectedCategoryId}
      />

      {/* ── 5. Active task list ── */}
      <div className="space-y-2">
        {filteredActiveTasks.length === 0 && (
          <motion.div {...surfaceMotion()} className="app-glass-surface overflow-hidden py-12 text-center rounded-2xl border border-dashed border-border/60 bg-muted/10">
            <p className="text-sm font-semibold text-foreground">All clear for now</p>
            <p className="text-xs text-muted-foreground mt-1">
              {selectedCategoryId
                ? 'No pending tasks for this category.'
                : 'No pending tasks for today. Your planned tasks will appear here.'}
            </p>
          </motion.div>
        )}
          <ReorderInstructions announcement={taskReorder.announcement} enabled={filteredActiveTasks.length > 1} />
          <ul {...taskReorder.handlers} className={`task-reorder-list ${filteredActiveTasks.length ? 'app-panel' : ''}`}>
            <AnimatePresence initial={false}>
            {filteredActiveTasks.map((task) => {
              const category = categories.find((c) => c.id === task.categoryId);
              return (
                <TodayTaskItem
                  key={task.id}
                  task={task}
                  category={category}
                  recordedMinutes={recordedMinutesByTask.get(task.id) ?? 0}
                  onToggleStatus={toggleTaskStatus}
                  onStartFocus={handleStartFocus}
                  onInspect={setInspectingTask}
                  isDragging={taskReorder.activeId === task.id}
                />
              );
            })}
            </AnimatePresence>
          </ul>
      </div>

      {/* ── Overdue Tasks From Previous Days ── */}
      <OverdueTasksCard />

      {/* ── 6. Completed Tasks Accordion ── */}
      <AnimatePresence initial={false}>
      {completedTasks.length > 0 && (
        <motion.div key="completed-tasks" {...collapseMotion()} className="pt-4 border-t border-border/50 overflow-hidden">
          <button
            type="button"
            aria-expanded={showCompleted}
            aria-controls="today-completed-tasks"
            onClick={() => setShowCompleted((prev) => !prev)}
            className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors mb-3 select-none"
          >
            {showCompleted ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            <span>Completed Tasks ({completedTasks.length})</span>
          </button>

          <AnimatePresence initial={false}>
            {showCompleted && (
              <motion.div
                {...collapseMotion()}
                id="today-completed-tasks"
                className="app-panel overflow-hidden"
              >
                <AnimatePresence initial={false}>{completedTasks.map((task) => {
                  const category = categories.find((c) => c.id === task.categoryId);
                  return (
                    <TodayTaskItem
                      key={task.id}
                      task={task}
                      category={category}
                      recordedMinutes={recordedMinutesByTask.get(task.id) ?? 0}
                      onToggleStatus={toggleTaskStatus}
                      onStartFocus={handleStartFocus}
                      onInspect={setInspectingTask}
                      isDraggable={false}
                    />
                  );
                })}</AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
      </AnimatePresence>

      {/* ── 7. Finish Day Anchor Button ── */}
      <div className="pt-8 pb-4 flex justify-center">
        <button
          type="button"
          onClick={() => setEndDayModalOpen(true)}
          className="group flex items-center gap-2 px-6 py-3 rounded-2xl bg-primary text-primary-foreground font-bold text-sm shadow-lg shadow-primary/25 hover:shadow-xl hover:shadow-primary/30 hover:scale-[1.02] active:scale-[0.98] transition-all"
        >
          <MoonStar className="w-4 h-4 group-hover:-rotate-12 transition-transform" />
          <span>Day Closure</span>
        </button>
      </div>
      </div>

      <aside className="flex flex-col gap-4 xl:sticky xl:top-4 xl:self-start">
        <div ref={desktopChallengeTrigger} className="hidden xl:block">{challengesEntry}</div>

        <section aria-live="polite" className="app-panel p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-[10px] font-medium uppercase tracking-[.18em] text-muted-foreground">Current block</p>
            {currentBlock && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-400"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Live</span>}
          </div>
          {currentBlock ? (
            <>
              <div className="mb-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate font-serif text-lg font-semibold text-foreground">{currentBlock.segment.name}</h2>
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground"><Clock className="h-3 w-3" />{currentBlock.segment.startTime}–{currentBlock.segment.endTime}{currentBlock.fromPreviousDay ? ' · from last night' : ''}</p>
                </div>
                <span className="shrink-0 font-mono text-xs font-bold text-emerald-400">{currentBlockDone} / {currentBlockTasks.length + currentBlockHabits.length}</span>
              </div>
              <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                {currentBlockTasks.map((task) => (
                  <div key={task.id} className="flex items-center gap-[0.8625rem] app-row px-2.5 py-2">
                    <button type="button" role="checkbox" aria-checked={(task.status === 'finished' && !completion.isReopening(task.id)) || completion.isCompleting(task.id)} disabled={completion.isSaving(task.id)} onClick={(event) => completion.toggleCompletion(task.id, task.status === 'finished', event.currentTarget, () => toggleTaskStatus(task.id))} aria-label={`${task.status === 'finished' ? 'Reopen' : 'Complete'} ${task.title}`} className="completion-checkbox task-completion-checkbox size-4"><Check aria-hidden="true" /></button>
                    <span className="min-w-0 flex-1"><button type="button" onClick={() => setInspectingTask(task)} className={`task-detail-trigger max-w-full truncate text-left text-xs font-medium hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${task.status === 'finished' ? 'text-muted-foreground line-through' : 'text-foreground'}`}>{task.title}</button></span>
                    <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide text-primary/75">Task</span>
                  </div>
                ))}
                {currentBlockHabits.map((habit) => {
                  const state = historyLogs[habit.id]?.[currentBlock.dateId];
                  const done = state?.status === 'finished' || completion.isCompleting(habit.id);
                  return <div key={habit.id} className="flex w-full items-center gap-2 app-row px-2.5 py-2">
                    <button type="button" onClick={(event) => { completion.toggleCompletion(habit.id, state?.status === 'finished', event.currentTarget, () => updateHistoryState(habit.id, currentBlock.dateId, { status: state?.status === 'finished' ? 'pending' : 'finished', ...(state?.value !== undefined ? { value: state.value } : {}) })); }} aria-label={`${done ? 'Unmark' : 'Complete'} ${habit.name}`} aria-pressed={done} className={`completion-checkbox flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${done ? 'border-emerald-400 bg-emerald-400 text-background' : 'border-muted-foreground/60 text-transparent hover:border-primary'}`}>✓</button>
                    <button type="button" onClick={() => setLocation('/habit-tracker')} className={`min-w-0 flex-1 truncate text-left text-xs font-medium ${done ? 'text-muted-foreground line-through' : 'text-foreground'}`}>{habit.name}</button>
                    <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide text-primary/75">Habit</span>
                  </div>;
                })}
                {currentBlockTasks.length + currentBlockHabits.length === 0 && <p className="rounded-xl border border-dashed border-border/60 px-3 py-4 text-xs text-muted-foreground">No tasks or habits linked to this block.</p>}
              </div>
              <button type="button" onClick={() => setLocation('/schedule')} className="mt-3 text-xs font-semibold text-primary hover:underline">View in Schedule</button>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold text-foreground">No block is active right now</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Tasks and habits for your current time block will appear here automatically.</p>
              <button type="button" onClick={() => setLocation('/daily-blocks')} className="mt-3 text-xs font-semibold text-primary hover:underline">Manage daily blocks</button>
            </>
          )}
        </section>
        <section className="app-panel p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground"><BookOpen className="h-4 w-4" /></span>
              <p className="text-[10px] font-medium uppercase tracking-[.18em] text-muted-foreground">Today’s journal</p>
            </div>
            <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${todayReflection ? 'bg-emerald-500/10 text-emerald-400' : journalDraft.isReady && journalDraft.hasDraft ? 'bg-primary/10 text-primary' : 'bg-muted/60 text-muted-foreground'}`}>
              {todayReflection ? 'Saved' : journalDraft.isReady && journalDraft.hasDraft ? 'Draft' : 'Open'}
            </span>
          </div>
          <p className="min-h-10 text-sm leading-relaxed text-muted-foreground line-clamp-2">
            {journalPreview || (journalDraft.isReady && journalDraft.hasDraft ? 'Your unfinished notes are saved on this device.' : 'Save a thought from today while it is still fresh.')}
          </p>
          <button type="button" onClick={() => setJournalModalOpen(true)} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-primary/20 bg-primary/10 px-3 py-2.5 text-xs font-semibold text-primary transition hover:border-primary/35 hover:bg-primary/15">
            <BookOpen className="h-3.5 w-3.5" />
            {todayReflection ? 'Edit journal' : journalDraft.isReady && journalDraft.hasDraft ? 'Continue draft' : 'Write today’s journal'}
          </button>
        </section>
        <TodayFocusNotes sessions={sessions} dateId={todayId} />
      </aside>
      </div>

      {/* ── Modals & Drawers ── */}
      <TodayChallengesPanel key={todayId} todayId={todayId} open={challengesOpen} results={todayChallenges} actions={challengeActions}
        onOpenChange={open => setChallengesDate(open ? todayId : null)} returnFocus={() => {
          const trigger = [desktopChallengeTrigger.current, mobileChallengeTrigger.current].find(node => node?.getClientRects().length);
          trigger?.querySelector('button')?.focus({ preventScroll: true });
        }} />
      <TaskInspectorDrawer
        task={inspectingTask}
        isOpen={Boolean(inspectingTask)}
        onClose={() => setInspectingTask(null)}
      />

      <StartDayModal
        isOpen={startDayModalOpen}
        onClose={() => setStartDayModalOpen(false)}
      />

      <EndDayModal
        isOpen={endDayModalOpen}
        onClose={() => setEndDayModalOpen(false)}
      />

      <TodayJournalModal
        isOpen={journalModalOpen}
        onClose={() => setJournalModalOpen(false)}
        dateId={todayId}
        existingReflection={todayReflection}
        journalLoaded={journalLoaded}
        draft={journalDraft}
        onSave={saveReflection}
      />
    </div>
  );
}
