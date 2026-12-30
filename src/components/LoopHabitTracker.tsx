import { useActivityDay } from '@/hooks/useActivityDay';
import { useOptionalDayCycle } from '@/hooks/useDayCycle';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { CssPresence } from "@/components/ui/css-motion";
import { ResponsivePopup } from "@/components/ui/ResponsivePopup";
import { useExitRetainedValue } from "@/components/ui/use-exit-retained-value";
import { addDays, format, startOfWeek, subMonths } from "date-fns";
import {
  AlertTriangle,
  Archive,
  PencilLine,
  Trash2,
  CalendarDays,
  Check,
  ChevronDown,
  Download,
  GripVertical,
  LineChart,
  Minus,
  Search,
  Trophy,
  Upload,
  X,
} from "lucide-react";
import { toast } from "@/lib/toast";
import type {
  HabitDefinition,
  HabitHistory,
  HabitState,
  HabitTrackerBackup,
} from "../types/habits";
import {
  calculateScheduledStreak,
  getHabitBacklog,
  getHabitStreakStats,
  getWeeklyTargetStatus,
  isScheduledOnDate,
} from "../utils/habitSchedule";
import { useSmoothCompletion } from "@/hooks/useSmoothCompletion";
import { getHabitTargetBounds, getHabitTargetLabel, isHabitTargetMet } from "../utils/habitTargets";
import { isSystemHabit } from "../utils/dayScheduleTiming";
import { HabitIcon } from "./habits/HabitIcon";
import { HabitAnalyticsPanel } from "./habits/HabitAnalyticsPanel";
import { moveHabitId, reorderHabitIds } from "../utils/habitOrder";
import { WorkspaceSearchInput } from "@/components/ui/workspace-search-input";
import { readTextFileFromUser, saveTextFile } from "@/lib/platform/files";
import { fireConfettiAtElement, playCompletionChime } from "@/lib/confetti";

interface LoopHabitTrackerProps {
  habits: HabitDefinition[];
  /** Habit name-keys (lowercased) in the order they appear in today's day-plan; drives the default sort. */
  plannedHabitOrder?: string[];
  historyLogs: HabitHistory;
  onUpdateHistory: (
    habitId: string,
    date: string,
    state: HabitState,
  ) => Promise<void>;
  onArchive?: (habitId: string) => Promise<void>;
  /** Saves a full manual order, top to bottom, as habit ids. */
  onReorder?: (orderedIds: string[]) => Promise<void>;
  onResetOrder?: () => Promise<void>;
  onDelete?: (habitId: string) => Promise<void>;
  onEdit?: (habit: HabitDefinition) => void;
  onCreate?: (anchor: HTMLButtonElement) => void;
  exportBackup: () => HabitTrackerBackup;
  restoreBackup: (backup: unknown) => Promise<void>;
}

interface NumericEditor {
  habit: HabitDefinition;
  date: string;
}

function dateIdFromOffset(offset: number, anchor = new Date()): string {
  return format(addDays(anchor, -offset), "yyyy-MM-dd");
}

function getState(
  habit: HabitDefinition,
  historyLogs: HabitHistory,
  date: string,
): HabitState {
  return historyLogs[habit.id]?.[date] ?? { status: "pending" };
}

function getIntensity(habit: HabitDefinition, state: HabitState): number {
  if (state.status === "skipped") return 0.25;
  if (state.status === "finished") return 1;
  if (habit.type === "checkmark") return 0;

  const value = state.value ?? 0;
  if (isHabitTargetMet(habit, value)) return state.focusSeconds ? 0.95 : 1;
  const { min, max } = getHabitTargetBounds(habit);
  if (min === undefined && max !== undefined) return value === 0 ? 0 : Math.max(0, Math.min(1, max / value));
  const target = min ?? 1;
  if (target <= 0) return value > 0 ? 1 : 0;
  return Math.max(0, Math.min(1, value / target));
}

function nextCheckState(state: HabitState): HabitState {
  if (state.status === "finished") return { status: "skipped" };
  if (state.status === "skipped") return { status: "pending" };
  return { status: "finished" };
}

function numericState(habit: HabitDefinition, value: number): HabitState {
  return { status: isHabitTargetMet(habit, value) ? "finished" : "pending", value };
}

function completionPercent(
  habit: HabitDefinition,
  historyLogs: HabitHistory,
  dates: string[],
): number {
  if (dates.length === 0) return 0;
  const done = dates.filter(
    (date) => getIntensity(habit, getState(habit, historyLogs, date)) >= 1,
  ).length;
  return Math.round((done / dates.length) * 100);
}

function scoreDelta(
  habit: HabitDefinition,
  historyLogs: HabitHistory,
  current: string[],
  previous: string[],
): number {
  return (
    completionPercent(habit, historyLogs, current) -
    completionPercent(habit, historyLogs, previous)
  );
}

function heatColor(intensity: number): string {
  if (intensity >= 1) return "bg-emerald-500";
  if (intensity >= 0.66) return "bg-emerald-400/80";
  if (intensity >= 0.33) return "bg-primary/55";
  if (intensity > 0) return "bg-amber-400/65";
  return "bg-muted";
}

function streakEmoji(streak: number): string {
  if (streak >= 100) return "\u{1F48E}";
  if (streak >= 30) return "\u{1F3C6}";
  if (streak >= 14) return "\u26A1";
  if (streak >= 1) return "\u{1F525}";
  return "\u25CB";
}

/** Styling for the backlog badge: red when behind, emerald when ahead (negative backlog), neutral at exactly zero. */
function backlogBadgeClass(backlog: number): string {
  if (backlog > 0) return "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-200";
  if (backlog < 0) return "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-200";
  return "border-border bg-background/55 text-foreground";
}

function backlogLabel(backlog: number): string {
  if (backlog > 0) return `${backlog} behind`;
  if (backlog < 0) return `${Math.abs(backlog)} ahead`;
  return "caught up";
}

/**
 * Shown beneath the search bar once a query is active: every matching habit with a
 * one-tap control to mark today's status, without needing to scroll the (often wide)
 * date grid back to the "Today" column. Reuses the exact same status-cycling logic
 * (`onCellClick`, i.e. the grid's `handleCellClick`) and heat-map coloring as the main
 * table, so a habit marked here looks and behaves identically to marking it in the grid.
 */
