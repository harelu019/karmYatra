// Composes the Today workspace from the day's tasks, routines, focus, and review controls.

import { requestFocusedDelete, type FocusedDeleteCommitDetail } from '@/components/FocusedDelete';
import { DayDrilldownModal } from '@/components/analysis/DayDrilldownModal';
import { resolveHomeDayPresentation } from '@/utils/dayLifecycle';
import { isTypingTarget, openKeyboardOverlay, shortcutBinding, shortcutMatches, shortcutPermitted, useShortcutHints } from '@/hooks/useKeyboardShortcuts';
import { journalFields, readJournalDraft } from '@/utils/journalMethods';
import { Coffee } from 'lucide-react';
import { useChillSessions } from '@/hooks/useChillSessions';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { computeTodayBreakSummary, computeTodayFocusSummary, computeTodayWakingTimelineSummary, msUntilNextTodayDurationMinute } from '@/utils/todayDurationTotals';
import { prefersReducedMotion } from '@/lib/confetti';
import { cn } from '@/lib/utils';
import { useSettings } from '@/context/SettingsContext';
import { TodayMetricsStrip, type TodayMetricCardItem } from '@/components/today/TodayMetricsStrip';
import type { TodayMetricId } from '@/utils/todayMetricsOrder';
import { workHoursPercent } from '@/utils/timeLeftInDay';
import { useWallClock } from "@/hooks/useWallClock";
import * as React from 'react';
import { useCallback, useEffect, useState, useMemo, useRef } from 'react';
import { format, subDays } from 'date-fns';
import { CssCollapse, CssPresence } from '@/components/ui/css-motion';
import { useTaskReorder } from '@/hooks/useTaskReorder';
import { useTaskReorderGesture } from '@/hooks/useTaskReorderGesture';
import { usePowerballTaskActions } from '@/hooks/usePowerballTaskActions';
import { useSubtaskPick } from '@/hooks/useSubtaskPick';
import { PowerballActionIsland } from '@/components/tasks/PowerballActionIsland';
import { CategoryManagerModal } from '@/components/modals/CategoryManagerModal';
import {
  FOCUS_TODAY_TASKS_EVENT,
  consumePendingFocusTodayTasks,
  focusKeyboardElement,
  markKeyboardNavigation,
  peekPendingFocusTasksScope,
  scheduleBoundedTaskFocus,
} from '@/utils/workspaceKeyboardFocus';
import { TaskBulkDrawer } from '@/components/tasks/TaskBulkDrawer';
import { TaskDateOptions } from '@/components/tasks/TaskDateOptions';
import { mergeUnnestedOrder } from '@/utils/taskPowerballDrag';
import { observePendingWrite } from '@/lib/pendingWrite';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  MoonStar,
  CheckCircle2,
  Clock,
  ChevronDown,
  ChevronUp,
  Hourglass,
  Sunrise,
  Timer,
  BookOpen,
} from 'lucide-react';
import { CompletionCheckbox, CompletionTitle } from '@/components/ui/CompletionControls';
import { useTasks } from '@/hooks/useTasks';
import { useTaskExitTransition } from '@/hooks/useTaskExitTransition';
import { computeAdjacentTaskFocusCandidates } from '@/lib/taskExitTransition';
import { useCategories } from '@/hooks/useCategories';
import { useGoals } from '@/hooks/useGoals';
import { useFocusSessions } from '@/hooks/useFocusSessions';
import { availablePlanningMinutes, computeHistoricalPlanningInsights } from '@/utils/planningFeedback';
import { useTaskFocusProgress } from '@/hooks/useTaskFocusProgress';
import { focusTaskTarget } from '@/utils/focusQueue';
import { scheduleTaskFocusRestore } from '@/utils/workspaceKeyboardFocus';
import { useDayCycle } from '@/hooks/useDayCycle';
import type { RecurrenceEditScope, SegmentTask } from '@/types/tasks';
import type { BulkTaskEdits } from '@/utils/taskCommandRules';
import { YesterdayReflectionBanner } from '@/components/today/YesterdayReflectionBanner';
import { WeeklyReviewNudge } from '@/components/analysis/WeeklyReviewNudge';
import { SubjectFilterBar } from '@/components/today/SubjectFilterBar';
import { TodayTaskItem } from '@/components/today/TodayTaskItem';
import { TaskInspectorDrawer } from '@/components/today/TaskInspectorDrawer';
import { ForgottenDayBanner } from '@/components/day/ForgottenDayBanner';
import { StartDayModal } from '@/components/day/StartDayModal';
import { StartDayCard } from '@/components/day/StartDayCard';
import { EndDayModal } from '@/components/day/EndDayModal';
import { ClosedDaySummaryCard } from '@/components/day/ClosedDaySummaryCard';
import { GettingStartedCard } from '@/components/today/GettingStartedCard';
import { useLocation, useSearch } from 'wouter';
import { useHabits, useScheduleSegments } from '@/hooks/useHabits';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import { useReflections } from '@/hooks/useReflections';
import { useDraftJournal } from '@/hooks/useDraftJournal';
import { useAuth } from '@/context/AuthContext';
import { TodayFocusNotes } from '@/components/today/TodayFocusNotes';
import { TodayJournalModal } from '@/components/today/TodayJournalModal';
import { PinnedChallenges, TodayChallengesEntry, TodayChallengesPanel } from '@/components/today/TodayChallenges';
import { useChallengeActions, useDayChallenges } from '@/hooks/useDayChallenges';
import { OverdueTasksCard } from '@/components/day/OverdueTasksCard';
import { currentDailyBlock, isScheduledTaskActiveNow } from '@/utils/dailyBlockTime';
import { getReviewDayBounds } from '@/utils/dayReviewSummary';
import { formatShortClock, resolveDayBoundaryTimes } from '@/utils/dayWindow';
import { isClockPassedForDate } from '@/utils/dayScheduleTiming';
import { getTaskSeriesId } from '@/utils/taskRecurrence';
import {
  collectTaskHierarchy,
  countActiveLinkedChildren,
  formatTaskDate,
  invertTaskSelectionStep,
  isRepeatingTask,
  selectTaskRange,
  TASK_SELECTION_LIMIT,
  toggleSingleTaskSelection,
  visibleTaskSelection,
  type ParentTrashChildStrategy,
} from '@/utils/taskLists';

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
  const search = useSearch();
  const {
    todayId: clockTodayId,
    activeDayId,
    yesterdayRecord,
    loading: dayLoading,
    todayRecord,
    dayRecords,
    openDay,
    isYesterdayOpen,
    reopenDay,
  } = useDayCycle();
  const nowMs = useWallClock();
  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const { settings, updateSettings } = useSettings();
  const showKeyboardHints = useShortcutHints(settings);
  const reduceMotion = Boolean(settings.reduceMotion || settings.performanceMode || prefersReducedMotion());
  const [earlyStartUnlocked, setEarlyStartUnlocked] = useState(false);
  useEffect(() => {
    setEarlyStartUnlocked(false);
  }, [clockTodayId]);
  useEffect(() => {
    if (openDay?.dateId === clockTodayId) setEarlyStartUnlocked(false);
  }, [openDay?.dateId, clockTodayId]);

  const dayPresentation = useMemo(
    () =>
      resolveHomeDayPresentation({
        clockTodayId,
        dayRecords,
        dayStartTime: settings.dayStartTime,
        nowMs,
        dayLoading,
        earlyStartUnlocked,
      }),
    [clockTodayId, dayRecords, settings.dayStartTime, nowMs, dayLoading, earlyStartUnlocked],
  );
  const {
    phase,
    displayDateId,
    displayDayRecord,
    closedSummaryRecord,
    canStartNewDayEarly,
    permissions,
  } = dayPresentation;
  const todayId = activeDayId;
  const isTodayClosedView = phase === 'closed';
  const isNotStartedView = phase === 'not_started_ready' || phase === 'not_started_waiting';
  const shouldShowStartDayCard = phase === 'not_started_ready';
  const isWaitingForStartTime = phase === 'not_started_waiting';

  const completion = useSmoothCompletion();
  const taskApi = useTasks();
  const { allTasks, todayTasks, toggleTaskStatus, reorderTasks, getTasksForDate } = taskApi;
  const displayTasks = useMemo(
    () => (displayDateId === todayId ? todayTasks : getTasksForDate(displayDateId)),
    [displayDateId, todayId, todayTasks, getTasksForDate],
  );
  const { categories } = useCategories();
  const { goals } = useGoals();
  const homeRef = useRef<HTMLDivElement>(null);
  const { sessions, loading: focusLoading } = useFocusSessions();
  const { sessions: chillSessions } = useChillSessions();
  const { chill, activeSession, pendingFocusRecords, remoteConflict, remoteChill, toggleFocusTask } = useFocusTimer();
  const taskFocusProgress = useTaskFocusProgress();
  const { segments, previousDaySegments, scheduledHabits, historyLogs, updateHistoryState, deleteSegmentOnDate } = useHabits(displayDateId);
  const { user } = useAuth();
  const { reflections, saveReflection, isLoaded: journalLoaded } = useReflections();
  const [journalDate, setJournalDate] = useState<string | null>(null);
  const effectiveJournalDate = journalDate ?? displayDateId;
  const journalDraft = useDraftJournal(user?.uid ?? '', effectiveJournalDate);
  const todayHasJournalDraft = (!journalDate || journalDate === displayDateId) && journalDraft.isReady && journalDraft.hasDraft;

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [inspectingTask, setInspectingTask] = useState<SegmentTask | null>(null);
  const inspectingOpenerRef = useRef<HTMLElement | null>(null);
  const lastInspectedTaskIdRef = useRef('');
  const inspectAdjacentIdsRef = useRef<string[]>([]);
  const cancelInspectFocusRestoreRef = useRef<(() => void) | null>(null);
  useEffect(() => () => { cancelInspectFocusRestoreRef.current?.(); }, []);
  const handleInspectTask = useCallback((task: SegmentTask) => {
    cancelInspectFocusRestoreRef.current?.();
    cancelInspectFocusRestoreRef.current = null;
    const active = document.activeElement;
    inspectingOpenerRef.current = active instanceof HTMLElement && active !== document.body && active.closest('[data-task-open]')
      ? active.closest<HTMLElement>('[data-task-open]')
      : (homeRef.current?.querySelector<HTMLElement>(`[data-task-open][data-task-id="${CSS.escape(task.id)}"]`) ?? null);
    lastInspectedTaskIdRef.current = task.id;
    inspectAdjacentIdsRef.current = [];
    setInspectingTask(task);
  }, []);
  const restoreInspectFocus = useCallback(() => {
    const taskId = lastInspectedTaskIdRef.current;
    cancelInspectFocusRestoreRef.current?.();
    cancelInspectFocusRestoreRef.current = scheduleTaskFocusRestore({
      getOpener: () => inspectingOpenerRef.current,
      getRoot: () => homeRef.current,
      taskId,
      getAdjacentIds: () => inspectAdjacentIdsRef.current,
      fallback: () => homeRef.current?.querySelector<HTMLElement>('[data-keyboard-primary]') ?? null,
      preventScroll: true,
      onSettled: () => {
        inspectingOpenerRef.current = null;
        cancelInspectFocusRestoreRef.current = null;
      },
    });
  }, []);
  const [showCompleted, setShowCompleted] = useState<boolean>(false);
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkExpanded, setBulkExpanded] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const selectionAnchorRef = useRef<string>();
  const bulkEditBusyRef = useRef(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkSlowWrites, setBulkSlowWrites] = useState(0);
  const [bulkModal, setBulkModal] = useState<{ kind: 'move' | 'trash'; ids: string[] } | null>(null);
  const [bulkModalBusy, setBulkModalBusy] = useState(false);
  const [bulkModalError, setBulkModalError] = useState('');
  const [moveConfirmation, setMoveConfirmation] = useState('');
  const [startDayModalOpen, setStartDayModalOpen] = useState(false);
  const [endDayModalOpen, setEndDayModalOpen] = useState(false);
  const [endDayTargetDateId, setEndDayTargetDateId] = useState<string | null>(null);
  const [daySummaryOpen, setDaySummaryOpen] = useState(false);
  const [challengesDate, setChallengesDate] = useState<string | null>(null);
  const challengesOpen = challengesDate === displayDateId;
  const desktopChallengeTrigger = React.useRef<HTMLDivElement>(null);
  const mobileChallengeTrigger = React.useRef<HTMLDivElement>(null);
  const displayChallenges = useDayChallenges(displayDateId);
  const challengeActions = useChallengeActions();
  const challengesWonCount = displayChallenges.challenges.filter((challenge) => challenge.status === 'met').length;
  const challengesTotalCount = displayChallenges.challenges.length;
  const challengesEntry = (
    <TodayChallengesEntry
      completed={challengesWonCount}
      count={challengesTotalCount}
      open={challengesOpen}
      statusHint={isTodayClosedView ? 'Read-only' : isNotStartedView ? 'Pre-day plan' : undefined}
      subtitle={
        isTodayClosedView
          ? (challengesTotalCount ? `Ended day · ${challengesWonCount} of ${challengesTotalCount} won` : 'Ended day · No challenges recorded')
          : isNotStartedView
            ? (challengesTotalCount ? `${challengesTotalCount} planned · outcomes unlock at start` : 'Plan challenges before starting')
            : undefined
      }
      onClick={() => setChallengesDate(displayDateId)}
    />
  );
  const isBedtimeReached = Boolean(
    openDay?.status === 'open'
    && !isYesterdayOpen
    && isClockPassedForDate(todayId, settings.dayEndTime, 'end', settings.dayStartTime, now.getTime())
  );
  const openDayClosure = () => {
    if (isTodayClosedView) setDaySummaryOpen(true);
    else setEndDayModalOpen(true);
  };
  const handleReopenClosedDay = async (targetDateId: string) => {
    await reopenDay(targetDateId);
    setEarlyStartUnlocked(false);
    toast.success('Day reopened — active workspace restored.');
  };
  useEffect(() => {
    // When Today shows the inline StartDayCard, do not cover it with a redundant modal popup on arrival.
    if (shouldShowStartDayCard) return;
    if (!user?.uid || dayLoading || !isNotStartedView || isYesterdayOpen) return;
    if (!settings.autoPromptStartDay) return;
    if (!dayPresentation.configuredStartHasPassed) return;
    if (endDayModalOpen || journalDate || inspectingTask) return;
    const key = `karmyatra:start-prompted:${user.uid}:${clockTodayId}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch {}
    setStartDayModalOpen(true);
  }, [
    shouldShowStartDayCard,
    user?.uid,
    dayLoading,
    isNotStartedView,
    isYesterdayOpen,
    settings.autoPromptStartDay,
    dayPresentation.configuredStartHasPassed,
    clockTodayId,
    now,
    endDayModalOpen,
    journalDate,
    inspectingTask,
  ]);
  useEffect(() => {
    const clearFilters = () => setSelectedCategoryId(null);
    window.addEventListener('karmyatra:clear-filters', clearFilters);
    return () => window.removeEventListener('karmyatra:clear-filters', clearFilters);
  }, []);
  const consumedAction = React.useRef('');
  useEffect(() => {
    const params = new URLSearchParams(search);
    const action = params.get('keyboardAction');
    if (!action) { consumedAction.current = ''; return; }
    if (dayLoading && action !== 'challenges') return;
    if (consumedAction.current === action) return;
    if (!['challenges', 'start-day', 'close-day'].includes(action)) return;
    consumedAction.current = action;
    if (action === 'challenges') setChallengesDate(displayDateId);
    if (action === 'start-day') {
      if (isNotStartedView) {
        setStartDayModalOpen(true);
      } else if (isTodayClosedView && canStartNewDayEarly) {
        setEarlyStartUnlocked(true);
        setStartDayModalOpen(true);
      } else if (isTodayClosedView) {
        setDaySummaryOpen(true);
      } else {
        toast.info('Your day is already open.');
      }
    }
    if (action === 'close-day') {
      if (isTodayClosedView) setDaySummaryOpen(true);
      else setEndDayModalOpen(true);
    }
    params.delete('keyboardAction');
    setLocation(params.size ? `/?${params}` : '/', { replace: true });
  }, [search, displayDateId, isNotStartedView, isTodayClosedView, canStartNewDayEarly, dayLoading, setLocation]);
  const calendarDateId = format(now, 'yyyy-MM-dd');
  const previousDateId = format(subDays(now, 1), 'yyyy-MM-dd');
  const calendarBlocks = useScheduleSegments(calendarDateId === displayDateId ? [] : [calendarDateId]);
  const { endTime } = resolveDayBoundaryTimes(settings);
  const [activityStart, activityEnd] = getReviewDayBounds(displayDateId, settings.dayBoundaryHour);
  const dayMinutesLeft = Math.ceil(Math.max(0, activityEnd - now.getTime()) / 60000);
  const availableMinutes = availablePlanningMinutes(displayDateId, settings, activityStart);
  const awakeMinutesLeft = availablePlanningMinutes(displayDateId, settings, now.getTime());

  const currentBlock = currentDailyBlock(now, calendarDateId, previousDateId, {
    [previousDateId]: calendarDateId === displayDateId ? previousDaySegments : segments,
    [calendarDateId]: calendarDateId === displayDateId ? segments : calendarBlocks[calendarDateId] ?? [],
  });
  const currentBlockHabits = currentBlock?.segment.habits?.filter(habit => !habit.archivedAt) ?? [];
  const currentBlockTasks = currentBlock ? getTasksForDate(currentBlock.dateId).filter(task =>
    task.segmentId === currentBlock.segment.id && !task.deletedAt && task.status !== 'dropped') : [];
  const currentBlockTaskIds = new Set(currentBlockTasks.map(task => task.id));
  const blockDateId = currentBlock?.dateId ?? todayId;
  const sameBlockDay = blockDateId === todayId;
  const visibleBlockTasks = currentBlockTasks.filter(task => !selectedCategoryId || task.categoryId === selectedCategoryId);
  const otherDateBlockTaskIds = new Set(sameBlockDay ? [] : visibleBlockTasks.map(task => task.id));
  const habitDateId = currentBlock?.dateId ?? displayDateId;
  const currentBlockDone = currentBlockHabits.filter(habit => historyLogs[habit.id]?.[habitDateId]?.status === 'finished').length;
  const todayHierarchy = useMemo(() => collectTaskHierarchy(todayTasks), [todayTasks]);

  // Keep manual order authoritative after initial priority promotion, and render linked subtasks inside their parent drawer.
  const activeTasks = useMemo(() => {
    const pending = todayTasks.filter((t) => t.status === 'pending');
    const pendingIds = new Set(pending.map((t) => t.id));
    return pending.filter((t) => !t.parentTaskId || !pendingIds.has(t.parentTaskId));
  }, [todayTasks]);

  const completedTasks = useMemo(() => {
    const finished = todayTasks.filter((t) => t.status === 'finished');
    const allIds = new Set(todayTasks.filter((t) => t.status !== 'dropped').map((t) => t.id));
    return finished.filter((t) => !t.parentTaskId || !allIds.has(t.parentTaskId));
  }, [todayTasks]);

  const filteredCompletedTasks = selectedCategoryId
    ? completedTasks.filter(task => task.categoryId === selectedCategoryId)
    : completedTasks;

  const taskOrder = useTaskReorder(activeTasks, todayId);
  const orderedActiveTasks = taskOrder.items;

  // Filter active tasks by category if selected
  const filteredActiveTasks = useMemo(() => {
    if (!selectedCategoryId) return orderedActiveTasks;
    return orderedActiveTasks.filter((t) => t.categoryId === selectedCategoryId);
  }, [orderedActiveTasks, selectedCategoryId]);

  const blockDayPriorities = useMemo(() => {
    if (sameBlockDay) return displayDayRecord?.topPriorities ?? todayRecord?.topPriorities;
    return dayRecords.find((record) => record.dateId === blockDateId)?.topPriorities;
  }, [sameBlockDay, displayDayRecord?.topPriorities, todayRecord?.topPriorities, dayRecords, blockDateId]);

  const blockSourceTasks = useMemo(
    () => (sameBlockDay ? todayTasks : getTasksForDate(blockDateId)),
    [sameBlockDay, todayTasks, blockDateId, getTasksForDate],
  );
  const blockHierarchy = useMemo(() => collectTaskHierarchy(blockSourceTasks), [blockSourceTasks]);

  const remoteBlockTasks = useMemo(() => {
    if (sameBlockDay) return [];
    const pending = blockSourceTasks.filter(task => task.status === 'pending');
    const pendingIds = new Set(pending.map(task => task.id));
    return pending.filter(task => !task.parentTaskId || !pendingIds.has(task.parentTaskId));
  }, [sameBlockDay, blockSourceTasks]);
  const remoteBlockOrder = useTaskReorder(remoteBlockTasks, blockDateId);
  const blockOrder = sameBlockDay ? taskOrder : remoteBlockOrder;
  const visibleBlockIds = new Set(visibleBlockTasks.map(task => task.id));
  const pendingBlockTasks = blockOrder.items.filter(task => visibleBlockIds.has(task.id));
  const completedBlockTasks = visibleBlockTasks.filter(task => task.status === 'finished' && (!task.parentTaskId || !visibleBlockIds.has(task.parentTaskId)));

  // Task focus progress (saved + active/paused elapsed) updates automatically via effectiveDurationNow.

  const historicalInsights = useMemo(
    () =>
      computeHistoricalPlanningInsights({
        allTasks,
        dayTasks: displayTasks,
        sessions,
        todayId: displayDateId,
        settings,
        now: now.getTime(),
      }),
    [allTasks, displayTasks, sessions, displayDateId, settings, now],
  );

  const totalEstimateRemaining = historicalInsights.remainingMinutes;
  const displayActiveTasksCount = useMemo(
    () => displayTasks.filter((task) => task.status === 'pending' && !task.parentTaskId).length,
    [displayTasks],
  );
  const displayCompletedTasksCount = useMemo(
    () => displayTasks.filter((task) => task.status === 'finished' && !task.parentTaskId).length,
    [displayTasks],
  );
  const displayReflection = useMemo(
    () => reflections.find((entry) => entry.date === displayDateId),
    [reflections, displayDateId],
  );
  const draftReflectionPreview = useMemo(() => {
    if (!todayHasJournalDraft) return undefined;
    const parsed = readJournalDraft(journalDraft.draft);
    if (!parsed) return undefined;
    return journalFields(parsed).map((field) => field.text).find((value) => value?.trim())?.trim();
  }, [todayHasJournalDraft, journalDraft.draft]);
  const journalPreview = draftReflectionPreview || (displayReflection ? journalFields(displayReflection).map(field => field.text) : [])
    .find((value) => value?.trim())?.trim();

  const onTodayTab = location === '/';
  const [liveDurationNow, setLiveDurationNow] = useState<number>(() => Date.now());
  const effectiveDurationNow = Math.max(now.getTime(), liveDurationNow);

  // Maintain Shift bulk-selection parity with Tasks List across Today's visible task rows.
  const visibleTaskIdsOrder = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    const push = (list: readonly SegmentTask[]) => {
      for (const item of list) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        ordered.push(item.id);
      }
    };
    if (currentBlock) {
      push(pendingBlockTasks);
      push(completedBlockTasks);
    }
    push(filteredActiveTasks);
    if (showCompleted) push(filteredCompletedTasks);
    return ordered;
  }, [currentBlock, pendingBlockTasks, completedBlockTasks, filteredActiveTasks, showCompleted, filteredCompletedTasks]);

  const visibleIdSet = useMemo(() => new Set(visibleTaskIdsOrder), [visibleTaskIdsOrder]);
  const exitTransition = useTaskExitTransition({ orderedVisibleIds: visibleTaskIdsOrder, reduceMotion, rootRef: homeRef });
  const visibleSelection = useMemo(() => visibleTaskSelection(selected, visibleIdSet), [selected, visibleIdSet]);
  const selecting = !isNotStartedView && !isTodayClosedView && (bulkMode || visibleSelection.size > 0);
  const selectedIds = useMemo(() => [...visibleSelection], [visibleSelection]);

  const visibleTasksById = useMemo(() => {
    const map = new Map<string, SegmentTask>();
    for (const item of [...pendingBlockTasks, ...completedBlockTasks, ...filteredActiveTasks, ...filteredCompletedTasks]) {
      if (!map.has(item.id)) map.set(item.id, item);
    }
    return map;
  }, [pendingBlockTasks, completedBlockTasks, filteredActiveTasks, filteredCompletedTasks]);

  const selectedTasks = useMemo(
    () => selectedIds.map((id) => visibleTasksById.get(id)).filter((task): task is SegmentTask => Boolean(task)),
    [selectedIds, visibleTasksById],
  );
  const canBulkAct = selectedIds.length > 0 && !bulkBusy;

  useEffect(() => {
    selectionAnchorRef.current = undefined;
    setBulkMode(false);
    setBulkExpanded(false);
    setSelected(new Set());
    setBulkModal(null);
  }, [isNotStartedView, isTodayClosedView, todayId]);

  useEffect(() => {
    setSelected((prev) => {
      const next = visibleTaskSelection(prev, visibleIdSet);
      return next.size === prev.size ? prev : next;
    });
  }, [visibleIdSet]);

  const toggleSelected = useCallback((id: string, extend = false) => {
    if (bulkEditBusyRef.current || !visibleIdSet.has(id)) return;
    const anchor = selectionAnchorRef.current;
    const range = extend && anchor && visibleTaskIdsOrder.includes(anchor);
    selectionAnchorRef.current = id;
    setSelected((prev) => {
      const next = visibleTaskSelection(prev, visibleIdSet);
      if (range && anchor && next.has(anchor)) {
        return selectTaskRange(visibleTaskIdsOrder, anchor, id, next) ?? next;
      }
      if (extend) {
        if (next.size < TASK_SELECTION_LIMIT) next.add(id);
      } else if (!next.delete(id) && next.size < TASK_SELECTION_LIMIT) {
        next.add(id);
      }
      return next;
    });
  }, [visibleIdSet, visibleTaskIdsOrder]);

  const closeSelection = useCallback((restoreFocus = false) => {
    if (bulkEditBusyRef.current) return;
    selectionAnchorRef.current = undefined;
    setBulkMode(false);
    setBulkExpanded(false);
    setSelected(new Set());
    if (restoreFocus && document.activeElement?.closest('.tasks-bulk-drawer')) {
      homeRef.current?.querySelector<HTMLElement>('[data-keyboard-item][data-task-open]:not([data-task-exiting])')?.focus({ preventScroll: true });
    }
  }, []);

  // Context-aware W on Today focuses the first visible task in place (current block priority first) without redirecting to /tasks.
  useEffect(() => {
    let cancelRetry: (() => void) | null = null;
    const handleFocusToday = () => {
      if (!onTodayTab || homeRef.current?.closest('[inert], [data-route-inactive]')) return;
      if (peekPendingFocusTasksScope() !== 'current') return;
      if (!consumePendingFocusTodayTasks()) return;
      cancelRetry?.();
      cancelRetry = scheduleBoundedTaskFocus(() => homeRef.current, {
        preferPriority: true,
        maxFrames: 14,
      });
    };
    window.addEventListener(FOCUS_TODAY_TASKS_EVENT, handleFocusToday);
    return () => {
      window.removeEventListener(FOCUS_TODAY_TASKS_EVENT, handleFocusToday);
      cancelRetry?.();
    };
  }, [onTodayTab]);

  useEffect(() => {
    const node = homeRef.current;
    if (!node) return;
    const handleToggleSelection = (event: Event) => {
      if (!onTodayTab || node.closest('[inert], [data-route-inactive]')) return;
      if (isNotStartedView || isTodayClosedView) return;
      const taskId = (event as CustomEvent<string>).detail;
      if (!taskId || !visibleIdSet.has(taskId) || bulkEditBusyRef.current) return;
      selectionAnchorRef.current = undefined;
      setSelected((prev) => toggleSingleTaskSelection(visibleTaskSelection(prev, visibleIdSet), taskId));
    };
    const handleExtendSelection = (event: Event) => {
      if (!onTodayTab || node.closest('[inert], [data-route-inactive]')) return;
      if (isNotStartedView || isTodayClosedView || bulkEditBusyRef.current) return;
      const target = event.target as HTMLElement | null;
      const fromId = (event as CustomEvent<string>).detail;
      const toId = target?.dataset.taskId || target?.dataset.focusedDeleteTask || target?.dataset.keyboardItem;
      if (!fromId || !toId) return;
      setSelected((prev) => {
        const result = invertTaskSelectionStep(
          visibleTaskIdsOrder,
          selectionAnchorRef.current,
          fromId,
          toId,
          visibleTaskSelection(prev, visibleIdSet),
        );
        if (!result) return prev;
        selectionAnchorRef.current = result.anchor;
        return result.selected;
      });
    };
    const handleSweepEnd = () => {
      selectionAnchorRef.current = undefined;
    };
    node.addEventListener('karmyatra:toggle-selection', handleToggleSelection);
    node.addEventListener('karmyatra:extend-selection', handleExtendSelection);
    window.addEventListener('karmyatra:selection-sweep-end', handleSweepEnd);
    return () => {
      node.removeEventListener('karmyatra:toggle-selection', handleToggleSelection);
      node.removeEventListener('karmyatra:extend-selection', handleExtendSelection);
      window.removeEventListener('karmyatra:selection-sweep-end', handleSweepEnd);
    };
  }, [isNotStartedView, isTodayClosedView, onTodayTab, visibleIdSet, visibleTaskIdsOrder]);

  useEffect(() => {
    if (!onTodayTab || !selecting || bulkModal || inspectingTask || startDayModalOpen || endDayModalOpen || daySummaryOpen || journalDate || challengesOpen) {
      return;
    }
    const onEscape = (event: KeyboardEvent) => {
      if (!onTodayTab || homeRef.current?.closest('[inert], [data-route-inactive]')) return;
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      event.preventDefault();
      closeSelection(true);
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [bulkModal, challengesOpen, closeSelection, daySummaryOpen, endDayModalOpen, inspectingTask, journalDate, onTodayTab, selecting, startDayModalOpen]);

  useEffect(() => {
    if (!onTodayTab || !settings.enableShortcuts || isNotStartedView || isTodayClosedView) return;
    const bulkEditKey = shortcutBinding(settings.keyboardBindings, 'tasks:bulkEdit');
    const deleteBinding = shortcutBinding(settings.keyboardBindings, 'list:delete');

    const onKeyDown = (event: KeyboardEvent) => {
      if (!onTodayTab || homeRef.current?.closest('[inert], [data-route-inactive]')) return;
      if (event.defaultPrevented || event.isComposing || event.getModifierState('AltGraph')) return;
      if (isTypingTarget(event.target)) return;
      if (bulkModal || inspectingTask || startDayModalOpen || endDayModalOpen || daySummaryOpen || journalDate || challengesOpen) return;
      if (openKeyboardOverlay() || document.querySelector('[role="alertdialog"], [role="menu"], [data-shortcuts-help]')) return;

      if (shortcutPermitted(bulkEditKey, settings.enableCharacterShortcuts) && shortcutMatches(event, bulkEditKey)) {
        event.preventDefault();
        if (bulkMode || visibleSelection.size > 0) {
          closeSelection(false);
        } else if (visibleTaskIdsOrder.length > 0) {
          setBulkMode(true);
        } else {
          toast.info('No tasks on Today to select.');
        }
        return;
      }
      if (canBulkAct && !event.repeat && shortcutPermitted(deleteBinding, settings.enableCharacterShortcuts) && shortcutMatches(event, deleteBinding)) {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target && homeRef.current && !homeRef.current.contains(target) && target !== document.body) return;
        event.preventDefault();
        event.stopPropagation();
        setBulkModalError('');
        setMoveConfirmation('');
        setBulkModal({ kind: 'trash', ids: selectedIds });
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    bulkMode,
    bulkModal,
    canBulkAct,
    challengesOpen,
    closeSelection,
    daySummaryOpen,
    endDayModalOpen,
    inspectingTask,
    isNotStartedView,
    isTodayClosedView,
    journalDate,
    onTodayTab,
    selectedIds,
    settings.enableCharacterShortcuts,
    settings.enableShortcuts,
    settings.keyboardBindings,
    startDayModalOpen,
    visibleSelection.size,
    visibleTaskIdsOrder.length,
  ]);

  const moveReplacesOccurrence = React.useCallback((ids: string[], dateId: string) => {
    const moving = ids.map((id) => taskApi.getTaskById(id)).filter((task): task is SegmentTask => Boolean(task));
    const series = new Set(moving.filter((task) => task.status === 'pending' && task.dateId !== dateId && isRepeatingTask(task)).map(getTaskSeriesId));
    return series.size > 0 && taskApi.getTasksForDates([dateId]).some((task) => !ids.includes(task.id) && task.status === 'pending' && series.has(getTaskSeriesId(task)));
  }, [taskApi]);

  async function runBulkWrite(write: () => Promise<unknown>, onError?: (msg: string) => void): Promise<boolean> {
    setBulkBusy(true);
    let slow = false;
    try {
      await observePendingWrite(Promise.resolve().then(write), () => {
        slow = true;
        setBulkSlowWrites((c) => c + 1);
      }, 1400);
      return true;
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'The change could not be saved.';
      if (onError) onError(msg);
      else toast.error(msg);
      return false;
    } finally {
      if (slow) setBulkSlowWrites((c) => Math.max(0, c - 1));
      setBulkBusy(false);
    }
  }

  async function moveSelection(dateId: string, confirmed = false) {
    if (!bulkModal || bulkModal.kind !== 'move') return;
    const ids = bulkModal.ids.filter((id) => Boolean(taskApi.getTaskById(id)));
    if (!ids.length || ids.length !== bulkModal.ids.length) {
      setBulkModalError('A selected task changed or was removed. Reopen reschedule to continue.');
      return;
    }
    if (!confirmed && dateId !== 'inbox' && moveReplacesOccurrence(ids, dateId)) {
      setMoveConfirmation(dateId);
      return;
    }
    if (dateId !== todayId) {
      const idSet = new Set(ids);
      const firstParentId = ids.length === 1 ? taskApi.getTaskById(ids[0])?.parentTaskId : undefined;
      setBulkModalError('');
      setBulkModal(null);
      closeSelection(false);
      if (inspectingTask && idSet.has(inspectingTask.id)) setInspectingTask(null);
      try {
        const done = await exitTransition.animateAndCommit(
          ids,
          'moving',
          async () => {
            await (ids.length === 1 ? taskApi.moveTaskDate(ids[0], dateId) : taskApi.bulkMoveDate(ids, dateId));
          },
          { parentTaskId: firstParentId },
        );
        if (done) toast.success(`Moved to ${formatTaskDate(dateId)}.`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'The change could not be saved.');
      }
      return;
    }
    setBulkModalError('');
    setBulkModalBusy(true);
    const done = await runBulkWrite(
      () => (ids.length === 1 ? taskApi.moveTaskDate(ids[0], dateId) : taskApi.bulkMoveDate(ids, dateId)),
      setBulkModalError,
    );
    setBulkModalBusy(false);
    if (done) {
      setBulkModal(null);
      closeSelection(false);
      toast.success(`Moved to ${formatTaskDate(dateId)}.`);
    }
  }

  async function applyBulk(action: 'complete' | 'drop' | 'reopen' | 'delete', childStrategy?: ParentTrashChildStrategy) {
    const ids = action === 'delete' && bulkModal?.kind === 'trash' ? bulkModal.ids : selectedIds;
    if (!ids.length) return;
    if (action === 'delete') {
      const idSet = new Set(ids);
      const inspectorBelongsToDeleted = Boolean(
        inspectingTask && (
          idSet.has(inspectingTask.id)
          || (childStrategy === 'cascade' && inspectingTask.parentTaskId && idSet.has(inspectingTask.parentTaskId))
        ),
      );
      const firstParentId = ids.length === 1 ? taskApi.getTaskById(ids[0])?.parentTaskId : undefined;
      setBulkModalError('');
      setBulkModal(null);
      closeSelection(false);
      if (inspectorBelongsToDeleted) setInspectingTask(null);
      try {
        const done = await exitTransition.animateAndCommit(
          ids,
          'deleting',
          () => taskApi.bulkDelete(ids, childStrategy ? { childStrategy } : undefined),
          { parentTaskId: firstParentId },
        );
        if (done) toast.success('Moved to Trash.');
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'The change could not be saved.');
      }
      return;
    }
    const done = await runBulkWrite(
      () => taskApi.bulkSetStatus(ids, action === 'complete' ? 'finished' : action === 'drop' ? 'dropped' : 'pending'),
    );
    if (!done) return;
    closeSelection(false);
    toast.success(action === 'reopen' ? 'Selected tasks are pending.' : 'Tasks updated.');
  }

  async function editSelection(edits: BulkTaskEdits, repeatScope?: RecurrenceEditScope) {
    if (!canBulkAct || bulkEditBusyRef.current) throw new Error('Wait for the current task changes to finish.');
    let changed = 0;
    let failure = '';
    bulkEditBusyRef.current = true;
    try {
      const saved = await runBulkWrite(async () => {
        changed = await taskApi.bulkEditTasks(selectedIds, edits, repeatScope);
      }, (msg) => { failure = msg; });
      if (!saved) throw new Error(failure || 'The changes could not be saved.');
      if (changed) toast.success(`Updated ${changed} ${changed === 1 ? 'task record' : 'task records'}.`);
      return changed;
    } finally {
      bulkEditBusyRef.current = false;
    }
  }

  const bulkHistory = {
    canUndo: taskApi.canUndoTaskAction,
    canRedo: taskApi.canRedoTaskAction,
    onUndo: () => { void taskApi.undoLastTaskAction().then(() => toast.success('Task action undone.')).catch((e) => toast.error(e instanceof Error ? e.message : 'Undo failed')); },
    onRedo: () => { void taskApi.redoLastTaskAction().then(() => toast.success('Task action redone.')).catch((e) => toast.error(e instanceof Error ? e.message : 'Redo failed')); },
  };

  const isDayNotStarted = isNotStartedView && !displayDayRecord?.startedAt;
  const isDisplayDayOpen = displayDayRecord?.status === 'open' && !displayDayRecord?.endedAt;
  const displayActualStartTime = displayDayRecord?.startedAt;
  const displayActualEndTime = displayDayRecord?.status === 'closed' ? displayDayRecord.endedAt : undefined;

  const focusSummary = useMemo(
    () =>
      computeTodayFocusSummary({
        sessions,
        pendingFocusRecords,
        activeSession,
        chill,
        remoteConflict,
        todayId: displayDateId,
        dayBoundaryHour: settings.dayBoundaryHour,
        now: effectiveDurationNow,
        isDayOpen: isDisplayDayOpen,
        actualStartTime: displayActualStartTime,
        actualEndTime: displayActualEndTime,
      }),
    [sessions, pendingFocusRecords, activeSession, chill, remoteConflict, displayDateId, settings.dayBoundaryHour, effectiveDurationNow, isDisplayDayOpen, displayActualStartTime, displayActualEndTime],
  );

  const breakSummary = useMemo(
    () =>
      computeTodayBreakSummary({
        chillSessions,
        activeSession,
        chill,
        remoteChill,
        remoteConflict,
        todayId: displayDateId,
        dayBoundaryHour: settings.dayBoundaryHour,
        now: effectiveDurationNow,
        isDayOpen: isDisplayDayOpen,
        actualStartTime: displayActualStartTime,
        actualEndTime: displayActualEndTime,
      }),
    [chillSessions, activeSession, chill, remoteChill, remoteConflict, displayDateId, settings.dayBoundaryHour, effectiveDurationNow, isDisplayDayOpen, displayActualStartTime, displayActualEndTime],
  );

  const wakingTimelineSummary = useMemo(
    () =>
      computeTodayWakingTimelineSummary({
        sessions,
        pendingFocusRecords,
        chillSessions,
        activeSession,
        chill,
        remoteChill,
        remoteConflict,
        todayId: displayDateId,
        settings,
        now: effectiveDurationNow,
        actualStartTime: displayActualStartTime,
        actualEndTime: displayActualEndTime,
        isDayNotStarted,
        isDayOpen: isDisplayDayOpen,
      }),
    [
      sessions,
      pendingFocusRecords,
      chillSessions,
      activeSession,
      chill,
      remoteChill,
      remoteConflict,
      displayDateId,
      settings,
      effectiveDurationNow,
      displayActualStartTime,
      displayActualEndTime,
      isDayNotStarted,
      isDisplayDayOpen,
    ],
  );

  const wakingStartLabel = useMemo(
    () => format(new Date(wakingTimelineSummary.wakingStartMs), settings.timeFormat === '24h' ? 'HH:mm' : 'h:mm a'),
    [wakingTimelineSummary.wakingStartMs, settings.timeFormat],
  );
  const wakingEndLabel = useMemo(
    () => {
      if (displayActualEndTime) {
        return format(new Date(displayActualEndTime), settings.timeFormat === '24h' ? 'HH:mm' : 'h:mm a');
      }
      return formatShortClock(endTime, settings.timeFormat);
    },
    [displayActualEndTime, endTime, settings.timeFormat],
  );

  const handleMetricsOrderChange = useCallback(
    (next: TodayMetricId[]) => {
      void updateSettings({ todayMetricsOrder: next });
    },
    [updateSettings],
  );

  const isAnyTodayTimerRunning = focusSummary.status === 'running' || breakSummary.status === 'running';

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
        todayId: displayDateId,
        dayBoundaryHour: settings.dayBoundaryHour,
        now: currentNow,
        isDayOpen: isDisplayDayOpen,
        actualStartTime: displayActualStartTime,
        actualEndTime: displayActualEndTime,
      });
      const currentBreak = computeTodayBreakSummary({
        chillSessions,
        activeSession,
        chill,
        remoteChill,
        remoteConflict,
        todayId: displayDateId,
        dayBoundaryHour: settings.dayBoundaryHour,
        now: currentNow,
        isDayOpen: isDisplayDayOpen,
        actualStartTime: displayActualStartTime,
        actualEndTime: displayActualEndTime,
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
    displayDateId,
    settings.dayBoundaryHour,
    isDisplayDayOpen,
    displayActualStartTime,
    displayActualEndTime,
  ]);

  const reorderVisible = (order: typeof taskOrder, visibleTasks: SegmentTask[], visibleOrder: string[]) => {
    // Reorder the subset in its existing slots so other categories and blocks keep their position.
    const visibleIds = new Set(visibleTasks.map(task => task.id));
    let index = 0;
    order.reorder(order.items.map(task => visibleIds.has(task.id) ? visibleOrder[index++] ?? task.id : task.id));
  };

  const commitOrder = (order: typeof taskOrder, tasks: SegmentTask[]) => {
    void order.commit(async (ids, baseline) => {
      const byId = new Map(tasks.map(task => [task.id, task]));
      const next = ids.flatMap(id => {
        const task = byId.get(id);
        return task ? [task] : [];
      });
      return reorderTasks(next, baseline);
    }).catch((error) => toast.error(error instanceof Error ? error.message : 'Could not save task order. Please try again.'));
  };

  const {
    executeIslandAction,
    reorderSubtasks,
    newCategoryTarget,
    closeNewCategoryModal,
    handleSelectNewCategory,
  } = usePowerballTaskActions({
    fallbackDateId: todayId,
    onMoveToTomorrow: async (taskId, _tomorrowId, commitMove) => {
      const parentId = taskApi.getTaskById(taskId)?.parentTaskId;
      await exitTransition.animateAndCommit([taskId], 'moving', commitMove, {
        parentTaskId: parentId,
        onBeforeAnimate: () => {
          if (inspectingTask?.id === taskId) setInspectingTask(null);
        },
      });
    },
  });

  useEffect(() => {
    const node = homeRef.current;
    if (!node) return;
    const onFocusedDeleteCommit = (event: Event) => {
      if (!onTodayTab || node.closest('[inert], [data-route-inactive]')) return;
      const detail = (event as CustomEvent<FocusedDeleteCommitDetail>).detail;
      if (!detail?.taskId) return;
      event.preventDefault();
      const { taskId, childStrategy } = detail;
      const targetTask = taskApi.getTaskById(taskId);
      const inspectorBelongsToDeleted = Boolean(
        inspectingTask && (
          inspectingTask.id === taskId
          || (childStrategy === 'cascade' && inspectingTask.parentTaskId === taskId)
        ),
      );
      void exitTransition.animateAndCommit(
        [taskId],
        'deleting',
        () => taskApi.deleteTask(taskId, childStrategy ? { childStrategy } : undefined),
        {
          parentTaskId: targetTask?.parentTaskId,
          onBeforeAnimate: () => {
            if (inspectorBelongsToDeleted) setInspectingTask(null);
          },
        },
      ).then((ok) => {
        if (ok) toast.success('Moved to Trash.');
      }).catch((error) => {
        toast.error(error instanceof Error ? error.message : 'Could not delete this task.');
      });
    };
    node.addEventListener('karmyatra:focused-delete-commit', onFocusedDeleteCommit);
    return () => node.removeEventListener('karmyatra:focused-delete-commit', onFocusedDeleteCommit);
  }, [exitTransition, inspectingTask, onTodayTab, taskApi]);

  const handleNestAsSubtask = useCallback(async (childId: string, parentId: string) => {
    try {
      const ok = await taskApi.nestTaskAsSubtask(childId, parentId);
      if (ok) toast('Marked as subtask.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not link subtask.');
    }
  }, [taskApi]);

  const {
    subtaskPick,
    cancelSubtaskPick,
    handleArrowLeftTask,
  } = useSubtaskPick({
    containerRef: homeRef,
    active: onTodayTab && !isNotStartedView && !isTodayClosedView && !bulkModal && !inspectingTask && !startDayModalOpen && !endDayModalOpen && !daySummaryOpen && !journalDate && !challengesOpen,
    disabled: selecting || isNotStartedView || isTodayClosedView || Boolean(inspectingTask),
    allTasks: taskApi.allTasks,
    onNest: handleNestAsSubtask,
    onNotice: (message) => toast.info(message),
  });

  const handleUnnestChildTask = useCallback((child: SegmentTask) => {
    if (selecting) return;
    cancelSubtaskPick(false);
    const inBlock = Boolean(child.parentTaskId && pendingBlockTasks.some((item) => item.id === child.parentTaskId));
    const fullRoots = inBlock ? (sameBlockDay ? activeTasks : remoteBlockTasks) : activeTasks;
    const targetDate = inBlock ? blockDateId : todayId;
    const rootIds = fullRoots.map((item) => item.id).filter((id) => id !== child.id);
    const parentIdx = child.parentTaskId ? rootIds.indexOf(child.parentTaskId) : -1;
    if (parentIdx >= 0) rootIds.splice(parentIdx + 1, 0, child.id);
    else rootIds.push(child.id);

    void taskApi.unnestAndReorderTask(child.id, rootIds, targetDate)
      .then((ok) => {
        if (!ok) return;
        toast('Moved subtask to main list.');
        markKeyboardNavigation();
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const promoted = homeRef.current?.querySelector<HTMLElement>(`[data-task-open][data-task-id="${CSS.escape(child.id)}"]`);
            if (promoted) focusKeyboardElement(promoted);
          });
        });
      })
      .catch((error) => toast.error(error instanceof Error ? error.message : 'Could not promote subtask.'));
  }, [activeTasks, blockDateId, cancelSubtaskPick, pendingBlockTasks, remoteBlockTasks, sameBlockDay, selecting, taskApi, todayId]);

  const handleUnnestToGap = (
    taskId: string,
    visibleOrderedIds: string[],
    fullRootTasks: readonly SegmentTask[],
    targetDateId: string,
  ) => {
    const mergedOrder = mergeUnnestedOrder(
      fullRootTasks.map((item) => item.id),
      visibleOrderedIds,
      taskId,
    );
    void taskApi.unnestAndReorderTask(taskId, mergedOrder, targetDateId)
      .then((ok) => { if (ok) toast('Moved subtask to main list.'); })
      .catch((error) => toast.error(error instanceof Error ? error.message : 'Could not promote subtask.'));
  };

  const handleReorderChecklistItems = useCallback(async (parentId: string, orderedItemIds: string[]) => {
    try {
      return await taskApi.reorderChecklistItems(parentId, orderedItemIds);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not reorder checklist items.');
      return false;
    }
  }, [taskApi]);

  const handleInspectChecklistItem = useCallback(async (parentId: string, item: { id: string }) => {
    try {
      const promoted = await taskApi.promoteChecklistItem(parentId, item.id);
      if (promoted) handleInspectTask(promoted);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not open subtask details.');
    }
  }, [handleInspectTask, taskApi]);

  const taskReorder = useTaskReorderGesture({
    ids: filteredActiveTasks.map(task => task.id),
    busy: taskOrder.busy || selecting,
    scope: `${todayId}:${selectedCategoryId ?? ''}`,
    mode: 'powerball',
    allowGapReorder: true,
    allowNesting: !selecting,
    scheduleInTodayAgenda: true,
    onReorder: ids => reorderVisible(taskOrder, filteredActiveTasks, ids),
    onReorderSubtasks: reorderSubtasks,
    onReorderChecklistItems: handleReorderChecklistItems,
    onCommit: () => commitOrder(taskOrder, activeTasks),
    onCancel: taskOrder.cancel,
    onNestAsSubtask: handleNestAsSubtask,
    onUnnestToGap: (taskId, orderedIds) => handleUnnestToGap(taskId, orderedIds, activeTasks, todayId),
    onIslandAction: executeIslandAction,
  });

  const blockReorder = useTaskReorderGesture({
    ids: pendingBlockTasks.map(task => task.id),
    busy: blockOrder.busy || selecting,
    scope: `${blockDateId}:${currentBlock?.segment.id ?? ''}:${selectedCategoryId ?? ''}`,
    mode: 'powerball',
    allowGapReorder: true,
    allowNesting: !selecting,
    scheduleInTodayAgenda: true,
    onReorder: ids => reorderVisible(blockOrder, pendingBlockTasks, ids),
    onReorderSubtasks: reorderSubtasks,
    onReorderChecklistItems: handleReorderChecklistItems,
    onCommit: () => commitOrder(blockOrder, sameBlockDay ? activeTasks : remoteBlockTasks),
    onCancel: blockOrder.cancel,
    onNestAsSubtask: handleNestAsSubtask,
    onUnnestToGap: (taskId, orderedIds) =>
      handleUnnestToGap(taskId, orderedIds, sameBlockDay ? activeTasks : remoteBlockTasks, blockDateId),
    onIslandAction: executeIslandAction,
  });

  const powerballActiveId = selecting ? undefined : (taskReorder.activeId ?? blockReorder.activeId);
  const powerballActiveTask = powerballActiveId ? taskApi.getTaskById(powerballActiveId) : undefined;
  const powerballHoveredAction = selecting ? null : (taskReorder.hoveredIslandAction ?? blockReorder.hoveredIslandAction);

  const handleStartFocus = (task: SegmentTask) => {
    toggleFocusTask(focusTaskTarget(task));
  };

  return (
    <div
      ref={homeRef}
      className="workspace-page home-workspace flex min-h-full w-full flex-col gap-2.5 sm:gap-5"
      data-bulk-open={selectedTasks.length > 0 || undefined}
      data-bulk-expanded={bulkExpanded && selectedTasks.length > 0 ? 'true' : undefined}
    >
      {/* Forgotten Day Banner if night boundary passed without closing */}
      <ForgottenDayBanner onOpenEndDay={(dateId) => { setEndDayTargetDateId(dateId); setEndDayModalOpen(true); }} />

      <div className="grid min-w-0 gap-2.5 sm:gap-5 xl:grid-cols-[minmax(0,72fr)_minmax(280px,28fr)]">
      <div className="flex min-w-0 flex-col gap-2.5 sm:gap-5">

      {/* ── 1. Top Section: Yesterday's Reflection & Weekly Review Nudge ── */}
      {!isNotStartedView && !isTodayClosedView && <YesterdayReflectionBanner todayId={displayDateId} />}
      <WeeklyReviewNudge />
      <div ref={mobileChallengeTrigger} className="xl:hidden">{challengesEntry}</div>
      <PinnedChallenges challenges={displayChallenges.challenges} />

      {/* ── Gentle Bedtime Indicator when expected Day End time arrives ── */}
      <CssPresence open={isBedtimeReached}>
        {(state) => (
          <div
            key="bedtime-banner"
            data-state={state}
            className="ui-presence-surface app-panel flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-indigo-500/30 bg-indigo-500/[0.06] px-3 py-2.5 sm:gap-3 sm:rounded-2xl sm:px-4 sm:py-3"
          >
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 sm:h-9 sm:w-9 sm:rounded-xl">
                <MoonStar className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground">
                  Expected day close reached ({formatShortClock(settings.dayEndTime, settings.timeFormat)})
                </p>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {settings.dayScheduleGraceMinutes}m grace window · Review &amp; close when ready
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setEndDayModalOpen(true)}
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-indigo-500/35 bg-indigo-500/15 px-3.5 py-2 text-xs font-bold text-indigo-700 transition-colors hover:bg-indigo-500/25 dark:text-indigo-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <MoonStar className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Day Closure</span>
            </button>
          </div>
        )}
      </CssPresence>

      {/* ── 2. Time & Day Metrics Bar (Compact Modular Card Deck) ── */}
      <div className="app-panel rounded-xl border border-border/70 p-2 shadow-xs sm:rounded-2xl sm:p-3">
        <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between sm:gap-2.5">
          {/* Date & Active Task Status */}
          <div className="flex items-center justify-between gap-3 shrink-0 px-1 py-0.5 xl:justify-start">
            <div className="min-w-0">
              <span className="font-serif text-sm sm:text-base font-bold tracking-tight text-foreground whitespace-nowrap">
                {format(new Date(`${displayDateId}T12:00:00`), 'EEEE, MMMM d')}
              </span>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span className="font-medium text-foreground/80">
                  {displayActiveTasksCount} active {displayActiveTasksCount === 1 ? 'task' : 'tasks'}
                </span>
                <span className="text-muted-foreground/40">·</span>
                <span className="font-mono text-[11px]">
                  {displayCompletedTasksCount}/{displayTasks.length} done
                </span>
                {isYesterdayOpen && openDay && (
                  <>
                    <span className="text-muted-foreground/40">·</span>
                    <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                      Open track: {openDay.dateId}
                    </span>
                  </>
                )}
                {isTodayClosedView && closedSummaryRecord && (
                  <>
                    <span className="text-muted-foreground/40">·</span>
                    <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                      Closed summary ({closedSummaryRecord.dateId})
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Adaptive Drag-and-Reorderable 7-Card Modular Metrics Strip */}
          <TodayMetricsStrip
            order={settings.todayMetricsOrder}
            onOrderChange={handleMetricsOrderChange}
            reduceMotion={reduceMotion}
            itemsById={{
              estimate: {
                id: 'estimate',
                render: (shared) => (
                  <div
                    {...shared}
                    className={cn(
                      'flex flex-col justify-between rounded-xl border border-border/50 bg-card/60 dark:bg-card/40 p-2 sm:px-2.5 sm:py-2 transition-colors hover:border-primary/30 hover:bg-card',
                      shared.className,
                    )}
                    title={
                      historicalInsights.projectedMultiplier > 1
                        ? `30-day average runs ${historicalInsights.overrunPercent}% over estimate (${formatMinutesToHours(historicalInsights.adjustedRemainingMinutes)} likely)`
                        : 'Unfinished task estimates after recorded focus. Tasks without estimates use 25 minutes.'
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
                        ? `${formatMinutesToHours(historicalInsights.adjustedRemainingMinutes)} likely`
                        : totalEstimateRemaining > Math.ceil(awakeMinutesLeft) ? 'Over available time' : 'remaining'}
                    </span>
                  </div>
                ),
              },
              timeLeft: {
                id: 'timeLeft',
                render: (shared) => (
                  <div
                    {...shared}
                    className={cn(
                      'flex flex-col justify-between rounded-xl border border-border/50 bg-card/60 dark:bg-card/40 p-2 sm:px-2.5 sm:py-2 transition-colors hover:border-sky-500/30 hover:bg-card',
                      shared.className,
                    )}
                    title={`Time until your activity day resets. Awake time uses Wake-up (${wakingStartLabel}) & Day end (${wakingEndLabel}).`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <span className="truncate">Time Left</span>
                      <MoonStar className="h-3 w-3 shrink-0 text-sky-400" />
                    </div>
                    <div className="mt-1 flex items-baseline gap-1">
                      <span className="font-mono text-sm sm:text-base font-bold tabular-nums text-foreground">
                        {formatMinutesToHours(
                          availableMinutes < (activityEnd - activityStart) / 60000
                            ? Math.ceil(awakeMinutesLeft)
                            : dayMinutesLeft,
                        ).replace(/^~/, '')}
                      </span>
                    </div>
                    <span className="text-[10px] text-muted-foreground truncate tabular-nums">
                      {availableMinutes < (activityEnd - activityStart) / 60000
                        ? `until ${wakingEndLabel}`
                        : `${workHoursPercent(dayMinutesLeft, (activityEnd - activityStart) / 60000)} to reset`}
                    </span>
                  </div>
                ),
              },
              focus: {
                id: 'focus',
                render: (shared) => (
                  <button
                    type="button"
                    {...shared}
                    onClick={() => setLocation('/focus?tab=focus')}
                    data-timer-status={focusSummary.status}
                    className={cn(
                      'flex flex-col justify-between rounded-xl border p-2 sm:px-2.5 sm:py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring',
                      focusSummary.status === 'running'
                        ? 'border-emerald-500/55 bg-emerald-500/[0.09] ring-1 ring-emerald-500/20 dark:border-emerald-400/50 dark:bg-emerald-500/[0.12]'
                        : focusSummary.status === 'paused'
                          ? 'border-emerald-500/35 bg-emerald-500/[0.05] dark:bg-emerald-500/[0.07]'
                          : 'border-border/50 bg-card/60 dark:bg-card/40 hover:border-emerald-500/40 hover:bg-card',
                      shared.className,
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
                ),
              },
              break: {
                id: 'break',
                render: (shared) => (
                  <button
                    type="button"
                    {...shared}
                    onClick={() => setLocation('/focus?tab=break')}
                    data-timer-status={breakSummary.status}
                    className={cn(
                      'flex flex-col justify-between rounded-xl border p-2 sm:px-2.5 sm:py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring',
                      breakSummary.status === 'running'
                        ? 'border-teal-500/55 bg-teal-500/[0.09] ring-1 ring-teal-500/20 dark:border-teal-400/50 dark:bg-teal-500/[0.12]'
                        : breakSummary.status === 'paused'
                          ? 'border-teal-500/35 bg-teal-500/[0.05] dark:bg-teal-500/[0.07]'
                          : 'border-border/50 bg-card/60 dark:bg-card/40 hover:border-teal-500/40 hover:bg-card',
                      shared.className,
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
                ),
              },
              done: {
                id: 'done',
                render: (shared) => (
                  <button
                    type="button"
                    {...shared}
                    onClick={() => setShowCompleted((prev) => !prev)}
                    className={cn(
                      'flex flex-col justify-between rounded-xl border border-border/50 bg-card/60 dark:bg-card/40 p-2 sm:px-2.5 sm:py-2 text-left transition-colors hover:border-indigo-500/40 hover:bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring',
                      shared.className,
                    )}
                    title="Completed tasks today · Click to toggle completed list"
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <span className="truncate">Done</span>
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-indigo-500" />
                    </div>
                    <div className="mt-1 flex items-baseline gap-1">
                      <span className="font-mono text-sm sm:text-base font-bold tabular-nums text-foreground">
                        {displayCompletedTasksCount}/{displayTasks.length}
                      </span>
                    </div>
                    <span className="text-[10px] text-muted-foreground truncate">
                      {displayTasks.length > 0 ? `${Math.round((displayCompletedTasksCount / displayTasks.length) * 100)}% complete` : 'all clear'}
                    </span>
                  </button>
                ),
              },
              untracked: {
                id: 'untracked',
                render: (shared) => (
                  <div
                    {...shared}
                    className={cn(
                      'flex flex-col justify-between rounded-xl border border-border/50 bg-card/60 dark:bg-card/40 p-2 sm:px-2.5 sm:py-2 transition-colors hover:border-amber-500/35 hover:bg-card',
                      shared.className,
                    )}
                    title={
                      isDayNotStarted
                        ? 'Untracked time tracking begins when you start your day.'
                        : wakingTimelineSummary.isOpenOverrun
                        ? `Ongoing unlogged time since ${wakingStartLabel} (past expected ${wakingEndLabel} end, excluding Focus and Break sessions)`
                        : `Unlogged waking time between ${wakingStartLabel} and ${wakingEndLabel} (excluding Focus and Break sessions)`
                    }
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <span className="truncate">Untracked</span>
                      <Hourglass className="h-3 w-3 shrink-0 text-amber-500" />
                    </div>
                    <div className="mt-1 flex items-baseline gap-1">
                      <span className="font-mono text-sm sm:text-base font-bold tabular-nums text-foreground">
                        {formatMinutesToHours(wakingTimelineSummary.untrackedMinutes).replace(/^~/, '')}
                      </span>
                    </div>
                    <span className="text-[10px] text-muted-foreground truncate tabular-nums">
                      {isDayNotStarted
                        ? 'starts with day'
                        : wakingTimelineSummary.isOpenOverrun
                        ? `past ${wakingEndLabel}`
                        : wakingTimelineSummary.elapsedWakingMinutes > 0
                        ? `${workHoursPercent(wakingTimelineSummary.untrackedMinutes, wakingTimelineSummary.elapsedWakingMinutes)} unlogged`
                        : wakingTimelineSummary.beforeWakeWindow
                          ? `starts ${wakingStartLabel}`
                          : 'all logged'}
                    </span>
                  </div>
                ),
              },
              daySpent: {
                id: 'daySpent',
                render: (shared) => (
                  <div
                    {...shared}
                    className={cn(
                      'flex flex-col justify-between rounded-xl border border-border/50 bg-card/60 dark:bg-card/40 p-2 sm:px-2.5 sm:py-2 transition-colors hover:border-violet-500/35 hover:bg-card',
                      shared.className,
                    )}
                    title={
                      isDayNotStarted
                        ? 'Day has not been started yet. Start your day to begin tracking day spent.'
                        : displayActualEndTime
                        ? `Day closed at ${wakingEndLabel}. Time spent between ${wakingStartLabel} and close.`
                        : wakingTimelineSummary.isOpenOverrun
                        ? `Ongoing · from ${wakingStartLabel} (past expected ${wakingEndLabel} end until you close the day)`
                        : `Waking time spent since actual day start (${wakingStartLabel}) within ${wakingStartLabel}–${wakingEndLabel}`
                    }
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <span className="truncate">Day Spent</span>
                      <Sunrise className="h-3 w-3 shrink-0 text-violet-400" />
                    </div>
                    <div className="mt-1 flex items-baseline gap-1">
                      <span className="font-mono text-sm sm:text-base font-bold tabular-nums text-foreground">
                        {formatMinutesToHours(wakingTimelineSummary.elapsedWakingMinutes).replace(/^~/, '')}
                      </span>
                    </div>
                    <span className="text-[10px] text-muted-foreground truncate tabular-nums">
                      {isDayNotStarted
                        ? 'day not started'
                        : wakingTimelineSummary.beforeWakeWindow
                        ? `wake ${wakingStartLabel}`
                        : displayActualEndTime
                        ? `closed at ${wakingEndLabel}`
                        : wakingTimelineSummary.isOpenOverrun
                        ? `Ongoing · from ${wakingStartLabel}`
                        : `${workHoursPercent(wakingTimelineSummary.elapsedWakingMinutes, Math.max(1, wakingTimelineSummary.availableWakingMinutes))} · from ${wakingStartLabel}`}
                    </span>
                  </div>
                ),
              },
            } satisfies Record<TodayMetricId, TodayMetricCardItem>}
          />
        </div>
      </div>

      {!dayLoading && !taskApi.loading && !focusLoading && (
        <GettingStartedCard
          key={user?.uid ?? 'local'}
          uid={user?.uid ?? ''}
          taskCount={allTasks.length}
          sessionCount={sessions.length}
          hasStartedDay={Boolean(displayDayRecord?.startedAt)}
          onAddFirstTask={() => window.dispatchEvent(new Event('lumina_open_quick_add'))}
        />
      )}

      {shouldShowStartDayCard ? (
        <div key="start-day-card" className="ui-enter-surface">
          <StartDayCard
            canReturnToClosedSummary={Boolean(
              earlyStartUnlocked
              && !dayPresentation.configuredStartHasPassed
              && yesterdayRecord?.status === 'closed',
            )}
            onReturnToClosedSummary={() => setEarlyStartUnlocked(false)}
            plannedChallengesCount={challengesTotalCount}
            onOpenChallenges={() => setChallengesDate(displayDateId)}
          />
        </div>
      ) : isTodayClosedView && closedSummaryRecord ? (
        <div key="closed-day-summary" className="ui-enter-surface">
          <ClosedDaySummaryCard
            dayRecord={closedSummaryRecord}
            todayId={displayDateId}
            tasks={displayTasks}
            habits={scheduledHabits}
            historyLogs={historyLogs}
            segments={segments}
            reflection={displayReflection}
            sessions={sessions}
            chillSessions={chillSessions}
            canStartNewDayEarly={canStartNewDayEarly}
            onStartNewDayEarly={() => setEarlyStartUnlocked(true)}
            onReopen={() => handleReopenClosedDay(closedSummaryRecord.dateId)}
            onInspectFullSummary={() => setDaySummaryOpen(true)}
          />
        </div>
      ) : isWaitingForStartTime ? (
        <section key="waiting-for-start" aria-live="polite" className="app-panel rounded-3xl border border-border/80 bg-card/85 px-5 py-8 text-center shadow-sm sm:px-8">
          <p className="font-serif text-lg font-bold text-foreground">Your day setup opens at {settings.dayStartTime}</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            The day has not started yet. You can plan your journal or challenges in the sidebar, or unlock today’s start setup early if you’re ready now.
          </p>
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={() => setEarlyStartUnlocked(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Sunrise className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Start New Day Early</span>
            </button>
          </div>
        </section>
      ) : (
        <div key="active-day-workspace" className="ui-enter-surface flex flex-col gap-2.5 sm:gap-5">
            {/* ── 3. Subject / Category Filter Bar ── */}
            <SubjectFilterBar
              tasks={activeTasks}
              selectedCategoryId={selectedCategoryId}
              onSelectCategory={setSelectedCategoryId}
            />

            <div className="space-y-3 sm:space-y-6" data-keyboard-primary tabIndex={-1}>
            {subtaskPick && (
              <div role="status" aria-live="polite" tabIndex={-1} data-subtask-pick-bar className="tasks-subtask-pick-bar">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-foreground sm:text-sm">
                    Pick parent for “{subtaskPick.title}”
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Move with ↑ / ↓ and press ← on a pending parent task · Esc to cancel
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => cancelSubtaskPick(true)}
                >
                  Cancel
                </Button>
              </div>
            )}
            {currentBlock && <section className="space-y-2" data-keyboard-list data-keyboard-priority-list aria-labelledby="today-block-tasks-heading">
              <h2 id="today-block-tasks-heading" className="px-1 text-sm font-semibold">
                Current block · {currentBlock.segment.name}
              </h2>
              {visibleBlockTasks.length > 0 ? <>
                <div className="sr-only" role="status">{blockReorder.announcement}</div>
                <ul {...blockReorder.handlers} data-subtask-pick-mode={subtaskPick ? 'true' : undefined} className="task-reorder-list app-panel">
                  {[...pendingBlockTasks, ...completedBlockTasks].map(task => (
                    <TodayTaskItem key={task.id} listInstance="today-block" task={task} completion={completion}
                      todayPriority={Boolean(blockDayPriorities?.includes(task.id))}
                      category={categories.find(category => category.id === task.categoryId)}
                      activeBlockName={currentBlock.segment.name}
                      scheduledNow={isScheduledTaskActiveNow(task, now.getTime(), settings.defaultTaskDuration)}
                      recordedMinutes={taskFocusProgress(task.id, effectiveDurationNow).totalSeconds / 60}
                      childTasks={blockHierarchy.childrenByParentId.get(task.id)}
                      childFocusMinutes={(childId) => taskFocusProgress(childId, effectiveDurationNow).totalSeconds / 60}
                      onToggleChildTask={(childId) => toggleTaskStatus(childId)}
                      onUnnestChildTask={handleUnnestChildTask}
                      onToggleChecklistItem={(subId) => taskApi.toggleSubtask(task.id, subId)}
                      onInspectChecklistItem={(item) => handleInspectChecklistItem(task.id, item)}
                      subtaskPickSource={subtaskPick?.childId === task.id}
                      subtaskPickCandidate={Boolean(subtaskPick && subtaskPick.childId !== task.id && task.status === 'pending')}
                      onArrowLeftTask={handleArrowLeftTask}
                      onToggleStatus={toggleTaskStatus} onStartFocus={handleStartFocus} onInspect={handleInspectTask}
                      selecting={selecting}
                      selected={visibleSelection.has(task.id)}
                      onSelect={toggleSelected}
                      exiting={exitTransition.getExitingKind(task.id)}
                      isDragging={blockReorder.activeId === task.id} />
                  ))}
                </ul>
              </> : <p className="app-panel px-4 py-3 text-xs text-muted-foreground">
                {selectedCategoryId ? 'No linked tasks in this category.' : 'No tasks are linked to this block yet.'}
              </p>}
            </section>}

            <section className="space-y-2" data-keyboard-list aria-labelledby="today-tasks-heading">
              {currentBlock && <h2 id="today-tasks-heading" className="px-1 text-sm font-semibold">Today’s tasks</h2>}
              {!currentBlock && <h2 id="today-tasks-heading" className="sr-only">Today’s tasks</h2>}
              {filteredActiveTasks.length === 0 && (
                <div className="ui-enter-surface app-glass-surface overflow-hidden py-12 text-center rounded-2xl border border-dashed border-border/60 bg-muted/10">
                  <p className="text-sm font-semibold text-foreground">All clear for now</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {selectedCategoryId
                      ? 'No pending tasks for this category.'
                      : 'No pending tasks for today. Your planned tasks will appear here.'}
                  </p>
                </div>
              )}
              <div className="sr-only" role="status">{taskReorder.announcement}</div>
              <ul {...taskReorder.handlers} data-subtask-pick-mode={subtaskPick ? 'true' : undefined} className={`task-reorder-list ${filteredActiveTasks.length ? 'app-panel' : ''}`}>
                {filteredActiveTasks.map(task => (
                  <TodayTaskItem key={task.id} task={task} completion={completion}
                    todayPriority={Boolean((displayDayRecord?.topPriorities ?? todayRecord?.topPriorities)?.includes(task.id))}
                    category={categories.find(category => category.id === task.categoryId)}
                    activeBlockName={currentBlockTaskIds.has(task.id) ? currentBlock?.segment.name : undefined}
                    scheduledNow={isScheduledTaskActiveNow(task, now.getTime(), settings.defaultTaskDuration)}
                    recordedMinutes={taskFocusProgress(task.id, effectiveDurationNow).totalSeconds / 60}
                    childTasks={todayHierarchy.childrenByParentId.get(task.id)}
                    childFocusMinutes={(childId) => taskFocusProgress(childId, effectiveDurationNow).totalSeconds / 60}
                    onToggleChildTask={(childId) => toggleTaskStatus(childId)}
                    onUnnestChildTask={handleUnnestChildTask}
                    onToggleChecklistItem={(subId) => taskApi.toggleSubtask(task.id, subId)}
                    onInspectChecklistItem={(item) => handleInspectChecklistItem(task.id, item)}
                    subtaskPickSource={subtaskPick?.childId === task.id}
                    subtaskPickCandidate={Boolean(subtaskPick && subtaskPick.childId !== task.id && task.status === 'pending')}
                    onArrowLeftTask={handleArrowLeftTask}
                    onToggleStatus={toggleTaskStatus} onStartFocus={handleStartFocus} onInspect={handleInspectTask}
                    selecting={selecting}
                    selected={visibleSelection.has(task.id)}
                    onSelect={toggleSelected}
                    exiting={exitTransition.getExitingKind(task.id)}
                    isDragging={taskReorder.activeId === task.id} />
                ))}
              </ul>
            </section>
            </div>

            <OverdueTasksCard excludeIds={otherDateBlockTaskIds} categoryId={selectedCategoryId} />

            {/* ── 6. Completed Tasks Accordion ── */}
            {filteredCompletedTasks.length > 0 && (
              <div key="completed-tasks" className="pt-4 border-t border-border/50 overflow-hidden">
                <button
                  type="button"
                  aria-expanded={showCompleted}
                  aria-controls="today-completed-tasks"
                  onClick={() => setShowCompleted((prev) => !prev)}
                  className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors mb-3 select-none"
                >
                  {showCompleted ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  <span>Completed Tasks ({filteredCompletedTasks.length})</span>
                </button>

                <CssCollapse open={showCompleted}>
                  <div
                    id="today-completed-tasks"
                    className="app-panel overflow-hidden"
                  >
                    {filteredCompletedTasks.map((task) => {
                      const category = categories.find((c) => c.id === task.categoryId);
                      return (
                        <TodayTaskItem
                          key={task.id}
                          task={task}
                          todayPriority={Boolean((displayDayRecord?.topPriorities ?? todayRecord?.topPriorities)?.includes(task.id))}
                          completion={completion}
                          category={category}
                          activeBlockName={currentBlockTaskIds.has(task.id) ? currentBlock?.segment.name : undefined}
                          recordedMinutes={taskFocusProgress(task.id, effectiveDurationNow).totalSeconds / 60}
                          childTasks={todayHierarchy.childrenByParentId.get(task.id)}
                          childFocusMinutes={(childId) => taskFocusProgress(childId, effectiveDurationNow).totalSeconds / 60}
                          onToggleChildTask={(childId) => toggleTaskStatus(childId)}
                          onToggleChecklistItem={(subId) => taskApi.toggleSubtask(task.id, subId)}
                          onInspectChecklistItem={(item) => handleInspectChecklistItem(task.id, item)}
                          onToggleStatus={toggleTaskStatus}
                          onStartFocus={handleStartFocus}
                          onInspect={handleInspectTask}
                          selecting={selecting}
                          selected={visibleSelection.has(task.id)}
                          onSelect={toggleSelected}
                          exiting={exitTransition.getExitingKind(task.id)}
                          isDraggable={false}
                        />
                      );
                    })}
                  </div>
                </CssCollapse>
              </div>
            )}

            {/* ── 7. Finish Day Anchor Button ── */}
            <div className="flex justify-center pb-2 pt-4 sm:pb-4 sm:pt-8">
              <button
                type="button"
                onClick={openDayClosure}
                title={showKeyboardHints ? shortcutBinding(settings.keyboardBindings, 'nav:close-day') : undefined}
                className="group flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground shadow-lg shadow-primary/25 transition-[transform,opacity,background-color] hover:scale-[1.02] active:scale-[0.98] sm:rounded-2xl sm:px-6 sm:py-3 sm:text-sm"
              >
                <MoonStar className="w-4 h-4 group-hover:-rotate-12 transition-transform" />
                <span>Day Closure</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <aside className="flex min-w-0 flex-col gap-2.5 sm:gap-4 xl:sticky xl:top-4 xl:self-start">
        <div ref={desktopChallengeTrigger} className="hidden xl:block">{challengesEntry}</div>

        <section aria-live="polite" className="app-panel p-3.5 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-[10px] font-medium uppercase tracking-[.18em] text-muted-foreground">Current block</p>
            {currentBlock && <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" /> Live</span>}
          </div>
          {currentBlock ? (
            <>
              <div className="mb-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate font-serif text-lg font-semibold text-foreground">{currentBlock.segment.name}</h2>
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground"><Clock className="h-3 w-3" />{currentBlock.segment.startTime}–{currentBlock.segment.endTime}{currentBlock.fromPreviousDay ? ' · from last night' : ''}</p>
                </div>
                {currentBlockHabits.length > 0 && <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{currentBlockDone} / {currentBlockHabits.length} habits</span>}
              </div>
              <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                {currentBlockHabits.map((habit) => {
                  const state = historyLogs[habit.id]?.[currentBlock.dateId];
                  const done = state?.status === 'finished' || completion.isCompleting(habit.id);
                  const canToggleBlockHabit = permissions.canToggleBlockHabits;
                  return <div key={habit.id} data-completing={completion.isCompleting(habit.id) || undefined} className="flex w-full items-center gap-2 app-row px-2.5 py-2 transition-opacity duration-[420ms] ease-[cubic-bezier(.22,1,.36,1)]">
                    <CompletionCheckbox
                      checked={done}
                      completing={completion.isCompleting(habit.id)}
                      fixedSizeClass="size-6"
                      disabled={!canToggleBlockHabit}
                      title={!canToggleBlockHabit ? (isTodayClosedView ? 'Day closed — reopen day to log habits' : 'Start your day first to log habits') : undefined}
                      label={`${done ? 'Unmark' : 'Complete'} ${habit.name}`}
                      className="disabled:cursor-not-allowed disabled:opacity-45"
                      onClick={(event) => {
                        if (!canToggleBlockHabit) return;
                        completion.toggleCompletion(habit.id, state?.status === 'finished', event.currentTarget, () => updateHistoryState(habit.id, currentBlock.dateId, { status: state?.status === 'finished' ? 'pending' : 'finished', ...(state?.value !== undefined ? { value: state.value } : {}) }));
                      }}
                    />
                    <CompletionTitle
                      as="button"
                      interactive
                      completed={state?.status === 'finished'}
                      completing={completion.isCompleting(habit.id)}
                      onClick={() => setLocation('/habit-tracker')}
                      className="min-w-0 flex-1 truncate text-left text-xs font-medium"
                    >
                      {habit.name}
                    </CompletionTitle>
                    <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide text-primary/75">Habit</span>
                  </div>;
                })}
                {currentBlockTasks.length + currentBlockHabits.length === 0 && <p className="rounded-xl border border-dashed border-border/60 px-3 py-4 text-xs text-muted-foreground">No tasks or habits linked to this block.</p>}
              </div>
              {!permissions.canToggleBlockHabits && currentBlockHabits.length > 0 && (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  {isTodayClosedView ? 'Day closed · Reopen day to log block habits.' : 'Start your day first to log block habits.'}
                </p>
              )}
              {currentBlockTasks.length > 0 && <p className="mt-2 text-xs text-muted-foreground">{currentBlockTasks.length} linked {currentBlockTasks.length === 1 ? 'task' : 'tasks'} in the task list</p>}
              <button type="button"
                onKeyDown={event => requestFocusedDelete(event, settings, {
                  title: `Delete “${currentBlock.segment.name}”?`, description: 'Linked tasks will stay in your task list.',
                  confirm: 'Delete block', run: () => deleteSegmentOnDate(currentBlock.segment.id, currentBlock.dateId),
                })}
                aria-label={`View ${currentBlock.segment.name} in Schedule`} onClick={() => setLocation(`/schedule?date=${currentBlock.dateId}`)} className="mt-3 text-xs font-semibold text-primary hover:underline">View in Schedule</button>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold text-foreground">No block is active right now</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Habits appear here. Linked tasks are highlighted in your task list while their block is active.</p>
              <button type="button" onClick={() => setLocation('/daily-blocks')} className="mt-3 text-xs font-semibold text-primary hover:underline">Manage daily blocks</button>
            </>
          )}
        </section>
        <section className="app-panel p-3.5 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground"><BookOpen className="h-4 w-4" /></span>
              <p className="text-[10px] font-medium uppercase tracking-[.18em] text-muted-foreground">
                {isTodayClosedView ? 'Closed day journal' : 'Today’s journal'}
              </p>
            </div>
            <span className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ${isTodayClosedView ? 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-300' : displayReflection ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : todayHasJournalDraft ? 'bg-primary/10 text-primary' : 'bg-muted/60 text-muted-foreground'}`}>
              {isTodayClosedView ? 'Ended day' : displayReflection ? 'Saved' : todayHasJournalDraft ? 'Draft' : isNotStartedView ? 'Pre-day' : 'Open'}
            </span>
          </div>
          <p className="min-h-10 text-sm leading-relaxed text-muted-foreground line-clamp-2">
            {journalPreview || (isTodayClosedView ? `No journal reflection recorded on ${displayDateId}.` : todayHasJournalDraft ? 'Your unfinished notes are saved on this device.' : isNotStartedView ? 'Jot down morning intentions or pre-day reflections anytime.' : 'Save a thought from today while it is still fresh.')}
          </p>
          <button type="button" onClick={() => setJournalDate(displayDateId)} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-primary/20 bg-primary/10 px-3 py-2.5 text-xs font-semibold text-primary transition hover:border-primary/35 hover:bg-primary/15">
            <BookOpen className="h-3.5 w-3.5" />
            {isTodayClosedView ? 'View ended day’s journal' : displayReflection ? 'Edit journal' : todayHasJournalDraft ? 'Continue draft' : 'Write today’s journal'}
          </button>
        </section>
        <TodayFocusNotes sessions={sessions} dateId={displayDateId} />
      </aside>
      </div>

      {/* ── Modals & Drawers ── */}
      <TodayChallengesPanel
        key={displayDateId}
        todayId={displayDateId}
        open={challengesOpen}
        results={displayChallenges}
        actions={challengeActions}
        readOnly={permissions.isReadOnlyClosed}
        outcomesLocked={!permissions.canScoreChallenges}
        onStartDay={() => setStartDayModalOpen(true)}
        onReopenDay={closedSummaryRecord ? () => handleReopenClosedDay(closedSummaryRecord.dateId) : undefined}
        onOpenChange={open => setChallengesDate(open ? displayDateId : null)}
        returnFocus={() => {
          const trigger = [desktopChallengeTrigger.current, mobileChallengeTrigger.current].find(node => node?.getClientRects().length);
          trigger?.querySelector('button')?.focus({ preventScroll: true });
        }}
      />
      <TaskInspectorDrawer
        task={inspectingTask}
        isOpen={Boolean(inspectingTask)}
        onClose={() => setInspectingTask(null)}
        onRestoreFocus={restoreInspectFocus}
        onDeleteTask={async (deletedTask, childStrategy) => {
          inspectAdjacentIdsRef.current = computeAdjacentTaskFocusCandidates(
            visibleTaskIdsOrder,
            new Set([deletedTask.id]),
            deletedTask.parentTaskId,
          );
          try {
            const done = await exitTransition.animateAndCommit(
              [deletedTask.id],
              'deleting',
              () => taskApi.deleteTask(deletedTask.id, childStrategy ? { childStrategy } : undefined),
              { parentTaskId: deletedTask.parentTaskId },
            );
            if (done) toast.success('Moved to Trash.');
          } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not delete this task.');
          }
        }}
        onMoveTaskDate={async (movedTask, dateId) => {
          if (dateId === todayId) {
            await taskApi.moveTaskDate(movedTask.id, dateId);
            return;
          }
          inspectAdjacentIdsRef.current = computeAdjacentTaskFocusCandidates(
            visibleTaskIdsOrder,
            new Set([movedTask.id]),
            movedTask.parentTaskId,
          );
          setInspectingTask(null);
          try {
            const done = await exitTransition.animateAndCommit(
              [movedTask.id],
              'moving',
              () => taskApi.moveTaskDate(movedTask.id, dateId),
              { parentTaskId: movedTask.parentTaskId },
            );
            if (done) toast.success(`Moved to ${formatTaskDate(dateId)}.`);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not reschedule task.');
          }
        }}
      />

      <StartDayModal
        isOpen={startDayModalOpen}
        onClose={() => setStartDayModalOpen(false)}
      />

      <DayDrilldownModal
        dateId={daySummaryOpen ? (closedSummaryRecord?.dateId ?? displayDateId) : null}
        readOnly={isTodayClosedView}
        onReopenDay={closedSummaryRecord ? () => handleReopenClosedDay(closedSummaryRecord.dateId) : undefined}
        onClose={() => setDaySummaryOpen(false)}
      />
      <EndDayModal
        isOpen={endDayModalOpen}
        onClose={() => {
          setEndDayModalOpen(false);
          setEndDayTargetDateId(null);
        }}
        dateId={endDayTargetDateId ?? undefined}
      />

      <TodayJournalModal
        isOpen={Boolean(journalDate)}
        onClose={() => setJournalDate(null)}
        dateId={effectiveJournalDate}
        existingReflection={journalDate && journalDate !== displayDateId
          ? reflections.find(entry => entry.date === journalDate) : displayReflection}
        journalLoaded={journalLoaded}
        draft={journalDraft}
        readOnly={permissions.isReadOnlyClosed}
        preStart={isNotStartedView}
        onReopenDay={closedSummaryRecord ? () => handleReopenClosedDay(closedSummaryRecord.dateId) : undefined}
        onSave={saveReflection}
      />

      <CssPresence open={selectedTasks.length > 0}>
        {(state) => selectedTasks.length > 0 && (
          <TaskBulkDrawer
            presenceState={state}
            tasks={selectedTasks}
            allTasks={allTasks}
            categories={categories}
            goals={goals}
            ready={canBulkAct}
            slow={bulkSlowWrites > 0}
            history={bulkHistory}
            onExpandedChange={setBulkExpanded}
            onClose={() => closeSelection(true)}
            onApply={editSelection}
            moveReplacesOccurrence={(day) => moveReplacesOccurrence(selectedIds, day)}
            onQuickAction={(action) => {
              if (action === 'move' || action === 'trash') {
                setBulkModalError('');
                setMoveConfirmation('');
                setBulkModal({ kind: action, ids: selectedIds });
              } else {
                void applyBulk(action);
              }
            }}
          />
        )}
      </CssPresence>

      <Dialog open={Boolean(bulkModal)} onOpenChange={(open) => { if (!open && !bulkModalBusy) setBulkModal(null); }}>
        {bulkModal && (() => {
          const trashLinkedChildren = bulkModal.kind === 'trash'
            ? countActiveLinkedChildren(taskApi.allTasks, bulkModal.ids)
            : 0;
          const plural = bulkModal.kind === 'trash' && bulkModal.ids.length > 1;
          return (
            <DialogContent
              className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto"
              onCloseAutoFocus={(event) => {
                if (exitTransition.isAnyExiting || exitTransition.lastAdjacentRef.current.length) {
                  event.preventDefault();
                  exitTransition.restoreFocusToCandidates(exitTransition.lastAdjacentRef.current);
                }
              }}
            >
              <DialogHeader>
                <DialogTitle>{bulkModal.kind === 'move' ? 'Reschedule tasks' : 'Move to Trash?'}</DialogTitle>
                <DialogDescription>
                  {bulkModal.kind === 'move'
                    ? 'Choose a planned day. Start times and deadlines are preserved.'
                    : trashLinkedChildren > 0
                      ? `${plural ? 'These selected tasks have' : 'This task has'} ${trashLinkedChildren} linked ${trashLinkedChildren === 1 ? 'subtask' : 'subtasks'}. Move them to Trash too or keep them as standalone tasks?`
                      : `You can restore ${bulkModal.ids.length === 1 ? 'this task' : `these ${bulkModal.ids.length} tasks`} from Data & Storage.`}
                </DialogDescription>
              </DialogHeader>
              {bulkModalError && <p role="alert" className="text-sm text-destructive">{bulkModalError}</p>}
              {bulkModalBusy && bulkSlowWrites > 0 && (
                <p role="status" className="text-sm text-muted-foreground">Waiting for storage to confirm this change.</p>
              )}
              {bulkModal.kind === 'move' && (
                moveConfirmation ? (
                  <>
                    <p role="status" className="text-sm">
                      This series already has an occurrence on {formatTaskDate(moveConfirmation)}. The moved task takes its place on that day.
                    </p>
                    <DialogFooter>
                      <Button variant="outline" disabled={bulkModalBusy} onClick={() => setMoveConfirmation('')}>Choose another date</Button>
                      <Button disabled={bulkModalBusy} onClick={() => void moveSelection(moveConfirmation, true)}>Move occurrence</Button>
                    </DialogFooter>
                  </>
                ) : (
                  <TaskDateOptions
                    todayId={todayId}
                    initialDateId={todayId}
                    allowUnscheduled={!bulkModal.ids.some((id) => { const item = taskApi.getTaskById(id); return Boolean(item && isRepeatingTask(item)); })}
                    submitLabel="Move tasks"
                    disabled={bulkModalBusy}
                    onSelect={(date) => void moveSelection(date)}
                  />
                )
              )}
              {bulkModal.kind === 'trash' && (
                <DialogFooter className="flex-wrap gap-2">
                  <Button variant="outline" disabled={bulkModalBusy} onClick={() => setBulkModal(null)}>Cancel</Button>
                  {trashLinkedChildren > 0 ? (
                    <>
                      <Button variant="outline" disabled={bulkModalBusy} onClick={() => void applyBulk('delete', 'orphan')}>
                        {plural ? 'Delete selected only' : 'Delete task only'}
                      </Button>
                      <Button variant="destructive" disabled={bulkModalBusy} onClick={() => void applyBulk('delete', 'cascade')}>
                        {plural ? 'Delete tasks & subtasks' : 'Delete task & subtasks'}
                      </Button>
                    </>
                  ) : (
                    <Button variant="destructive" disabled={bulkModalBusy} onClick={() => void applyBulk('delete')}>Move to Trash</Button>
                  )}
                </DialogFooter>
              )}
            </DialogContent>
          );
        })()}
      </Dialog>

      <PowerballActionIsland
        open={!selecting && Boolean(powerballActiveId)}
        activeTaskId={powerballActiveId}
        isSubtask={Boolean(powerballActiveTask?.parentTaskId)}
        categories={categories}
        hoveredAction={powerballHoveredAction}
        isTodayPriority={Boolean(powerballActiveId && (displayDayRecord?.topPriorities ?? todayRecord?.topPriorities)?.includes(powerballActiveId))}
        currentPriority={powerballActiveTask?.priority}
        currentCategoryId={powerballActiveTask?.categoryId}
      />
      {newCategoryTarget && (
        <CategoryManagerModal
          isOpen
          initialCreateOpen
          selectedCategoryId={newCategoryTarget.categoryId}
          onClose={closeNewCategoryModal}
          onSelectCategory={(categoryId) => { void handleSelectNewCategory(categoryId); }}
        />
      )}
    </div>
  );
}
