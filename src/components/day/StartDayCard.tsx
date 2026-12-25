import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { format, parseISO, subDays } from 'date-fns';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flag,
  Maximize2,
  MoonStar,
  Star,
  Sunrise,
  Target,
} from 'lucide-react';
import { CssCollapse } from '@/components/ui/css-motion';
import { JournalPrompts, JournalRatingRow } from '@/components/JournalPrompts';
import { PastJournalsModal } from '@/components/day/PastJournalsModal';
import { useDayCycle } from '@/hooks/useDayCycle';
import { useTasks } from '@/hooks/useTasks';
import { useReflections, type ReflectionEntry } from '@/hooks/useReflections';
import { useCategories } from '@/hooks/useCategories';
import { useSettings } from '@/context/SettingsContext';
import { useWallClock } from '@/hooks/useWallClock';
import { computeDayTimingStatus, formatVarianceLabel } from '@/utils/dayScheduleTiming';
import { formatDurationSeconds } from '@/utils/focusTime';
import { formatShortClock } from '@/utils/dayWindow';
import { journalForEntry, journalRatingScale } from '@/utils/journalMethods';
import { dayRatingLabel } from '@/utils/dayRating';
import {
  classifyStartDayPriority,
  filterPriorityTasksByTitleAndCategory,
  orderPriorityTasksWithSubtasks,
  START_DAY_RECOMMENDED_PRIORITIES,
  toggleStartDayPriority,
} from '@/utils/startDayPriorities';
import { WorkspaceSearchInput } from '@/components/ui/workspace-search-input';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

const STORAGE_BRIEF_COLLAPSED_KEY = 'lumina_yesterday_collapsed';

function formatBriefDate(dateId: string): string {
  try {
    return format(parseISO(dateId), 'EEEE, MMMM d');
  } catch {
    return dateId;
  }
}

interface StartDayCardProps {
  canReturnToClosedSummary?: boolean;
  onReturnToClosedSummary?: () => void;
  plannedChallengesCount?: number;
  onOpenChallenges?: () => void;
}