function SearchResultsQuickMark({
  habits,
  todayId,
  historyLogs,
  onCellClick,
}: {
  habits: HabitDefinition[];
  todayId: string;
  historyLogs: HabitHistory;
  onCellClick: (
    habit: HabitDefinition,
    date: string,
    event?: React.MouseEvent<HTMLButtonElement>,
  ) => void | Promise<void>;
}) {
  const todayDateObj = useMemo(() => new Date(`${todayId}T00:00:00`), [todayId]);

  return (
    <div className="app-glass-surface flex flex-col gap-1.5 border-b border-border/40 bg-muted/20 px-4 py-3">
      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
        {habits.length} match{habits.length === 1 ? "" : "es"} — tap to mark today
      </p>
      <div className="flex flex-wrap gap-2">
        {habits.map((habit) => {
          const scheduled = isScheduledOnDate(habit, todayDateObj);
          const state = getState(habit, historyLogs, todayId);
          const intensity = getIntensity(habit, state);

          return (
            <button
              key={habit.id}
              type="button"
              disabled={!scheduled}
              onClick={(event) => onCellClick(habit, todayId, event)}
              aria-label={
                scheduled
                  ? `Mark ${habit.name} for today (currently ${state.status})`
                  : `${habit.name} is not scheduled today`
              }
              className={`flex h-9 items-center gap-2 rounded-full border border-border/60 pl-1.5 pr-3 text-xs font-semibold ui-control ${
                scheduled ? "hover:border-primary/40" : "opacity-45"
              }`}
            >
              <span
                className={`ui-status-control flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-foreground ${
                  scheduled ? heatColor(intensity) : "bg-muted"
                }`}
              >
                {scheduled ? (
                  habit.type !== "checkmark" ? (
                    state.status === "skipped" ? (
                      <Minus className="h-3.5 w-3.5" />
                    ) : (
                      (state.value ?? "")
                    )
                  ) : state.status === "finished" ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : state.status === "skipped" ? (
                    <Minus className="h-3.5 w-3.5" />
                  ) : null
                ) : null}
              </span>
              <span className="flex min-w-0 items-center gap-1.5 text-foreground">
                <HabitIcon name={habit.icon} className="h-3.5 w-3.5 shrink-0" />
                <span className="max-w-[9rem] truncate">{habit.name}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

type AnalysisRange = "week" | "month" | "year";

interface SeriesPoint {
  label: string;
  value: number;
}

/** Buckets the trailing 7/30/365 days into readable points for the Score & History widgets. */
function buildRangeSeries(
  habit: HabitDefinition,
  historyLogs: HabitHistory,
  range: AnalysisRange,
  todayId: string,
): SeriesPoint[] {
  const days = range === "week" ? 7 : range === "month" ? 30 : 365;
  const chronological = Array.from({ length: days }, (_, index) =>
    dateIdFromOffset(days - 1 - index, new Date(`${todayId}T12:00:00`)),
  );

  if (range === "week") {
    return chronological.map((date) => ({
      label: format(new Date(`${date}T00:00:00`), "EEEEE"),
      value: getIntensity(habit, getState(habit, historyLogs, date)) * 100,
    }));
  }

  const bucketCount = range === "month" ? 6 : 12;
  const bucketSize = Math.ceil(chronological.length / bucketCount);
  const points: SeriesPoint[] = [];
  for (let start = 0; start < chronological.length; start += bucketSize) {
    const chunk = chronological.slice(start, start + bucketSize);
    if (chunk.length === 0) continue;
    const anchor = new Date(`${chunk[chunk.length - 1]}T00:00:00`);
    points.push({
      label: format(anchor, range === "month" ? "d MMM" : "MMM"),
      value: completionPercent(habit, historyLogs, chunk),
    });
  }
  return points;
}

function formatDelta(delta: number): string {
  return `${delta >= 0 ? "+" : ""}${delta}%`;
}

function RangeDropdown({
  value,
  onChange,
}: {
  value: AnalysisRange;
  onChange: (range: AnalysisRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const options: AnalysisRange[] = ["week", "month", "year"];

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex items-center gap-1 rounded-lg border border-border bg-background/60 px-2.5 py-1 text-[11px] font-bold capitalize text-foreground"
      >
        {value}
        <ChevronDown className={`ui-chevron h-3 w-3 ${open ? 'rotate-180' : ''}`} />
      </button>
      <CssPresence open={open}>
        {(state) => (
          <>
            <div
              className="fixed inset-0 z-[55]"
              onClick={() => setOpen(false)}
            />
            <div
              data-state={state}
              className="ui-presence-surface absolute right-0 z-[56] mt-1 w-24 overflow-hidden rounded-[var(--app-radius-popup)] border border-border bg-popover shadow-2xl"
            >
              {options.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    onChange(option);
                    setOpen(false);
                  }}
                  className={`block w-full px-3 py-1.5 text-left text-[11px] font-semibold capitalize hover:bg-muted ${
                    option === value ? "text-primary" : "text-foreground"
                  }`}
                >
                  {option}
                </button>
              ))}
            </div>
          </>
        )}
      </CssPresence>
    </div>
  );
}

function ScoreRing({ percent }: { percent: number }) {
  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = circumference * (1 - clamped / 100);

  return (
    <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
      <svg viewBox="0 0 100 100" role="img" aria-label={`Habit score ${clamped}%`} className="h-24 w-24 -rotate-90">
        <circle
          cx="50"
          cy="50"
          r={radius}
          strokeWidth="9"
          fill="none"
          className="stroke-border"
        />
        <circle
          cx="50"
          cy="50"
          r={radius}
          strokeWidth="9"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="stroke-primary transition-[stroke-dashoffset] duration-[var(--ui-motion-standard)] ease-[var(--ui-motion-ease)]"
        />
      </svg>
      <span className="absolute text-base font-bold text-foreground">
        {clamped}%
      </span>
    </div>
  );
}

function ScoreLineChart({ series }: { series: SeriesPoint[] }) {
  const width = 280;
  const height = 96;
  const points = series.map((point, index) => {
    const x =
      series.length > 1 ? (index / (series.length - 1)) * width : width / 2;
    const y =
      (1 - Math.max(0, Math.min(100, point.value)) / 100) * (height - 8);
    return { ...point, x, y };
  });
  const path = points.map((point) => `${point.x},${point.y}`).join(" ");
  const last = points[points.length - 1];

  return (
    <div className="grid grid-cols-[26px_1fr] gap-2">
      <div className="flex flex-col justify-between py-0.5 text-[9px] font-semibold text-muted-foreground">
        <span>100%</span>
        <span>80%</span>
        <span>60%</span>
        <span>40%</span>
        <span>20%</span>
      </div>
      <div>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={last ? `Habit score trend ending at ${Math.round(last.value)}%` : 'Habit score trend'}
          className="h-24 w-full overflow-visible"
        >
          {[0, 20, 40, 60, 80, 100].map((tick) => {
            const y = (1 - tick / 100) * (height - 8);
            return (
              <line
                key={tick}
                x1="0"
                x2={width}
                y1={y}
                y2={y}
                className="stroke-border"
                strokeWidth="1"
              />
            );
          })}
          {points.length > 1 && (
            <polyline
              points={path}
              fill="none"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              className="stroke-primary"
            />
          )}
          {last && (
            <circle cx={last.x} cy={last.y} r="4" className="fill-primary" />
          )}
        </svg>
        {last && (
          <p className="mt-1 text-right text-[10px] font-bold text-muted-foreground">
            {last.label}
          </p>
        )}
      </div>
    </div>
  );
}

function BarSeriesChart({ series }: { series: SeriesPoint[] }) {
  return (
    <div className="flex items-end gap-1.5" style={{ height: 104 }}>
      {series.map((point, index) => (
        <div
          key={index}
          className="flex min-w-0 flex-1 flex-col items-center gap-1"
        >
          <div
            className="w-full rounded-t-md bg-primary/70"
            style={{
              height: 6 + (Math.max(0, Math.min(100, point.value)) / 100) * 80,
            }}
          />
          <span className="w-full truncate text-center text-[8px] font-bold text-muted-foreground">
            {point.label}
          </span>
        </div>
      ))}
    </div>
  );
}

export function LoopHabitTracker({
  onReorder,
  onResetOrder,
  habits,
  plannedHabitOrder = [],
  historyLogs,
  onUpdateHistory,
  onArchive,
  onDelete,
  onEdit,
  onCreate,
  exportBackup,
  restoreBackup,
}: LoopHabitTrackerProps) {
  const { todayId: clockTodayId } = useActivityDay();
  const dayCycle = useOptionalDayCycle();
  const todayId = dayCycle?.activeDayId ?? clockTodayId;
  const activityAnchor = useMemo(() => new Date(`${todayId}T12:00:00`), [todayId]);
  const [dayCount, setDayCount] = useState(45);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedHabit, setSelectedHabit] = useState<HabitDefinition | null>(null);

  useEffect(() => {
    const clear = () => setSearchQuery("");
    window.addEventListener("karmyatra:clear-filters", clear);
    return () => window.removeEventListener("karmyatra:clear-filters", clear);
  }, []);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [numericEditor, setNumericEditor] = useState<NumericEditor | null>(
    null,
  );
  const [overrideEditor, setOverrideEditor] = useState<NumericEditor | null>(
    null,
  );
  const [scoreRange, setScoreRange] = useState<AnalysisRange>("week");
  const [historyRange, setHistoryRange] = useState<AnalysisRange>("week");
  const [frequencySinceMonths, setFrequencySinceMonths] = useState(12);

  const renderedSelectedHabit = useExitRetainedValue(selectedHabit);
  const renderedNumericEditor = useExitRetainedValue(numericEditor);
  const renderedOverrideEditor = useExitRetainedValue(overrideEditor);

  const dates = useMemo(
    () =>
      Array.from({ length: dayCount }, (_, index) => dateIdFromOffset(index, activityAnchor)),
    [dayCount, activityAnchor],
  );
  const dateMetadata = useMemo(
    () =>
      dates.map((date, index) => {
        const dateObj = new Date(`${date}T00:00:00`);
        return {
          date,
          index,
          dateObj,
          dayLabel: index === 0 ? "Today" : format(dateObj, "d"),
          weekdayLabel: format(dateObj, "EEE"),
        };
      }),
    [dates],
  );
  const monthDates = useMemo(
    () => Array.from({ length: 30 }, (_, index) => dateIdFromOffset(index, activityAnchor)),
    [activityAnchor],
  );
  const previousMonthDates = useMemo(
    () =>
      Array.from({ length: 30 }, (_, index) => dateIdFromOffset(index + 30, activityAnchor)),
    [activityAnchor],
  );
  const yearDates = useMemo(
    () => Array.from({ length: 365 }, (_, index) => dateIdFromOffset(index, activityAnchor)),
    [activityAnchor],
  );
  const selectedHabitStats = useMemo(
    () =>
      renderedSelectedHabit
        ? renderedSelectedHabit.trackStreaks === false ? null : getHabitStreakStats(renderedSelectedHabit, historyLogs)
        : null,
    [renderedSelectedHabit, historyLogs],
  );
  const selectedHabitWeeklyStatus = useMemo(
    () =>
      renderedSelectedHabit
        ? getWeeklyTargetStatus(renderedSelectedHabit, historyLogs)
        : "not_applicable",
    [renderedSelectedHabit, historyLogs],
  );

  const scoreSeries = useMemo(
    () =>
      renderedSelectedHabit
        ? buildRangeSeries(renderedSelectedHabit, historyLogs, scoreRange, todayId)
        : [],
    [renderedSelectedHabit, historyLogs, scoreRange, todayId],
  );
  const historySeries = useMemo(
    () =>
      renderedSelectedHabit
        ? buildRangeSeries(renderedSelectedHabit, historyLogs, historyRange, todayId)
        : [],
    [renderedSelectedHabit, historyLogs, historyRange, todayId],
  );

  const calendarScrollRef = useRef<HTMLDivElement | null>(null);

  const calendarWeeks = useMemo(() => {
    const daysBack = 174; // ~25 weeks, mirrors the Loop Habit Tracker calendar span
    const today = new Date(`${todayId}T00:00:00`);
    const start = addDays(today, -daysBack);
    const paddedStart = addDays(start, -start.getDay());
    const totalCells = daysBack + start.getDay() + 1;
    const columnCount = Math.ceil(totalCells / 7);
    const columns: (string | null)[][] = [];
    for (let column = 0; column < columnCount; column += 1) {
      const cells: (string | null)[] = [];
      for (let row = 0; row < 7; row += 1) {
        const cellDate = addDays(paddedStart, column * 7 + row);
        cells.push(cellDate > today ? null : format(cellDate, "yyyy-MM-dd"));
      }
      columns.push(cells);
    }
    return columns;
  }, [todayId]);

  useEffect(() => {
    if (selectedHabit && calendarScrollRef.current) {
      calendarScrollRef.current.scrollLeft =
        calendarScrollRef.current.scrollWidth;
    }
  }, [selectedHabit, calendarWeeks]);

  const calendarMonthLabels = useMemo(() => {
    const labels: { columnIndex: number; label: string }[] = [];
    let lastMonth = "";
    calendarWeeks.forEach((column, columnIndex) => {
      const firstDate = column.find((cell) => cell);
      if (!firstDate) return;
      const month = format(new Date(`${firstDate}T00:00:00`), "MMM");
      if (month !== lastMonth) {
        labels.push({ columnIndex, label: month });
        lastMonth = month;
      }
    });
    return labels;
  }, [calendarWeeks]);

  const frequencyMonthChips = useMemo(
    () =>
      Array.from({ length: 13 }, (_, index) => {
        const monthsBack = 12 - index;
        const anchor = subMonths(new Date(`${todayId}T00:00:00`), monthsBack);
        return {
          monthsBack,
          label: format(anchor, monthsBack === 0 ? "'now'" : "MMM"),
        };
      }),
    [todayId],
  );
  const frequencyDates = useMemo(() => {
    const cutoff = subMonths(
      new Date(`${todayId}T00:00:00`),
      frequencySinceMonths,
    );
    return yearDates.filter((date) => new Date(`${date}T00:00:00`) >= cutoff);
  }, [yearDates, frequencySinceMonths, todayId]);

  const orderedHabits = useMemo(() => {
    const seen = new Set<string>();
    const deduped = habits.filter((habit) => {
      if (habit.archivedAt) return false;
      const key = habit.id || (typeof habit.name === "string" ? habit.name.trim().toLowerCase() : "");
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    if (plannedHabitOrder.length === 0) return deduped;

    const planIndex = new Map(
      plannedHabitOrder.map((key, index) => [key, index]),
    );
    return [...deduped].sort((a, b) => {
      // A manual order takes priority; unranked habits still follow the day plan.
      if (a.sortOrder !== undefined && b.sortOrder !== undefined) return a.sortOrder - b.sortOrder;
      if (a.sortOrder !== undefined) return -1;
      if (b.sortOrder !== undefined) return 1;
      const aKey = a.name.trim().toLowerCase();
      const bKey = b.name.trim().toLowerCase();
      const aIndex = planIndex.get(aKey);
      const bIndex = planIndex.get(bKey);
      if (aIndex === undefined && bIndex === undefined) return 0;
      if (aIndex === undefined) return 1;
      if (bIndex === undefined) return -1;
      return aIndex - bIndex;
    });
  }, [habits, plannedHabitOrder]);

  // Search narrows the same list the grid renders — typing "run" filters both the sticky
  // habit column and the scrollable date grid together, rather than being a separate view.
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleHabits = useMemo(() => {
    if (!normalizedQuery) return orderedHabits;
    return orderedHabits.filter((habit) =>
      habit.name.toLowerCase().includes(normalizedQuery),
    );
  }, [orderedHabits, normalizedQuery]);

  // Reorder by dragging the name cell, long-pressing on touch, or using Alt+Arrow keys.
  const reorderable = Boolean(onReorder) && !normalizedQuery;
  const [reorderDrag, setReorderDrag] = useState<{ id: string; overId: string | null; before: boolean } | null>(null);
  const reorderDragRef = useRef<typeof reorderDrag>(null);
  const reorderGesture = useRef<{ id: string; pointerId: number; startY: number; touch: boolean; active: boolean; timer?: ReturnType<typeof setTimeout> } | null>(null);
  const suppressReorderClick = useRef(false);
  // Global pointer listeners are installed once, so refs keep them in sync with rendered rows and current save callbacks.
  const orderedIdsRef = useRef<string[]>([]);
  orderedIdsRef.current = visibleHabits.map((habit) => habit.id);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const setDrag = (next: typeof reorderDrag) => {
    reorderDragRef.current = next;
    setReorderDrag(next);
  };

  const commitReorder = (nextIds: string[]) => {
    if (!onReorderRef.current) return;
    void onReorderRef.current(nextIds).catch(() => toast.error("Could not save habit order"));
  };

  const beginReorderPointer = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    if (!reorderable || event.button !== 0) return;
    const touch = event.pointerType === "touch";
    const gesture = { id, pointerId: event.pointerId, startY: event.clientY, touch, active: false, timer: undefined as ReturnType<typeof setTimeout> | undefined };
    if (touch) {
      // Give a short press time to become a drag; ordinary touch movement stays available for scrolling.
      gesture.timer = setTimeout(() => {
        gesture.active = true;
        setDrag({ id, overId: null, before: true });
      }, 260);
    }
    reorderGesture.current = gesture;
  };

  useEffect(() => {
    const finish = () => {
      const gesture = reorderGesture.current;
      if (gesture?.timer) clearTimeout(gesture.timer);
      reorderGesture.current = null;
      const drag = reorderDragRef.current;
      if (gesture?.active) suppressReorderClick.current = true;
      if (drag?.overId) {
        // Persist only after release so pointer movement never causes a stream of writes.
        const next = reorderHabitIds(orderedIdsRef.current, drag.id, drag.overId, drag.before);
        if (next) commitReorder(next);
      }
      setDrag(null);
    };
    const move = (event: PointerEvent) => {
      const gesture = reorderGesture.current;
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      if (!gesture.active) {
        if (gesture.touch) {
          // Movement before the press completes means the person is scrolling, so cancel.
          if (Math.abs(event.clientY - gesture.startY) > 8) {
            if (gesture.timer) clearTimeout(gesture.timer);
            reorderGesture.current = null;
          }
          return;
        }
        if (Math.abs(event.clientY - gesture.startY) < 5) return;
        gesture.active = true;
      }
      event.preventDefault();
      let overId: string | null = null;
      let before = true;
      const rows = Array.from(document.querySelectorAll<HTMLElement>("[data-habit-reorder-id]"));
      for (const row of rows) {
        const rect = row.getBoundingClientRect();
        overId = row.dataset.habitReorderId ?? null;
        before = event.clientY < rect.top + rect.height / 2;
        if (event.clientY < rect.bottom) break;
      }
      setDrag({ id: gesture.id, overId, before });
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  }, []);

  const reorderStyle = (id: string): CSSProperties | undefined => {
    if (!reorderDrag) return undefined;
    if (reorderDrag.id === id) return { opacity: 0.55, touchAction: "none" };
    if (reorderDrag.overId === id) {
      return { boxShadow: reorderDrag.before ? "inset 0 2px 0 0 hsl(var(--primary))" : "inset 0 -2px 0 0 hsl(var(--primary))" };
    }
    return undefined;
  };

  const handleReorderKey = (event: ReactKeyboardEvent<HTMLButtonElement>, id: string) => {
    if (!reorderable || !event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    const ids = orderedIdsRef.current;
    const from = ids.indexOf(id);
    const to = from + (event.key === "ArrowUp" ? -1 : 1);
    if (from < 0 || to < 0 || to >= ids.length) return;
    // Reuse the exact order save path used by pointer dragging.
    commitReorder(moveHabitId(ids, from, to));
  };

  const habitRowStatsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        streakStats: ReturnType<typeof getHabitStreakStats> | null;
        weeklyStatus: ReturnType<typeof getWeeklyTargetStatus>;
        backlog: ReturnType<typeof getHabitBacklog>;
      }
    >();
    for (const habit of visibleHabits) {
      map.set(habit.id, {
        streakStats: habit.trackStreaks === false ? null : getHabitStreakStats(habit, historyLogs),
        weeklyStatus: getWeeklyTargetStatus(habit, historyLogs),
        backlog: getHabitBacklog(habit, historyLogs),
      });
    }
    return map;
  }, [visibleHabits, historyLogs]);

  const DATE_COL_WIDTH = 44;
  const OVERSCAN_COLS = 8;
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollWindow, setScrollWindow] = useState({ scrollLeft: 0, clientWidth: 1200 });
  const scrollRafRef = useRef<number | null>(null);

  useEffect(() => {
    const el = gridScrollRef.current;
    if (!el) return;
    const syncSize = () => {
      const nextWidth = el.clientWidth || 1200;
      setScrollWindow((prev) =>
        Math.abs(prev.clientWidth - nextWidth) >= DATE_COL_WIDTH
          ? { scrollLeft: el.scrollLeft, clientWidth: nextWidth }
          : prev,
      );
    };
    syncSize();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(syncSize);
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  const startCol = Math.max(
    0,
    Math.floor(scrollWindow.scrollLeft / DATE_COL_WIDTH) - OVERSCAN_COLS,
  );
  const endCol = Math.min(
    dateMetadata.length,
    Math.ceil((scrollWindow.scrollLeft + scrollWindow.clientWidth) / DATE_COL_WIDTH) + OVERSCAN_COLS,
  );
  const leftSpacerWidth = startCol * DATE_COL_WIDTH;
  const rightSpacerWidth = Math.max(0, (dateMetadata.length - endCol) * DATE_COL_WIDTH);
  const visibleDateMeta = useMemo(
    () => dateMetadata.slice(startCol, endCol),
    [dateMetadata, startCol, endCol],
  );
  const gridColumnsTemplate = useMemo(
    () =>
      [
        "68px",
        "minmax(230px, 280px)",
        ...(leftSpacerWidth > 0 ? [`${leftSpacerWidth}px`] : []),
        ...(visibleDateMeta.length > 0 ? [`repeat(${visibleDateMeta.length}, ${DATE_COL_WIDTH}px)`] : []),
        ...(rightSpacerWidth > 0 ? [`${rightSpacerWidth}px`] : []),
      ].join(" "),
    [leftSpacerWidth, visibleDateMeta.length, rightSpacerWidth],
  );

  const completion = useSmoothCompletion();

  async function handleCellClick(
    habit: HabitDefinition,
    date: string,
    event?: React.MouseEvent<HTMLButtonElement>,
  ) {
    if (!isScheduledOnDate(habit, new Date(`${date}T00:00:00`))) return;
    const state = getState(habit, historyLogs, date);
    if (habit.type !== "checkmark") {
      if (state.status === "finished") {
        await onUpdateHistory(habit.id, date, { status: "skipped" });
        return;
      }
      if (state.status === "skipped") {
        await onUpdateHistory(habit.id, date, { status: "pending" });
        return;
      }
      setNumericEditor({ habit, date });
      return;
    }

    const next = nextCheckState(state);
    completion.toggleCompletion(`${habit.id}-${date}`, next.status !== 'finished', event?.currentTarget ?? null,
      () => onUpdateHistory(habit.id, date, next));
  }

  async function handleExport() {
    try {
      const saved = await saveTextFile(
        `karmyatra_habits_${format(new Date(), "yyyy-MM-dd")}.json`,
        JSON.stringify(exportBackup(), null, 2),
        { name: "karmyatra. habits backup", extensions: ["json"] },
      );
      if (saved) toast.success("Habit backup exported");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export habits");
    }
  }

  async function handleImport() {
    try {
      const text = await readTextFileFromUser(".json,application/json", { name: "karmyatra. habits backup", extensions: ["json"] });
      if (text === null) return;
      await restoreBackup(JSON.parse(text));
      toast.success("Backup Restored Successfully");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not restore backup",
      );
    }
  }

  const numericEditorState = renderedNumericEditor
    ? getState(renderedNumericEditor.habit, historyLogs, renderedNumericEditor.date)
    : null;

  return (
    <section className="flex h-[65vh] min-h-[300px] max-h-[800px] flex-none flex-col overflow-hidden rounded-2xl border border-border app-panel-fill">
      <div className="flex flex-col gap-3 border-b border-border/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 shrink-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
            Habit Tracker
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {reorderable
              ? 'Loop-style history · drag ☰ or use Alt+↑/↓ to reorder'
              : 'Loop-style history with inline editing'}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 sm:flex-1">
          <WorkspaceSearchInput
            value={searchQuery}
            onValueChange={setSearchQuery}
            placeholder="Search habits…"
            aria-label="Search habits"
            containerClassName="min-w-32 flex-1 sm:max-w-xs"
          />
          {reorderable && onResetOrder && habits.some((habit) => habit.sortOrder !== undefined) && (
            <button type="button" onClick={() => void onResetOrder()} className="h-10 shrink-0 rounded-xl border border-border px-3 text-xs font-semibold text-muted-foreground ui-control hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Reset order
            </button>
          )}
          <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border text-muted-foreground ui-control hover:bg-muted hover:text-foreground"
            aria-label="Export habit backup"
          >
            <Download className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void handleImport()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border text-muted-foreground ui-control hover:bg-muted hover:text-foreground"
            aria-label="Import habit backup"
          >
            <Upload className="h-4 w-4" />
          </button>
          {onCreate && <button type="button" onClick={event => onCreate(event.currentTarget)} className="flex h-10 shrink-0 items-center justify-center rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground ui-control hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">+ New habit</button>}
          </div>
        </div>
      </div>

      {normalizedQuery && visibleHabits.length > 0 && (
        <SearchResultsQuickMark
          habits={visibleHabits}
          todayId={todayId}
          historyLogs={historyLogs}
          onCellClick={handleCellClick}
        />
      )}

      <div
        ref={gridScrollRef}
        className="min-h-0 flex-1 overflow-auto overscroll-contain"
        onScroll={(event) => {
          const target = event.currentTarget;
          if (
            target.scrollLeft + target.clientWidth >
            target.scrollWidth - 240
          ) {
            setDayCount((current) => Math.min(current + 30, 720));
          }
          if (scrollRafRef.current !== null) return;
          scrollRafRef.current = requestAnimationFrame(() => {
            scrollRafRef.current = null;
            const currentEl = gridScrollRef.current;
            if (!currentEl) return;
            const nextLeft = currentEl.scrollLeft;
            const nextWidth = currentEl.clientWidth || 1200;
            setScrollWindow((prev) => {
              if (
                Math.abs(prev.scrollLeft - nextLeft) < DATE_COL_WIDTH * 3 &&
                Math.abs(prev.clientWidth - nextWidth) < DATE_COL_WIDTH
              ) {
                return prev;
              }
              return { scrollLeft: nextLeft, clientWidth: nextWidth };
            });
          });
        }}
      >
        <div
          data-keyboard-primary
          tabIndex={-1}
          className="min-w-max outline-none"
          style={{
            display: "grid",
            gridTemplateColumns: gridColumnsTemplate,
          }}
        >
          <div className="app-glass-surface sticky left-0 top-0 z-30 border-b border-r border-border bg-card/95 px-2 py-2 text-center text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground surface-tint">
            Streak
          </div>
          <div className="app-glass-surface sticky left-[68px] top-0 z-20 border-b border-r border-border bg-card/95 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground surface-tint">
            <div className="flex items-center justify-between gap-2">
              <span>Habit</span>
            </div>
          </div>
          {leftSpacerWidth > 0 && (
            <div className="sticky top-0 z-10 border-b border-border bg-card/95" aria-hidden="true" />
          )}
          {visibleDateMeta.map(({ date, dayLabel, weekdayLabel }) => (
            <div
              key={date}
              className="app-glass-surface sticky top-0 z-10 border-b border-border bg-card/95 px-1 py-2 text-center surface-tint"
            >
              <p className="text-[10px] font-bold text-foreground">
                {dayLabel}
              </p>
              <p className="text-[9px] font-semibold text-muted-foreground">
                {weekdayLabel}
              </p>
            </div>
          ))}
          {rightSpacerWidth > 0 && (
            <div className="sticky top-0 z-10 border-b border-border bg-card/95" aria-hidden="true" />
          )}

          {visibleHabits.length === 0 ? (
            <div className="col-span-full px-4 py-8 text-center text-xs text-muted-foreground">
              {orderedHabits.length === 0
                ? "Add habits to segments or all-day habits to populate the tracker."
                : `No habits match "${searchQuery.trim()}".`}
            </div>
          ) : (
            visibleHabits.map((habit) => {
              const rowStats = habitRowStatsMap.get(habit.id);
              const streakStats = rowStats?.streakStats ?? null;
              const weeklyStatus = rowStats?.weeklyStatus ?? "not_applicable";
              const isWeeklyAtRisk = weeklyStatus === "at_risk";
              const isWeeklyBroken = weeklyStatus === "broken";
              const backlog = rowStats?.backlog ?? null;

              return (
                <div key={habit.id} className="contents">
                  <button
                    type="button"
                    data-keyboard-item={habit.id}
                    onClick={() => setSelectedHabit(habit)}
                    className={`sticky left-0 z-20 flex min-h-11 items-center justify-center border-b border-r border-border bg-card/95 px-1.5 text-left surface-tint ui-control hover:bg-muted ${
                      isWeeklyBroken
                        ? "ring-1 ring-red-400/70"
                        : isWeeklyAtRisk
                          ? "ring-1 ring-amber-400/70"
                          : ""
                    }`}
                    title={streakStats ? `${streakStats.current} day streak · ${habit.name}` : `Streak tracking is off · ${habit.name}`}
                  >
                    <span
                      className="flex h-7 min-w-12 shrink-0 items-center justify-center gap-1 rounded-lg border border-border bg-background/55 px-1.5 text-[11px] font-bold text-foreground"
                      title={streakStats ? `${streakStats.current} day streak` : 'Streak tracking is off'}
                      aria-label={streakStats ? `${habit.name} streak ${streakStats.current} days` : `${habit.name} streak tracking off`}
                    >
                      {streakStats ? <>
                        <span aria-hidden="true">{streakEmoji(streakStats.current)}</span>
                        <span>{streakStats.current}</span>
                      </> : <span className="text-muted-foreground">—</span>}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-keyboard-item={habit.id}
                    data-habit-reorder-id={habit.id}
                    onPointerDown={(event) => beginReorderPointer(event, habit.id)}
                    onKeyDown={(event) => handleReorderKey(event, habit.id)}
                    onClick={() => { if (suppressReorderClick.current) { suppressReorderClick.current = false; return; } setSelectedHabit(habit); }}
                    style={reorderStyle(habit.id)}
                    className="sticky left-[68px] z-20 flex min-h-11 min-w-0 items-center gap-2 border-b border-r border-border bg-card/95 px-3 text-left surface-tint ui-control hover:bg-muted"
                    title={reorderable ? `Drag to reorder ${habit.name}; Alt+Arrow keys also work` : `Open ${habit.name} details`}
                  >
                    {reorderable && <GripVertical aria-hidden="true" className="h-4 w-3 shrink-0 cursor-grab text-muted-foreground/70 active:cursor-grabbing" />}
                    <HabitIcon name={habit.icon} className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-sm font-bold text-foreground">
                      {habit.name}
                    </span>
                    {isWeeklyBroken || isWeeklyAtRisk ? (
                      <span
                        className={`flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[10px] font-bold uppercase tracking-[0.12em] ${
                          isWeeklyBroken
                            ? "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-200"
                            : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-200"
                        }`}
                      >
                        <AlertTriangle className="h-3 w-3" />
                        {isWeeklyBroken ? "Broken" : "At risk"}
                      </span>
                    ) : null}
                    {backlog !== null && (
                      <span
                        className={`flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[10px] font-bold tabular-nums ${backlogBadgeClass(backlog)}`}
                        title={`Backlog: ${backlogLabel(backlog)}`}
                        aria-label={`${habit.name} backlog ${backlogLabel(backlog)}`}
                      >
                        {backlog > 0 ? `+${backlog}` : backlog}
                      </span>
                    )}
                  </button>
                  {leftSpacerWidth > 0 && <div className="border-b border-border" aria-hidden="true" />}
                  {visibleDateMeta.map(({ date, dateObj }) => {
                    const scheduled = isScheduledOnDate(habit, dateObj);
                    const storedState = getState(habit, historyLogs, date);
                    const state = completion.isCompleting(`${habit.id}-${date}`) ? { ...storedState, status: 'finished' as const } : storedState;
                    const intensity = getIntensity(habit, state);

                    return (
                      <div
                        key={`${habit.id}-${date}`}
                        className="border-b border-border p-1"
                      >
                        <button
                          type="button"
                          disabled={!scheduled || completion.isSaving(`${habit.id}-${date}`)}
                          data-completing={completion.isCompleting(`${habit.id}-${date}`)}
                          aria-pressed={state.status === 'finished'}
                          onClick={(event) => handleCellClick(habit, date, event)}
                          className={`completion-checkbox flex h-9 w-9 items-center justify-center rounded-lg text-[11px] font-bold ui-control ${
                            scheduled
                              ? heatColor(intensity)
                              : "bg-transparent opacity-35"
                          }`}
                          aria-label={
                            scheduled
                              ? `Edit ${habit.name} on ${date}`
                              : `${habit.name} is not scheduled on ${date}`
                          }
                        >
                          {scheduled ? (
                            habit.type !== "checkmark" ? (
                              state.status === "skipped" ? (
                                <Minus className="h-4 w-4" />
                              ) : (
                                (state.value ?? "")
                              )
                            ) : state.status === "finished" ? (
                              <Check className="h-4 w-4" />
                            ) : state.status === "skipped" ? (
                              <Minus className="h-4 w-4" />
                            ) : null
                          ) : null}
                        </button>
                      </div>
                    );
                  })}
                  {rightSpacerWidth > 0 && <div className="border-b border-border" aria-hidden="true" />}
                </div>
              );
            })
          )}
        </div>
      </div>

      <ResponsivePopup.Root
        open={Boolean(numericEditor && numericEditorState)}
        onOpenChange={(next) => {
          if (!next) setNumericEditor(null);
        }}
      >
        <ResponsivePopup.Portal>
          <ResponsivePopup.Overlay className="ui-presence-fade fixed inset-0 z-[60] bg-[var(--app-scrim-bg)] surface-tint" />
          <ResponsivePopup.Content
            popupLayout="stage"
            aria-describedby={undefined}
            className="z-[60] items-center p-3 sm:p-5"
          >
            {renderedNumericEditor && numericEditorState ? (
              <div className="ui-presence-surface app-popup-surface flex max-h-[86svh] w-full max-w-md flex-col rounded-2xl border border-border bg-popover p-4 shadow-2xl">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary/80">
                    {renderedNumericEditor.habit.type === 'time_based' ? 'Focus-time habit' : 'Numerical habit'}
                  </p>
                  <ResponsivePopup.Title className="truncate text-lg font-bold text-foreground">
                    {renderedNumericEditor.habit.name}
                  </ResponsivePopup.Title>
                  <p className="text-xs font-semibold text-muted-foreground">
                    {renderedNumericEditor.date}
                    {renderedNumericEditor.habit.type === 'time_based'
                      ? ' - minutes'
                      : renderedNumericEditor.habit.unit ? ` - ${renderedNumericEditor.habit.unit}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setNumericEditor(null)}
                  className="ui-control flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label="Close numerical habit editor"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-1 flex-col justify-center gap-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateHistory(
                        renderedNumericEditor.habit.id,
                        renderedNumericEditor.date,
                        numericState(
                          renderedNumericEditor.habit,
                          Math.max(0, (numericEditorState.value ?? 0) - 1),
                        ),
                      )
                    }
                    className="h-12 w-12 rounded-xl border border-border text-base font-bold"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min={0}
                    value={numericEditorState.value ?? 0}
                    onChange={(event) =>
                      onUpdateHistory(
                        renderedNumericEditor.habit.id,
                        renderedNumericEditor.date,
                        numericState(
                          renderedNumericEditor.habit,
                          Number(event.target.value),
                        ),
                      )
                    }
                    className="h-12 min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 text-center text-lg font-bold outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateHistory(
                        renderedNumericEditor.habit.id,
                        renderedNumericEditor.date,
                        numericState(
                          renderedNumericEditor.habit,
                          (numericEditorState.value ?? 0) + 1,
                        ),
                      )
                    }
                    className="h-12 w-12 rounded-xl bg-primary text-base font-bold text-primary-foreground"
                  >
                    +
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateHistory(
                        renderedNumericEditor.habit.id,
                        renderedNumericEditor.date,
                        { status: "skipped" },
                      );
                      setNumericEditor(null);
                    }}
                    className="ui-control h-11 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    Skip Day
                  </button>
                  <button
                    type="button"
                    onClick={() => setNumericEditor(null)}
                    className="h-11 rounded-xl bg-primary text-xs font-bold text-primary-foreground"
                  >
                    Done
                  </button>
                </div>
              </div>
              </div>
            ) : null}
          </ResponsivePopup.Content>
        </ResponsivePopup.Portal>
      </ResponsivePopup.Root>

      <ResponsivePopup.Root
        open={Boolean(selectedHabit)}
        onOpenChange={(next) => {
          if (!next && !overrideEditor) setSelectedHabit(null);
        }}
      >
        <ResponsivePopup.Portal>
          <ResponsivePopup.Overlay className="ui-presence-fade fixed inset-0 z-50 bg-[var(--app-scrim-bg)] surface-tint" />
          <ResponsivePopup.Content
            popupLayout="drawer"
            aria-label="Habit analytics"
            aria-describedby={undefined}
            onEscapeKeyDown={(event) => {
              if (overrideEditor) event.preventDefault();
            }}
            onInteractOutside={(event) => {
              if (overrideEditor) event.preventDefault();
            }}
            className="ui-presence-slide-right app-popup-surface z-50 border-l border-border bg-popover shadow-2xl"
          >
            {renderedSelectedHabit ? (
              <aside className="flex h-full flex-col overflow-hidden">
            <ResponsivePopup.Header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-border bg-popover/95 px-4 py-4 surface-tint">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
                  Analytics
                </p>
                <ResponsivePopup.Title className="truncate text-lg font-bold text-foreground">
                  {renderedSelectedHabit.name}
                </ResponsivePopup.Title>
                {renderedSelectedHabit.type !== "checkmark" && (
                  <p className="text-xs font-semibold text-muted-foreground">
                    {getHabitTargetLabel(renderedSelectedHabit)}
                  </p>
                )}
                {isSystemHabit(renderedSelectedHabit) && (
                  <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">
                    Built-in · Archive only
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {onEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      onEdit(renderedSelectedHabit);
                      setSelectedHabit(null);
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground ui-control hover:bg-primary/10 hover:text-primary"
                    aria-label="Edit habit"
                  >
                    <PencilLine className="h-4 w-4" />
                  </button>
                )}
                {onArchive && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onArchive(renderedSelectedHabit.id);
                      setSelectedHabit(null);
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground ui-control hover:bg-amber-500/10 hover:text-amber-600"
                    aria-label="Archive habit"
                  >
                    <Archive className="h-4 w-4" />
                  </button>
                )}
                {onDelete && !isSystemHabit(renderedSelectedHabit) && (
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(true)}
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground ui-control hover:bg-red-500/10 hover:text-red-600"
                    aria-label="Delete habit"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedHabit(null);
                    setConfirmingDelete(false);
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground ui-control hover:bg-muted hover:text-foreground"
                  aria-label="Close analytics"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </ResponsivePopup.Header>

            <div data-responsive-popup-body="" className="responsive-popup-body space-y-4 px-4 py-4">
              {confirmingDelete && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs">
                  <p className="font-bold text-red-200">Delete Habit & History?</p>
                  <p className="mt-1 text-red-300/90 leading-relaxed">
                    Delete "{renderedSelectedHabit.name}" from your habits and templates? Saved check-ins will remain in past day reviews.
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await onDelete!(renderedSelectedHabit.id);
                          toast.success('Habit deleted');
                          setSelectedHabit(null);
                          setConfirmingDelete(false);
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'Could not delete habit');
                        }
                      }}
                      className="ui-control flex-1 rounded-lg bg-red-600 py-2 font-semibold text-white hover:bg-red-700 "
                    >
                      Yes, Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(false)}
                      className="ui-control flex-1 rounded-lg bg-background/60 py-2 font-semibold text-foreground hover:bg-background "
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              {(selectedHabitWeeklyStatus === "broken" ||
                selectedHabitWeeklyStatus === "at_risk" ||
                selectedHabitWeeklyStatus === "met") && (
                <div
                  className={`rounded-xl border p-3 text-xs font-semibold ${
                    selectedHabitWeeklyStatus === "broken"
                      ? "border-red-500/30 bg-red-500/10 text-red-200"
                      : selectedHabitWeeklyStatus === "at_risk"
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-bold">
                        {selectedHabitWeeklyStatus === "broken"
                          ? "Weekly target broken"
                          : selectedHabitWeeklyStatus === "at_risk"
                            ? "Weekly target at risk"
                            : "Weekly target met"}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed opacity-90">
                        {selectedHabitWeeklyStatus === "broken"
                          ? "Not enough remaining time this week to meet the target."
                          : selectedHabitWeeklyStatus === "at_risk"
                            ? "This week has no slack left. One missed completion will break the target."
                            : "You've already hit this week's target."}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <section className="app-glass-surface rounded-xl border border-border bg-background/45 p-3">
                <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-primary/80">
                  Overview
                </p>
                <div className="flex items-center gap-4">
                  <ScoreRing
                    percent={completionPercent(
                      renderedSelectedHabit,
                      historyLogs,
                      monthDates,
                    )}
                  />
                  <div className="grid flex-1 grid-cols-2 gap-y-3">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                        Score
                      </p>
                      <p className="text-sm font-bold text-foreground">
                        {completionPercent(
                          renderedSelectedHabit,
                          historyLogs,
                          monthDates,
                        )}
                        %
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                        Month
                      </p>
                      <p className="text-sm font-bold text-foreground">
                        {formatDelta(
                          scoreDelta(
                            renderedSelectedHabit,
                            historyLogs,
                            monthDates,
                            previousMonthDates,
                          ),
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                        Year
                      </p>
                      <p className="text-sm font-bold text-foreground">
                        {formatDelta(
                          scoreDelta(
                            renderedSelectedHabit,
                            historyLogs,
                            yearDates.slice(0, 90),
                            yearDates.slice(90, 180),
                          ),
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                        Total
                      </p>
                      <p className="text-sm font-bold text-foreground">
                        {
                          Object.values(
                            historyLogs[renderedSelectedHabit.id] ?? {},
                          ).filter(
                            (state) => getIntensity(renderedSelectedHabit, state) >= 1,
                          ).length
                        }
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              {renderedSelectedHabit.trackStreaks !== false && <section className="app-glass-surface rounded-xl border border-border bg-background/45 p-3">
                <div className="mb-3 flex items-center gap-2 text-xs font-bold text-foreground">
                  <Trophy className="h-4 w-4 text-primary" />
                  Best streaks
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="app-glass-surface rounded-lg border border-border bg-background/45 p-2">
                    <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                      Current
                    </p>
                    <p className="mt-1 text-xl font-bold text-foreground">
                      {selectedHabitStats?.current ??
                        calculateScheduledStreak(renderedSelectedHabit, historyLogs)}
                    </p>
                  </div>
                  <div className="app-glass-surface rounded-lg border border-border bg-background/45 p-2">
                    <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                      Best
                    </p>
                    <p className="mt-1 text-xl font-bold text-foreground">
                      {selectedHabitStats?.best ?? 0}
                    </p>
                  </div>
                  <div className="app-glass-surface rounded-lg border border-border bg-background/45 p-2">
                    <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                      Last break
                    </p>
                    <p className="mt-1 text-[11px] font-bold text-foreground">
                      {selectedHabitStats?.lastBrokenDate
                        ? format(
                            new Date(
                              `${selectedHabitStats.lastBrokenDate}T00:00:00`,
                            ),
                            "dd MMM",
                          )
                        : "Never"}
                    </p>
                  </div>
                </div>
              </section>}

              <HabitAnalyticsPanel habit={renderedSelectedHabit} historyLogs={historyLogs} todayId={todayId} />

              <section className="app-glass-surface rounded-xl border border-border bg-background/45 p-3">
                <div className="mb-3 flex items-center gap-2 text-xs font-bold text-foreground">
                  <CalendarDays className="h-4 w-4 text-primary" />
                  Calendar
                </div>
                <div className="flex gap-2">
                  <div className="flex shrink-0 flex-col justify-between gap-1.5 pt-5">
                    {["S", "M", "T", "W", "T", "F", "S"].map((label, index) => (
                      <span
                        key={index}
                        className="flex h-6 items-center text-[9px] font-bold text-muted-foreground"
                      >
                        {label}
                      </span>
                    ))}
                  </div>
                  <div ref={calendarScrollRef} className="overflow-x-auto pb-2">
                    <div
                      className="relative mb-1 h-4"
                      style={{ width: calendarWeeks.length * 30 }}
                    >
                      {calendarMonthLabels.map(({ columnIndex, label }) => (
                        <span
                          key={columnIndex}
                          className="absolute text-[9px] font-bold text-muted-foreground"
                          style={{ left: columnIndex * 30 }}
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                    <div
                      className="grid grid-flow-col grid-rows-7 gap-1.5"
                      style={{ width: calendarWeeks.length * 30 }}
                    >
                      {calendarWeeks.flatMap((column, columnIndex) =>
                        column.map((date, rowIndex) => {
                          if (!date) {
                            return (
                              <div
                                key={`${columnIndex}-${rowIndex}`}
                                className="h-6 w-6"
                              />
                            );
                          }
                          const state = getState(
                            renderedSelectedHabit,
                            historyLogs,
                            date,
                          );
                          const intensity = getIntensity(renderedSelectedHabit, state);
                          return (
                            <button
                              key={date}
                              type="button"
                              onClick={() =>
                                setOverrideEditor({
                                  habit: renderedSelectedHabit,
                                  date,
                                })
                              }
                              className={`flex h-6 w-6 items-center justify-center rounded-md text-[10px] font-bold leading-none ${heatColor(intensity)} ${
                                intensity >= 0.66
                                  ? "text-white"
                                  : "text-foreground/70"
                              }`}
                              aria-label={`Edit ${renderedSelectedHabit.name} on ${date}`}
                            >
                              {format(new Date(`${date}T00:00:00`), "d")}
                            </button>
                          );
                        }),
                      )}
                    </div>
                  </div>
                </div>
              </section>

            </div>
              </aside>
            ) : null}
          </ResponsivePopup.Content>
        </ResponsivePopup.Portal>
      </ResponsivePopup.Root>

      <ResponsivePopup.Root
        open={Boolean(overrideEditor)}
        onOpenChange={(next) => {
          if (!next) setOverrideEditor(null);
        }}
      >
        <ResponsivePopup.Portal>
          <ResponsivePopup.Overlay className="ui-presence-fade fixed inset-0 z-[60] bg-[var(--app-scrim-bg)] surface-tint" />
          <ResponsivePopup.Content
            popupLayout="stage"
            aria-label="Habit override"
            aria-describedby={undefined}
            className="z-[60] items-center p-3 sm:p-5"
          >
            {renderedOverrideEditor ? (
              <div className="ui-presence-surface app-popup-surface w-full max-w-xs rounded-2xl border border-border bg-popover p-4 shadow-2xl">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary/80">
                      Override
                    </p>
                    <ResponsivePopup.Title className="truncate text-sm font-bold text-foreground">
                      {renderedOverrideEditor.habit.name}
                    </ResponsivePopup.Title>
                    <p className="text-xs font-semibold text-muted-foreground">
                      {renderedOverrideEditor.date}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOverrideEditor(null)}
                    className="ui-control flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label="Close override editor"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {renderedOverrideEditor.habit.type === "checkmark" ? (
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        fireConfettiAtElement(e.currentTarget);
                        playCompletionChime();
                        onUpdateHistory(
                          renderedOverrideEditor.habit.id,
                          renderedOverrideEditor.date,
                          { status: "finished" },
                        );
                      }}
                      className="h-10 rounded-xl bg-primary text-xs font-bold text-primary-foreground hover:bg-primary/90"
                    >
                      Check
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateHistory(
                          renderedOverrideEditor.habit.id,
                          renderedOverrideEditor.date,
                          { status: "skipped" },
                        )
                      }
                      className="ui-control h-10 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      Skip
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateHistory(
                          renderedOverrideEditor.habit.id,
                          renderedOverrideEditor.date,
                          { status: "pending" },
                        )
                      }
                      className="ui-control h-10 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      Uncheck
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const state = getState(
                            renderedOverrideEditor.habit,
                            historyLogs,
                            renderedOverrideEditor.date,
                          );
                          onUpdateHistory(
                            renderedOverrideEditor.habit.id,
                            renderedOverrideEditor.date,
                            numericState(
                              renderedOverrideEditor.habit,
                              Math.max(0, (state.value ?? 0) - 1),
                            ),
                          );
                        }}
                        className="h-10 w-10 rounded-xl border border-border text-sm font-bold"
                      >
                        -
                      </button>
                      <input
                        type="number"
                        min={0}
                        value={
                          getState(
                            renderedOverrideEditor.habit,
                            historyLogs,
                            renderedOverrideEditor.date,
                          ).value ?? 0
                        }
                        onChange={(event) =>
                          onUpdateHistory(
                            renderedOverrideEditor.habit.id,
                            renderedOverrideEditor.date,
                            numericState(
                              renderedOverrideEditor.habit,
                              Number(event.target.value),
                            ),
                          )
                        }
                        className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 text-center text-sm font-bold outline-none"
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          const state = getState(
                            renderedOverrideEditor.habit,
                            historyLogs,
                            renderedOverrideEditor.date,
                          );
                          const nextVal = (state.value ?? 0) + 1;
                          if (isHabitTargetMet(renderedOverrideEditor.habit, nextVal)) {
                            fireConfettiAtElement(e.currentTarget);
                            playCompletionChime();
                          }
                          onUpdateHistory(
                            renderedOverrideEditor.habit.id,
                            renderedOverrideEditor.date,
                            numericState(
                              renderedOverrideEditor.habit,
                              nextVal,
                            ),
                          );
                        }}
                        className="h-10 w-10 rounded-xl bg-primary text-sm font-bold text-primary-foreground hover:bg-primary/90"
                      >
                        +
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateHistory(
                            renderedOverrideEditor.habit.id,
                            renderedOverrideEditor.date,
                            { status: "skipped" },
                          )
                        }
                        className="ui-control h-10 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        Skip
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateHistory(
                            renderedOverrideEditor.habit.id,
                            renderedOverrideEditor.date,
                            { status: "pending" },
                          )
                        }
                        className="ui-control h-10 rounded-xl border border-border text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </ResponsivePopup.Content>
        </ResponsivePopup.Portal>
      </ResponsivePopup.Root>
    </section>
  );
}
