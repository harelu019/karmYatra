import { EveningReviewShell } from './EveningReviewShell';
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  SunMedium,
  CheckCircle2,
  Clock,
  ArrowRight,
  Target,
  Flag,
  Star,
} from "lucide-react";
import { useDayCycle } from "../../hooks/useDayCycle";
import { useDayChallenges } from "../../hooks/useDayChallenges";
import { useTasks } from "../../hooks/useTasks";
import { useCategories } from "../../hooks/useCategories";
import { useReflections, ReflectionEntry } from "../../hooks/useReflections";
import { useSettings } from "../../context/SettingsContext";
import { computeDayTimingStatus, formatVarianceLabel } from "../../utils/dayScheduleTiming";
import { formatDurationSeconds } from "../../utils/focusTime";
import { dayRatingLabel } from "../../utils/dayRating";
import {
  countPriorityFamilies,
  filterPriorityTasksByTitleAndCategory,
  getPriorityFamilyMemberIds,
  getPriorityFamilyRank,
  orderPriorityTasksWithSubtasks,
  togglePriorityFamily,
} from "../../utils/startDayPriorities";
import { buildActiveChildrenMap, computeEffectiveEstimateMinutes } from "../../utils/taskHierarchy";
import { WorkspaceSearchInput } from "@/components/ui/workspace-search-input";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface StartDayModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function StartDayModal({ isOpen, onClose }: StartDayModalProps) {
  const { yesterdayRecord, todayRecord, startDay, todayId } = useDayCycle();
  const { todayTasks, overdueTasks } = useTasks();
  const { categories } = useCategories();
  const { challenges: todayChallenges } = useDayChallenges(todayId, undefined, isOpen);
  const { reflections } = useReflections();
  const { settings } = useSettings();


  const [selectedPriorities, setSelectedPriorities] = useState<string[]>([]);
  const [prioritySearchQuery, setPrioritySearchQuery] = useState('');
  const [prefilledFromNightBefore, setPrefilledFromNightBefore] = useState(false);
  const seededForOpenRef = useRef(false);
  const [nowIso, setNowIso] = useState(() => new Date().toISOString());

  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  );
  // Match StartDayCard by excluding finished and soft-deleted tasks from priority selection.
  const pendingTodayTasks = useMemo(
    () => todayTasks.filter((task) => task.status === 'pending' && !task.deletedAt),
    [todayTasks],
  );
  const pendingTasksById = useMemo(
    () => new Map(pendingTodayTasks.map((task) => [task.id, task])),
    [pendingTodayTasks],
  );
  const childrenByParentId = useMemo(
    () => buildActiveChildrenMap(pendingTodayTasks),
    [pendingTodayTasks],
  );
  const hasAnySubtask = useMemo(
    () => pendingTodayTasks.some((task) => Boolean(task.parentTaskId)),
    [pendingTodayTasks],
  );
  const filteredPendingTodayTasks = useMemo(
    () =>
      filterPriorityTasksByTitleAndCategory(
        pendingTodayTasks,
        prioritySearchQuery,
        (categoryId) => (categoryId ? categoryById.get(categoryId)?.name : undefined),
        pendingTodayTasks,
      ),
    [pendingTodayTasks, prioritySearchQuery, categoryById],
  );
  const orderedPriorityRows = useMemo(
    () => orderPriorityTasksWithSubtasks(filteredPendingTodayTasks),
    [filteredPendingTodayTasks],
  );
  const selectedFamilyCount = useMemo(
    () => countPriorityFamilies(selectedPriorities, pendingTodayTasks),
    [selectedPriorities, pendingTodayTasks],
  );
  const isPrioritySearchActive = prioritySearchQuery.trim().length > 0;

  useEffect(() => {
    if (!isOpen) return;
    setNowIso(new Date().toISOString());
    const id = window.setInterval(() => setNowIso(new Date().toISOString()), 30000);
    return () => window.clearInterval(id);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      seededForOpenRef.current = false;
      setPrefilledFromNightBefore(false);
      setSelectedPriorities([]);
      setPrioritySearchQuery('');
      return;
    }
    if (seededForOpenRef.current) return;
    const preset = todayRecord?.topPriorities ?? [];
    if (!preset.length) return;
    if (!pendingTodayTasks.length) return;
    const validIds = new Set(pendingTodayTasks.map((task) => task.id));
    const expanded: string[] = [];
    const seen = new Set<string>();
    for (const id of preset) {
      if (!validIds.has(id)) continue;
      for (const memberId of getPriorityFamilyMemberIds(pendingTodayTasks, id).memberIds) {
        if (validIds.has(memberId) && !seen.has(memberId)) {
          seen.add(memberId);
          expanded.push(memberId);
        }
      }
    }
    if (expanded.length > 0) {
      seededForOpenRef.current = true;
      setSelectedPriorities(expanded);
      setPrefilledFromNightBefore(true);
    }
  }, [isOpen, todayRecord?.topPriorities, pendingTodayTasks]);

  const startingRef = useRef(false);
  const [starting, setStarting] = useState(false);
  const [confirmStartOpen, setConfirmStartOpen] = useState(false);
  const [confirmedPriorities, setConfirmedPriorities] = useState<string[]>([]);

  if (!isOpen) return null;

  const startTimingPreview = computeDayTimingStatus({
    dateId: todayId,
    timestampIso: nowIso,
    expectedTime: settings.dayStartTime,
    dayStartTime: settings.dayStartTime,
    graceMinutes: settings.dayScheduleGraceMinutes,
    kind: 'start',
  });
  const startTimingLabel = formatVarianceLabel(startTimingPreview.varianceMinutes, startTimingPreview.status);

  // Find yesterday's reflection if available
  const yesterdayReflection = reflections.find(
    (e: ReflectionEntry) => e.date === yesterdayRecord?.dateId
  );

  const togglePriority = (taskId: string) => {
    seededForOpenRef.current = true;
    setSelectedPriorities((prev) => togglePriorityFamily(prev, taskId, pendingTodayTasks).next);
  };

  const handleStart = async (priorities: string[] = selectedPriorities, skipPriorities = false) => {
    if (startingRef.current) return;
    // Starting without priorities is an explicit choice through "Skip Priorities".
    if (priorities.length === 0 && !skipPriorities) return;
    startingRef.current = true;
    setStarting(true);
    try {
      await startDay({ topPriorities: priorities });
      toast.success("Have a productive day! karmyatra. is ready.");
      onClose();
    } catch (e: any) {
      toast.error(e?.message || "Failed to start day");
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  };

  return (
    <EveningReviewShell open={isOpen} onClose={onClose} busy={starting} dismissible={false} title="Start your day">
      <div className="app-popup-surface relative my-auto w-full max-w-xl max-h-[90dvh] overflow-y-auto overscroll-contain rounded-3xl border border-border/80 bg-card p-5 shadow-2xl space-y-5 sm:p-6">
        {/* Header */}
        <div className="space-y-2 pb-3 border-b border-border/50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-2xl bg-amber-500/15 text-amber-500">
                <SunMedium className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-foreground">
                  Start Your Day
                </h2>
                <p className="text-xs text-muted-foreground">
                  Review yesterday, align today&apos;s plan, and choose top
                  priorities
                </p>
              </div>
            </div>
          </div>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
            <span>Expected wake-up <strong className="font-semibold text-foreground">{startTimingPreview.expectedTime}</strong></span>
            <span aria-hidden="true">·</span>
            <span>{startTimingPreview.graceMinutes}m grace</span>
            <span aria-hidden="true">·</span>
            <span className={startTimingPreview.status === 'on_time' ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'font-semibold text-amber-600 dark:text-amber-400'}>
              Now: {startTimingLabel}
            </span>
          </p>
        </div>

        {/* Yesterday at a Glance */}
        {yesterdayRecord && (
          <div className="rounded-2xl border border-border/60 bg-muted/30 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-primary" /> Yesterday at a
                glance
              </h3>
              {dayRatingLabel(yesterdayRecord.summarySnapshot) && (
                <div className="flex items-center gap-1 text-xs font-semibold text-amber-400">
                  <Star className="w-3.5 h-3.5 fill-current" />
                  <span>
                    {dayRatingLabel(yesterdayRecord.summarySnapshot)}
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              <div className="p-2.5 rounded-xl bg-background/60 border border-border/40">
                <span className="text-base font-bold text-foreground">
                  {yesterdayRecord.summarySnapshot
                    ? formatDurationSeconds(
                        yesterdayRecord.summarySnapshot.totalFocusSeconds
                      )
                    : "0m"}
                </span>
                <p className="text-[10px] text-muted-foreground">Focus Time</p>
              </div>
              <div className="rounded-xl border border-teal-600/25 bg-background/60 p-2.5">
                <span className="text-base font-bold text-teal-700 dark:text-teal-300">{formatDurationSeconds(yesterdayRecord.summarySnapshot?.totalChillSeconds ?? 0)}</span>
                <p className="text-[10px] text-muted-foreground">Break Time</p>
              </div>
              <div className="p-2.5 rounded-xl bg-background/60 border border-border/40">
                <span className="text-base font-bold text-foreground">
                  {yesterdayRecord.summarySnapshot?.tasksCompleted ?? 0}
                </span>
                <p className="text-[10px] text-muted-foreground">
                  Tasks Done
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-background/60 border border-border/40">
                <span className="text-base font-bold text-foreground">
                  {yesterdayRecord.summarySnapshot?.habitsCompleted ?? 0}
                </span>
                <p className="text-[10px] text-muted-foreground">
                  Habits Done
                </p>
              </div>
            </div>

            {yesterdayRecord.intentionsForTomorrow && (
              <div className="p-3 rounded-xl bg-primary/10 border border-primary/20 text-xs">
                <span className="font-semibold text-primary block mb-0.5">
                  Last night&apos;s intentions for today:
                </span>
                <p className="text-foreground/90 italic">
                  &ldquo;{yesterdayRecord.intentionsForTomorrow}&rdquo;
                </p>
              </div>
            )}
          </div>
        )}

        {/* Overdue / Carried items */}
        {overdueTasks.length > 0 && (
          <div className="rounded-2xl border border-rose-500/20 bg-rose-500/5 p-3.5">
            <div className="flex items-center justify-between text-xs font-bold text-rose-400 mb-2">
              <span>Carried Over & Overdue ({overdueTasks.length})</span>
            </div>
            <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
              {overdueTasks.slice(0, 5).map((task) => (
                <div
                  key={task.id}
                  className="flex items-center justify-between text-xs py-1 px-2 rounded-lg bg-background/60 border border-border/40 text-foreground"
                >
                  <span className="truncate">{task.title}</span>
                  <span className="text-[10px] text-muted-foreground font-mono">
                    {task.dateId}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Pre-day Planned Challenges */}
        {todayChallenges.length > 0 && (
          <div className="rounded-2xl border border-primary/20 bg-primary/[0.04] p-3.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-foreground">
              <span className="flex items-center gap-1.5">
                <Flag className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                Planned Challenges ({todayChallenges.length})
              </span>
              <span className="text-[11px] font-normal text-muted-foreground">Outcomes unlock after starting</span>
            </div>
            <ul className="space-y-1">
              {todayChallenges.slice(0, 4).map((challenge) => (
                <li key={challenge.id} className="truncate text-xs text-foreground/90">
                  · {challenge.title}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Choose Top Priorities for Today */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-primary" />
                Choose Top Priorities for Today
              </h3>
              {prefilledFromNightBefore && (
                <span className="rounded-md bg-primary/12 px-2 py-0.5 text-[10px] font-semibold text-primary">
                  Pre-filled from night before
                </span>
              )}
            </div>
            <span className="text-xs font-mono tabular-nums text-muted-foreground">
              {selectedFamilyCount} selected
            </span>
          </div>

          {pendingTodayTasks.length === 0 ? (
            <p className="text-xs text-muted-foreground italic py-2">
              No pending tasks scheduled for today yet. You can add them anytime.
            </p>
          ) : (
            <div className="space-y-2">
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
              {hasAnySubtask && (
                <p className="text-[11px] text-muted-foreground">
                  Selecting a subtask includes its parent task and sibling subtasks as one priority.
                </p>
              )}
              {filteredPendingTodayTasks.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border/60 px-3.5 py-3 text-xs text-muted-foreground">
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
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {orderedPriorityRows.map(({ task, depth, childCount }) => {
                    const priorityRank = getPriorityFamilyRank(selectedPriorities, task.id, pendingTodayTasks);
                    const isSelected = priorityRank !== null;
                    const parentForMeta = task.parentTaskId ? pendingTasksById.get(task.parentTaskId) : undefined;
                    const effectiveCategoryId = parentForMeta ? parentForMeta.categoryId : task.categoryId;
                    const category = effectiveCategoryId ? categoryById.get(effectiveCategoryId) : undefined;
                    const orphanParentTitle = depth === 0 && task.parentTaskId
                      ? parentForMeta?.title
                      : undefined;
                    const effectiveEstimate = computeEffectiveEstimateMinutes(
                      task,
                      childrenByParentId.get(task.id) ?? [],
                    ).effectiveEstimatedMinutes;
                    return (
                      <div
                        key={task.id}
                        className={depth === 1 ? 'ml-2 border-l-2 border-border/60 pl-3' : undefined}
                      >
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => togglePriority(task.id)}
                          className={`w-full flex items-center justify-between gap-2 rounded-xl border text-left text-xs transition ${
                            depth === 1 ? 'p-2' : 'p-2.5'
                          } ${
                            isSelected
                              ? "border-primary bg-primary/10 text-primary font-medium"
                              : "border-border/60 bg-muted/20 text-foreground hover:bg-muted/40"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            {depth === 0 && category && (
                              <span
                                aria-hidden="true"
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: category.color }}
                              />
                            )}
                            <span className="truncate">{task.title}</span>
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
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {priorityRank !== null && (
                              <span className="font-mono text-[10px] font-semibold tabular-nums text-primary">
                                #{priorityRank}
                              </span>
                            )}
                            {effectiveEstimate > 0 && (
                              <span className="text-[10px] font-mono text-muted-foreground">
                                ~{effectiveEstimate}m
                              </span>
                            )}
                            <div
                              className={`w-4 h-4 rounded-md border flex items-center justify-center transition ${
                                isSelected
                                  ? "bg-primary border-primary text-primary-foreground"
                                  : "border-border"
                              }`}
                            >
                              {isSelected && <CheckCircle2 className="w-3.5 h-3.5" />}
                            </div>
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

        {/* Action Buttons */}
        <div className="flex items-center gap-2 pt-2 border-t border-border/50">
          <button
            type="button"
            disabled={starting} onClick={() => { setConfirmedPriorities([]); setConfirmStartOpen(true); }}
            className="px-4 py-2.5 rounded-xl text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition"
          >
            Skip Priorities
          </button>
          <button
            type="button"
            disabled={starting || selectedPriorities.length === 0} onClick={() => { setConfirmedPriorities(selectedPriorities); setConfirmStartOpen(true); }}
            className="flex-1 py-2.5 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition shadow-md flex items-center justify-center gap-1.5"
          >
            <span>Start Today</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={confirmStartOpen}
        onOpenChange={setConfirmStartOpen}
        title="Start today?"
        description="This starts the day cycle and opens today’s workspace. Confirm that you’re ready to begin."
        confirmLabel={confirmedPriorities.length === 0 ? 'Start without priorities' : 'Start Today'}
        onConfirm={() => handleStart(confirmedPriorities, confirmedPriorities.length === 0)}
      />
    </EveningReviewShell>
  );
}
