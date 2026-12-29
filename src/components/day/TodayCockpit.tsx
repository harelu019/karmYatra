import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import React from "react";
import {
  SunMedium,
  MoonStar,
  Check,
  Clock,
  Target,
  Sparkles,
  Timer,
  RotateCcw,
  Plus,
} from "lucide-react";
import { useDayCycle } from "../../hooks/useDayCycle";
import { useActivityDay } from "../../hooks/useActivityDay";
import { useWallClock } from "../../hooks/useWallClock";
import { useTasks } from "../../hooks/useTasks";
import { useFocusSessions } from "../../hooks/useFocusSessions";
import { formatDurationSeconds } from "../../utils/focusTime";
import { focusSecondsWithin, getReviewDayBounds } from "../../utils/dayReviewSummary";
import { countPriorityFamilies, orderPriorityTasksWithSubtasks } from "../../utils/startDayPriorities";
import { SmartCaptureInput } from "../capture/SmartCaptureInput";
import { toast } from "@/lib/toast";
import { SegmentTask } from "../../types/tasks";

interface TodayCockpitProps {
  onStartDay: () => void;
  onEndDay: () => void;
  onOpenFocus?: () => void;
}

export function TodayCockpit({
  onStartDay,
  onEndDay,
  onOpenFocus,
}: TodayCockpitProps) {
  const { currentDayState, activeDayId: todayId, activeDayRecord: todayRecord, reopenDay } = useDayCycle();
  const { boundaryHour } = useActivityDay();
  const isDayOpen = currentDayState === "open" && !todayRecord?.endedAt;
  const nowMs = useWallClock(60_000, isDayOpen);
  const completion = useSmoothCompletion();
  const { todayTasks, toggleTaskStatus, addTask, addTaskWithSubtasks } = useTasks();
  const { sessions } = useFocusSessions();

  // Attribute focus time using dayBoundaryHour and sticky unclosed-day overrun.
  const [rawDayStart, rawDayEnd] = getReviewDayBounds(todayId, boundaryHour);
  const parsedStart = todayRecord?.startedAt ? Date.parse(todayRecord.startedAt) : NaN;
  const parsedEnd = todayRecord?.endedAt ? Date.parse(todayRecord.endedAt) : NaN;
  const hasActualStart = Number.isFinite(parsedStart) && parsedStart > 0;
  const hasActualEnd = Number.isFinite(parsedEnd) && parsedEnd > 0;
  const dayStart = hasActualStart ? parsedStart : rawDayStart;
  const dayEnd = Math.max(dayStart, hasActualEnd ? parsedEnd : isDayOpen ? Math.max(rawDayEnd, nowMs) : rawDayEnd);

  const sessionOverlaps = sessions
    .map((s) => ({ session: s, seconds: focusSecondsWithin(s, dayStart, dayEnd) }))
    .filter((entry) => entry.seconds > 0);
  const totalFocusSeconds = sessionOverlaps.reduce((acc, entry) => acc + entry.seconds, 0);

  // Top priorities grouped by family
  const priorityIds = todayRecord?.topPriorities || [];
  const priorityTasks: SegmentTask[] = priorityIds
    .map((id) => todayTasks.find((t) => t.id === id))
    .filter((t): t is SegmentTask => Boolean(t));
  const orderedPriorityRows = orderPriorityTasksWithSubtasks(priorityTasks);
  const totalPriorityFamilies = countPriorityFamilies(priorityIds, priorityTasks);
  const donePriorityFamilies = orderedPriorityRows
    .filter((row) => row.depth === 0)
    .filter((row) => {
      const children = orderedPriorityRows.filter((r) => r.depth === 1 && r.task.parentTaskId === row.task.id);
      const isRowDone = (t: SegmentTask) => (t.status === "finished" && !completion.isReopening(t.id)) || completion.isCompleting(t.id);
      if (children.length === 0) return isRowDone(row.task);
      return isRowDone(row.task) && children.every((c) => isRowDone(c.task));
    }).length;

  const handleReopen = async () => {
    try {
      await reopenDay(todayId);
      toast.success("Day reopened");
    } catch (e: any) {
      toast.error(e?.message || "Failed to reopen day");
    }
  };

  return (
    <div className="space-y-4 mb-6">
      {/* Cockpit Header Card */}
      <div className="app-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/40">
          {/* Day Status Indicator */}
          <div className="flex items-center gap-2.5">
            <div
              className={`p-2 rounded-2xl ${
                currentDayState === "open"
                  ? "bg-emerald-500/15 text-emerald-400"
                  : currentDayState === "closed"
                  ? "bg-indigo-500/15 text-indigo-400"
                  : "bg-amber-500/15 text-amber-400"
              }`}
            >
              {currentDayState === "open" ? (
                <SunMedium className="w-5 h-5" />
              ) : currentDayState === "closed" ? (
                <MoonStar className="w-5 h-5" />
              ) : (
                <Clock className="w-5 h-5" />
              )}
            </div>

            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-semibold text-foreground">
                  Today&apos;s Cockpit
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-wider ${
                    currentDayState === "open"
                      ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                      : currentDayState === "closed"
                      ? "bg-indigo-500/15 text-indigo-400 border border-indigo-500/30"
                      : "bg-amber-500/15 text-amber-400 border border-amber-500/30"
                  }`}
                >
                  {currentDayState === "open"
                    ? "Day Active"
                    : currentDayState === "closed"
                    ? "Day Closed"
                    : "Not Started"}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {currentDayState === "open"
                  ? "Sessions and tasks are attributed to today."
                  : currentDayState === "closed"
                  ? "Summary and evening reflections saved."
                  : "Start your day to align priorities."}
              </p>
            </div>
          </div>

          {/* Day Actions */}
          <div className="flex items-center gap-2">
            {currentDayState === "not_started" && (
              <button
                type="button"
                onClick={onStartDay}
                className="px-3.5 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition shadow-sm flex items-center gap-1.5"
              >
                <SunMedium className="w-3.5 h-3.5" />
                <span>Start Day</span>
              </button>
            )}

            {currentDayState === "open" && (
              <button
                type="button"
                onClick={onEndDay}
                className="px-3.5 py-1.5 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 border border-indigo-500/30 text-xs font-bold transition flex items-center gap-1.5"
              >
                <MoonStar className="w-3.5 h-3.5" />
                <span>Day Closure</span>
              </button>
            )}

            {currentDayState === "closed" && (
              <button
                type="button"
                onClick={handleReopen}
                className="px-3 py-1.5 rounded-xl bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground text-xs font-medium transition flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reopen Day</span>
              </button>
            )}
          </div>
        </div>

        {/* Quick Stats Grid */}
        <div className="grid grid-cols-3 pt-3">
          <div className="app-stat p-2.5 text-center">
            <span className="text-sm sm:text-base font-semibold text-foreground">
              {formatDurationSeconds(totalFocusSeconds)}
            </span>
            <p className="text-[10px] text-muted-foreground font-medium uppercase mt-0.5">
              Focus Time
            </p>
          </div>

          <div className="app-stat p-2.5 text-center">
            <span className="text-sm sm:text-base font-semibold text-foreground">
              {todayTasks.filter((t) => t.status === "finished").length}/
              {todayTasks.filter((t) => t.status !== "dropped").length}
            </span>
            <p className="text-[10px] text-muted-foreground font-medium uppercase mt-0.5">
              Tasks
            </p>
          </div>

          <div className="app-stat p-2.5 text-center">
            <span className="text-sm sm:text-base font-semibold text-emerald-400">
              {sessionOverlaps.length}
            </span>
            <p className="text-[10px] text-muted-foreground font-medium uppercase mt-0.5">
              Sessions
            </p>
          </div>
        </div>

        {/* Top Priorities Section (grouped by parent+subtask family) */}
        {orderedPriorityRows.length > 0 && (
          <div className="mt-3 pt-3 border-t border-border/40 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
              <span className="flex items-center gap-1.5 text-primary">
                <Target className="w-3.5 h-3.5" /> Top Priorities for Today
              </span>
              <span className="text-[10px] font-mono">
                {donePriorityFamilies}/{totalPriorityFamilies} Done
              </span>
            </div>

            <div className="space-y-1">
              {orderedPriorityRows.map(({ task, depth }) => {
                const isDone = (task.status === "finished" && !completion.isReopening(task.id)) || completion.isCompleting(task.id);
                return (
                  <button
                    key={task.id}
                    type="button"
                    role="checkbox" aria-checked={isDone} disabled={completion.isSaving(task.id)} data-completing={completion.isCompleting(task.id)} onClick={(event) => completion.toggleCompletion(task.id, task.status === "finished", event.currentTarget, () => toggleTaskStatus(task.id))}
                    className={`flex w-full items-center gap-2 rounded-xl border p-2 text-left text-xs transition ${
                      depth === 1 ? "ml-5 w-[calc(100%-1.25rem)]" : ""
                    } ${
                      isDone
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                        : "border-transparent bg-transparent text-foreground hover:bg-muted/30"
                    }`}
                  >
                    <span aria-hidden="true" data-checked={isDone} className="task-completion-checkbox size-4 shrink-0">
                      <Check />
                    </span>
                    <span
                      className={`truncate text-xs ${
                        isDone ? "line-through text-muted-foreground" : "font-medium"
                      }`}
                    >
                      {task.title}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Smart Quick Capture Input Inline */}
      <SmartCaptureInput
        captureScope="today-cockpit"
        placeholder="Quick capture for today: e.g. Draft proposal ~45m #work !1 [subtask ~15m]"
        defaultDateId={todayId}
        onAddTask={async (t) => {
          await addTask(t);
          toast.success("Task added to today");
        }}
        onAddTaskWithSubtasks={async (parent, subtasks) => {
          const created = await addTaskWithSubtasks(parent, subtasks);
          toast.success(
            subtasks.length
              ? `Task and ${subtasks.length} ${subtasks.length === 1 ? 'subtask' : 'subtasks'} added`
              : "Task added to today",
          );
          return created;
        }}
      />
    </div>
  );
}