export function StartDayCard({
  canReturnToClosedSummary = false,
  onReturnToClosedSummary,
  plannedChallengesCount = 0,
  onOpenChallenges,
}: StartDayCardProps = {}) {
  const briefPanelId = useId();
  const { yesterdayRecord, todayRecord, startDay, todayId } = useDayCycle();
  const { todayTasks, overdueTasks } = useTasks();
  const { reflections, isLoaded: reflectionsLoaded } = useReflections();
  const { categories } = useCategories();
  const { settings } = useSettings();
  const nowMs = useWallClock(30_000);

  const recommendedLimit = settings.topPrioritiesCount || START_DAY_RECOMMENDED_PRIORITIES;

  const pendingTodayTasks = useMemo(
    () => todayTasks.filter((task) => task.status === 'pending' && !task.deletedAt),
    [todayTasks],
  );

  const [selectedPriorities, setSelectedPriorities] = useState<string[]>([]);
  const [prioritySearchQuery, setPrioritySearchQuery] = useState('');
  const [prefilledFromNightBefore, setPrefilledFromNightBefore] = useState(false);
  const userTouchedRef = useRef(false);
  const lastSeededDateRef = useRef<string | null>(null);
  const startingRef = useRef(false);
  const [starting, setStarting] = useState(false);
  const [confirmStartOpen, setConfirmStartOpen] = useState(false);
  const [confirmedPriorities, setConfirmedPriorities] = useState<string[]>([]);

  const [pastJournalsOpen, setPastJournalsOpen] = useState(false);
  const [briefCollapsed, setBriefCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(STORAGE_BRIEF_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Reset manual-edit guard whenever the logical day changes.
  useEffect(() => {
    if (lastSeededDateRef.current !== todayId) {
      userTouchedRef.current = false;
      lastSeededDateRef.current = todayId;
      setSelectedPriorities([]);
      setPrioritySearchQuery('');
      setPrefilledFromNightBefore(false);
    }
  }, [todayId]);

  // Pre-fill top priorities scheduled the night before on the closed-day card.
  useEffect(() => {
    if (userTouchedRef.current) return;
    const preset = todayRecord?.topPriorities ?? [];
    if (!preset.length || !pendingTodayTasks.length) return;
    const validIds = new Set(pendingTodayTasks.map((task) => task.id));
    const validPreset = preset.filter((id) => validIds.has(id));
    if (validPreset.length > 0) {
      setSelectedPriorities(validPreset);
      setPrefilledFromNightBefore(true);
    }
  }, [todayRecord?.topPriorities, pendingTodayTasks]);

  const startTimingPreview = useMemo(
    () =>
      computeDayTimingStatus({
        dateId: todayId,
        timestampIso: new Date(nowMs).toISOString(),
        expectedTime: settings.dayStartTime,
        dayStartTime: settings.dayStartTime,
        graceMinutes: settings.dayScheduleGraceMinutes,
        kind: 'start',
      }),
    [todayId, nowMs, settings.dayStartTime, settings.dayScheduleGraceMinutes],
  );
  const startTimingLabel = formatVarianceLabel(startTimingPreview.varianceMinutes, startTimingPreview.status);

  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  );

  const pendingTasksById = useMemo(
    () => new Map(pendingTodayTasks.map((task) => [task.id, task])),
    [pendingTodayTasks],
  );
  const filteredPendingTodayTasks = useMemo(
    () =>
      filterPriorityTasksByTitleAndCategory(
        pendingTodayTasks,
        prioritySearchQuery,
        (categoryId) => (categoryId ? categoryById.get(categoryId)?.name : undefined),
      ),
    [pendingTodayTasks, prioritySearchQuery, categoryById],
  );
  const orderedPriorityRows = useMemo(
    () => orderPriorityTasksWithSubtasks(filteredPendingTodayTasks),
    [filteredPendingTodayTasks],
  );
  const isPrioritySearchActive = prioritySearchQuery.trim().length > 0;

  const yesterdayDateId = useMemo(() => {
    try {
      return format(subDays(new Date(`${todayId}T12:00:00`), 1), 'yyyy-MM-dd');
    } catch {
      return '';
    }
  }, [todayId]);

  const latestPastEntry: ReflectionEntry | undefined = useMemo(
    () =>
      reflections
        .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry.date) && entry.date < todayId)
        .sort((a, b) => b.date.localeCompare(a.date))[0],
    [reflections, todayId],
  );
  const latestJournal = latestPastEntry ? journalForEntry(latestPastEntry) : null;
  const latestPreviewLine = latestJournal?.answers.find((answer) => answer.trim())?.trim() ?? '';
  const latestRating = latestPastEntry?.rating ?? 0;
  const latestRatingScale = latestPastEntry ? journalRatingScale(latestPastEntry) : 0;
  const isLatestFromYesterday = Boolean(latestPastEntry && yesterdayDateId && latestPastEntry.date === yesterdayDateId);

  const toggleBriefCollapse = () => {
    setBriefCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_BRIEF_COLLAPSED_KEY, String(next));
      } catch {
        // Ignore private-storage quota failures.
      }
      return next;
    });
  };

  const togglePriority = (taskId: string) => {
    userTouchedRef.current = true;
    setSelectedPriorities((prev) => {
      const result = toggleStartDayPriority(prev, taskId, recommendedLimit);
      if (result.added && result.isOverRecommendedLimit) {
        toast.warning(
          result.next.length === recommendedLimit + 1
            ? `You’ve picked a ${recommendedLimit + 1}th priority — recommended limit is ${recommendedLimit}.`
            : `You’ve selected ${result.next.length} priorities (recommended limit is ${recommendedLimit}).`,
        );
      }
      return result.next;
    });
  };

  const handleStart = async (priorities: string[] = selectedPriorities, skipPriorities = false) => {
    if (startingRef.current) return;
    // Starting without priorities is an explicit choice through "Skip Priorities".
    if (priorities.length === 0 && !skipPriorities) return;
    startingRef.current = true;
    setStarting(true);
    try {
      await startDay({ topPriorities: priorities });
      toast.success('Have a productive day! karmyatra. is ready.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to start day');
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  };

  const formattedToday = formatBriefDate(todayId);

  return (
    <>
      <section
        aria-label="Start today setup"
        className="app-panel overflow-hidden rounded-3xl border border-border/80 bg-card/85 shadow-sm"
      >
        {/* Header */}
        <div className="flex flex-col gap-4 border-b border-border/60 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <Sunrise className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-serif text-lg font-bold tracking-tight text-foreground text-balance">
                Start Today
              </h2>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                <span>{formattedToday}</span>
                <span aria-hidden="true">·</span>
                <span>Target {formatShortClock(startTimingPreview.expectedTime, settings.timeFormat)}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    startTimingPreview.status === 'on_time'
                      ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                      : 'font-semibold text-amber-600 dark:text-amber-400'
                  }
                >
                  {startTimingLabel}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canReturnToClosedSummary && onReturnToClosedSummary && (
              <button
                type="button"
                onClick={onReturnToClosedSummary}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-background/60 px-3 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <MoonStar className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Closed Summary</span>
              </button>
            )}
            <button
              type="button"
              disabled={starting}
              onClick={() => { setConfirmedPriorities([]); setConfirmStartOpen(true); }}
              className="inline-flex min-h-10 items-center rounded-xl border border-border bg-background/60 px-3.5 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Skip Priorities
            </button>
            <button
              type="button"
              disabled={starting || selectedPriorities.length === 0}
              onClick={() => { setConfirmedPriorities(selectedPriorities); setConfirmStartOpen(true); }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{starting ? 'Starting…' : 'Start Today'}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="space-y-6 p-5 sm:p-6">
          {/* Yesterday Snapshot & Morning Readiness Strip (Single-elevation hairline grid) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                {yesterdayRecord ? 'Yesterday & Today’s Lineup' : 'Today’s Lineup'}
              </p>
              <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground tabular-nums">
                <span>{pendingTodayTasks.length} scheduled today</span>
                {onOpenChallenges && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={onOpenChallenges}
                      className="inline-flex items-center gap-1 font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Flag className="h-3 w-3" aria-hidden="true" />
                      <span>
                        {plannedChallengesCount > 0
                          ? `${plannedChallengesCount} ${plannedChallengesCount === 1 ? 'challenge' : 'challenges'} planned`
                          : 'Plan challenges'}
                      </span>
                    </button>
                  </>
                )}
                {overdueTasks.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-rose-600 dark:text-rose-400">
                      {overdueTasks.length} overdue waiting
                    </span>
                  </>
                )}
                {dayRatingLabel(yesterdayRecord?.summarySnapshot) ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                      <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                      {dayRatingLabel(yesterdayRecord?.summarySnapshot)} yesterday
                    </span>
                  </>
                ) : null}
              </p>
            </div>

            {yesterdayRecord && (
              <div className="grid grid-cols-2 divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/60 bg-background/45 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                <div className="px-4 py-3">
                  <p className="text-[11px] text-muted-foreground">Yesterday Focus</p>
                  <p className="mt-1 font-mono text-base font-bold tabular-nums text-foreground">
                    {yesterdayRecord.summarySnapshot
                      ? formatDurationSeconds(yesterdayRecord.summarySnapshot.totalFocusSeconds)
                      : '0m'}
                  </p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-[11px] text-muted-foreground">Yesterday Break</p>
                  <p className="mt-1 font-mono text-base font-bold tabular-nums text-teal-700 dark:text-teal-300">
                    {formatDurationSeconds(yesterdayRecord.summarySnapshot?.totalChillSeconds ?? 0)}
                  </p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-[11px] text-muted-foreground">Tasks Done</p>
                  <p className="mt-1 font-mono text-base font-bold tabular-nums text-foreground">
                    {yesterdayRecord.summarySnapshot?.tasksCompleted ?? 0}
                  </p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-[11px] text-muted-foreground">Habits Done</p>
                  <p className="mt-1 font-mono text-base font-bold tabular-nums text-foreground">
                    {yesterdayRecord.summarySnapshot?.habitsCompleted ?? 0}
                  </p>
                </div>
              </div>
            )}

            {yesterdayRecord?.intentionsForTomorrow && (
              <div className="rounded-2xl border border-primary/20 bg-primary/[0.05] px-4 py-3 text-xs">
                <p className="font-semibold text-primary">
                  Last night’s intentions for today
                </p>
                <p className="mt-1 italic leading-relaxed text-foreground/90">
                  &ldquo;{yesterdayRecord.intentionsForTomorrow}&rdquo;
                </p>
              </div>
            )}
          </div>

          {/* Inline Priority Picker */}
          <div className="border-t border-border/60 pt-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  <Target className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>Choose up to {recommendedLimit} Top Priorities</span>
                </h3>
                {prefilledFromNightBefore && (
                  <span className="text-xs font-medium text-primary">
                    <span aria-hidden="true">· </span>Pre-filled from last night
                  </span>
                )}
              </div>
              <span
                className={cn(
                  'font-mono text-xs tabular-nums',
                  selectedPriorities.length > recommendedLimit
                    ? 'font-semibold text-rose-600 dark:text-rose-400'
                    : 'text-muted-foreground',
                )}
              >
                {selectedPriorities.length}/{recommendedLimit} selected
              </span>
            </div>

            {selectedPriorities.length > recommendedLimit && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-500" aria-hidden="true" />
                <span>
                  You’ve chosen {selectedPriorities.length} priorities (recommended max is {recommendedLimit}). Selections past {recommendedLimit} are highlighted in red.
                </span>
              </div>
            )}

            {pendingTodayTasks.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border/60 px-4 py-5 text-center text-xs text-muted-foreground">
                No tasks scheduled for today yet. Start Today whenever you’re ready and add tasks anytime.
              </p>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <WorkspaceSearchInput
                    value={prioritySearchQuery}
                    onValueChange={setPrioritySearchQuery}
                    onClear={() => setPrioritySearchQuery('')}
                    placeholder="Search title or category…"
                    aria-label="Search today’s priority tasks"
                    containerClassName="flex-1"
                  />
                  {isPrioritySearchActive && (
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                      {filteredPendingTodayTasks.length}/{pendingTodayTasks.length}
                    </span>
                  )}
                </div>
                {filteredPendingTodayTasks.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed border-border/60 px-4 py-4 text-xs text-muted-foreground">
                    <span>No tasks match “{prioritySearchQuery.trim()}”.</span>
                    <button
                      type="button"
                      onClick={() => setPrioritySearchQuery('')}
                      className="rounded font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Clear search
                    </button>
                  </div>
                ) : (
                  <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                    {orderedPriorityRows.map(({ task, depth, childCount }) => {
                      const { isSelected, isOverLimit } = classifyStartDayPriority(
                        selectedPriorities,
                        task.id,
                        recommendedLimit,
                      );
                      const category = task.categoryId ? categoryById.get(task.categoryId) : undefined;
                      const priorityRank = isSelected ? selectedPriorities.indexOf(task.id) + 1 : null;
                      const orphanParentTitle = depth === 0 && task.parentTaskId
                        ? pendingTasksById.get(task.parentTaskId)?.title
                        : undefined;

                      return (
                        <div
                          key={task.id}
                          className={depth === 1 ? 'ml-2 border-l-2 border-border/60 pl-3' : undefined}
                        >
                          <button
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => togglePriority(task.id)}
                            className={cn(
                              'flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              depth === 1 ? 'min-h-10 py-2' : 'min-h-11 py-2.5',
                              isOverLimit
                                ? 'border-rose-500/60 bg-rose-500/12 text-rose-700 dark:text-rose-300 font-medium'
                                : isSelected
                                  ? 'border-primary/60 bg-primary/10 text-foreground font-medium'
                                  : 'border-border/60 bg-background/45 text-foreground hover:bg-muted/40',
                            )}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <p className={cn('truncate', depth === 1 ? 'text-xs' : 'text-[13px]')}>{task.title}</p>
                                {depth === 1 && (
                                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                    Subtask
                                  </span>
                                )}
                                {orphanParentTitle && (
                                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                    Subtask of “{orphanParentTitle}”
                                  </span>
                                )}
                                {childCount > 0 && (
                                  <span className="shrink-0 rounded bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-muted-foreground">
                                    {childCount} sub
                                  </span>
                                )}
                              </div>
                              {(category || task.priority) && (
                                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
                                  {category && <span>{category.name}</span>}
                                  {category && task.priority && <span aria-hidden="true">·</span>}
                                  {task.priority && <span>P{task.priority}</span>}
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-2.5">
                              {priorityRank !== null && (
                                <span
                                  className={cn(
                                    'font-mono text-[11px] font-semibold tabular-nums',
                                    isOverLimit ? 'text-rose-600 dark:text-rose-300' : 'text-primary',
                                  )}
                                >
                                  #{priorityRank}
                                </span>
                              )}
                              {task.estimatedMinutes ? (
                                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                                  ~{task.estimatedMinutes}m
                                </span>
                              ) : null}
                              <span
                                className={cn(
                                  'flex h-5 w-5 items-center justify-center rounded-md border transition-colors',
                                  isOverLimit
                                    ? 'border-rose-500 bg-rose-500 text-white'
                                    : isSelected
                                      ? 'border-primary bg-primary text-primary-foreground'
                                      : 'border-border bg-background/60',
                                )}
                              >
                                {isSelected && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                              </span>
                            </div>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Collapsible Past-Day Brief Preview + Modal Trigger */}
          {(reflectionsLoaded || latestPastEntry) && (
            <div className="border-t border-border/60 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  aria-expanded={!briefCollapsed}
                  aria-controls={briefPanelId}
                  onClick={toggleBriefCollapse}
                  className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <BookOpen className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span className="font-semibold text-foreground">
                      {isLatestFromYesterday ? "Yesterday's Brief" : 'Last Brief'}
                    </span>
                    {latestPastEntry && (
                      <>
                        <span aria-hidden="true" className="text-muted-foreground">·</span>
                        <span className="text-muted-foreground tabular-nums">
                          {formatBriefDate(latestPastEntry.date)}
                        </span>
                      </>
                    )}
                    {briefCollapsed && latestRating > 0 && latestRatingScale > 0 && (
                      <>
                        <span aria-hidden="true" className="text-muted-foreground">·</span>
                        <span className="inline-flex items-center gap-0.5 font-medium text-amber-600 dark:text-amber-400 tabular-nums">
                          <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                          {latestRating}/{latestRatingScale}
                        </span>
                      </>
                    )}
                    {briefCollapsed && latestPreviewLine && (
                      <>
                        <span aria-hidden="true" className="hidden text-muted-foreground md:inline">·</span>
                        <span className="hidden max-w-xs truncate italic text-muted-foreground md:inline">
                          &ldquo;{latestPreviewLine}&rdquo;
                        </span>
                      </>
                    )}
                  </span>
                  <span className="ml-auto flex shrink-0 items-center gap-1 text-xs font-semibold text-primary">
                    <span>{briefCollapsed ? 'Show brief' : 'Hide'}</span>
                    {briefCollapsed ? (
                      <ChevronDown className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <ChevronUp className="h-4 w-4" aria-hidden="true" />
                    )}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setPastJournalsOpen(true)}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-border/70 bg-background/60 px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Maximize2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>Past Journals</span>
                </button>
              </div>

              <CssCollapse open={!briefCollapsed}>
                <div id={briefPanelId} className="pt-4 px-1">
                  {latestJournal ? (
                    <div className="space-y-3">
                      <JournalPrompts content={latestJournal} />
                      {latestRating > 0 && latestRatingScale !== 0 && (
                        <JournalRatingRow value={latestRating} max={latestRatingScale} />
                      )}
                    </div>
                  ) : (
                    <p className="py-3 text-center text-xs text-muted-foreground">
                      No earlier journal entries yet. Your past reflections will appear here once saved.
                    </p>
                  )}
                </div>
              </CssCollapse>
            </div>
          )}
        </div>
      </section>

      <PastJournalsModal
        isOpen={pastJournalsOpen}
        onClose={() => setPastJournalsOpen(false)}
        todayId={todayId}
        initialDateId={latestPastEntry?.date}
      />
      <ConfirmDialog
        open={confirmStartOpen}
        onOpenChange={setConfirmStartOpen}
        title="Start today?"
        description="This starts the day cycle and opens today’s workspace. Confirm that you’re ready to begin."
        confirmLabel={confirmedPriorities.length === 0 ? 'Start without priorities' : 'Start Today'}
        onConfirm={() => handleStart(confirmedPriorities, confirmedPriorities.length === 0)}
      />
    </>
  );
}
