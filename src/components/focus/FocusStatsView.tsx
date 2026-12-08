import { DateField } from '@/components/ui/date-field';
import { WorkspaceSearchInput } from '@/components/ui/workspace-search-input';
import * as React from "react";
import {
  formatDurationSeconds,
  formatDurationMinutes,
  computeFocusMetrics,
  getGranularityRange,
  calculateFocusStreaks,
  getFocusDateId,
  getSessionFocusDayId,
  GranularityRange,
} from "@/utils/focusTime";
import { FocusMode, FocusSession } from "@/types/focus";
import { useCategories } from "@/hooks/useCategories";
import { useSettings } from "@/context/SettingsContext";
import {
  buildCategoryLookupIndex,
  buildSessionCategoryFilterOptions,
  resolveCategoryReference,
} from "@/utils/categoryResolution";
import { MiniBarChart, MiniDonutChart } from "@/components/charts/MiniCharts";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  Clock,
  Flame,
  FolderInput,
  Target,
  Award,
  Download,
  Plus,
  Filter,
  Search,
  Star,
  Edit,
  Trash2,
  FileSpreadsheet,
  FileJson,
  CheckCircle,
} from "lucide-react";
import { addDays, subDays, addWeeks, subWeeks, addMonths, subMonths, addYears, subYears, format, parseISO, eachDayOfInterval } from "date-fns";
import { ManualSessionModal } from "./ManualSessionModal";
import { EditSessionModal } from "./EditSessionModal";
import { NewFocusSessionInput } from "@/hooks/useFocusSessions";
import { toast } from "@/lib/toast";

interface FocusStatsViewProps {
  sessions: FocusSession[];
  onAddSession: (session: NewFocusSessionInput) => Promise<string>;
  onEditSession: (sessionId: string, edits: Partial<FocusSession>) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onAssignCategory?: (
    sessionIds: readonly string[],
    targetCategory: { id: string; name: string } | null,
  ) => Promise<number>;
  onExport: (format: "json" | "csv") => void;
  todayFocusSeconds: number;
}

export function FocusStatsView({
  sessions,
  onAddSession,
  onEditSession,
  onDeleteSession,
  onAssignCategory,
  onExport,
  todayFocusSeconds,
}: FocusStatsViewProps) {
  const { settings } = useSettings();
  const { categories: activeCategories, allCategories } = useCategories();

  const [granularity, setGranularity] = React.useState<"day" | "week" | "month" | "year" | "all">("day");
  const [anchorDate, setAnchorDate] = React.useState<Date>(() => parseISO(getFocusDateId(new Date(), settings.dayBoundaryHour)));
  const [selectedSessionToEdit, setSelectedSessionToEdit] = React.useState<FocusSession | null>(null);
  const [editOpener, setEditOpener] = React.useState<HTMLElement | null>(null);
  const [isManualModalOpen, setIsManualModalOpen] = React.useState(false);
  const [reassignOpen, setReassignOpen] = React.useState(false);
  const [reassigning, setReassigning] = React.useState(false);
  const reassignRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!reassignOpen) return;
    const onDown = (e: MouseEvent) => {
      if (reassignRef.current && !reassignRef.current.contains(e.target as Node)) setReassignOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setReassignOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [reassignOpen]);

  // Filters for session history
  const [historySearch, setHistorySearch] = React.useState("");
  const [modeFilter, setModeFilter] = React.useState<string>("all");
  const [subjectFilter, setSubjectFilter] = React.useState<string>("all");
  const [historyDate, setHistoryDate] = React.useState("");
  const [historyLimit, setHistoryLimit] = React.useState(30);

  const openGranularity = (next: typeof granularity) => {
    if (next === 'day') {
      const currentId = format(anchorDate, 'yyyy-MM-dd');
      const hasFocus = sessions.some((session) => session.phase === 'focus' && session.durationSeconds > 0 && getSessionFocusDayId(session, settings.dayBoundaryHour) === currentId);
      if (!hasFocus) {
        const latest = sessions.filter((session) => session.phase === 'focus' && session.durationSeconds > 0).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
        if (latest) setAnchorDate(parseISO(getSessionFocusDayId(latest, settings.dayBoundaryHour)));
      }
    }
    setGranularity(next);
  };

  const range = React.useMemo(() => {
    return getGranularityRange(granularity, anchorDate, settings.weekStartsOn, settings.dayBoundaryHour);
  }, [granularity, anchorDate, settings.weekStartsOn, settings.dayBoundaryHour]);

  const metrics = React.useMemo(() => {
    return computeFocusMetrics(sessions, range, settings.dayBoundaryHour, allCategories);
  }, [sessions, range, settings.dayBoundaryHour, allCategories]);

  const categoryIndex = React.useMemo(() => buildCategoryLookupIndex(allCategories), [allCategories]);

  const streaks = React.useMemo(() => {
    return calculateFocusStreaks(sessions, settings.dayBoundaryHour);
  }, [sessions, settings.dayBoundaryHour]);

  const totalFocusCycles = React.useMemo(() => sessions.reduce((total, session) => {
    const storedCount = session.focusCyclesCompleted;
    const completedCycles = session.isManual || !session.completed || session.phase !== "focus"
      ? 0
      : typeof storedCount === "number" && Number.isFinite(storedCount)
        ? Math.min(1, Math.max(0, Math.floor(storedCount)))
        : 1;
    return total + completedCycles;
  }, 0), [sessions]);

  // Navigate range
  const handlePrev = () => {
    if (granularity === "day") setAnchorDate((d) => subDays(d, 1));
    else if (granularity === "week") setAnchorDate((d) => subWeeks(d, 1));
    else if (granularity === "month") setAnchorDate((d) => subMonths(d, 1));
    else if (granularity === "year") setAnchorDate((d) => subYears(d, 1));
  };

  const handleNext = () => {
    if (granularity === "day") setAnchorDate((d) => addDays(d, 1));
    else if (granularity === "week") setAnchorDate((d) => addWeeks(d, 1));
    else if (granularity === "month") setAnchorDate((d) => addMonths(d, 1));
    else if (granularity === "year") setAnchorDate((d) => addYears(d, 1));
  };

  const handleResetToday = () => {
    setAnchorDate(parseISO(getFocusDateId(new Date(), settings.dayBoundaryHour)));
  };

  // Daily goal progress
  const dailyGoalMinutes = settings.dailyFocusGoalMinutes;
  const todayFocusMinutes = Math.round(todayFocusSeconds / 60);
  const goalProgressPercent = Math.min(100, Math.round((todayFocusMinutes / dailyGoalMinutes) * 100));

  const focusCategories = React.useMemo(() => Object.entries(metrics.categoryMinutes ?? {})
    .filter(([, minutes]) => minutes > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([key, minutes]) => {
      const resolved = resolveCategoryReference({ categoryId: key }, categoryIndex);
      return {
        key,
        name: resolved.displayLabel,
        kind: resolved.kind,
        value: minutes,
        color: resolved.color,
      };
    }), [metrics.categoryMinutes, categoryIndex]);

  const uncategorizedRangeSessionIds = React.useMemo(() => {
    const startId = format(range.startDate, "yyyy-MM-dd");
    const endId = format(range.endDate, "yyyy-MM-dd");
    return sessions
      .filter((s) => {
        if (s.phase !== "focus") return false;
        const dayId = getSessionFocusDayId(s, settings.dayBoundaryHour);
        if (dayId < startId || dayId > endId) return false;
        return resolveCategoryReference(s, categoryIndex).kind === "uncategorized";
      })
      .map((s) => s.id);
  }, [sessions, range.startDate, range.endDate, settings.dayBoundaryHour, categoryIndex]);

  const categoryFilterOptions = React.useMemo(
    () => buildSessionCategoryFilterOptions(sessions, allCategories),
    [sessions, allCategories],
  );

  // Chart data: daily bars or hourly bars
  const chartData = React.useMemo(() => {
    if (granularity === "day") {
      // Show hourly distribution for this day
      return metrics.hourlyMinutes.map((mins, hour) => ({
        label: `${hour}:00`,
        minutes: mins,
      }));
    } else if (granularity === "week") {
      return eachDayOfInterval({ start: range.startDate, end: range.endDate }).map((day) => {
        const dayId = format(day, 'yyyy-MM-dd');
        const seconds = sessions.filter((session) => session.phase === 'focus' && getSessionFocusDayId(session, settings.dayBoundaryHour) === dayId).reduce((sum, session) => sum + session.durationSeconds, 0);
        return { label: format(day, 'EEE'), minutes: Math.round(seconds / 60), dayId };
      });
    } else {
      // Month or year: show the categories actually recorded by the user.
      return focusCategories.map(({ name, value, color }) => ({ label: name, minutes: value, color }));
    }
  }, [granularity, metrics, range, sessions, settings.dayBoundaryHour, focusCategories]);

  // Subject pie chart data
  const subjectPieData = React.useMemo(() => focusCategories.length > 0
    ? focusCategories
    : [{ name: "No focus sessions yet", value: 1, color: "hsl(var(--muted))" }], [focusCategories]);

  // Filtered session history list
  const filteredHistory = React.useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return sessions.filter((s) => {
      if (historyDate && getSessionFocusDayId(s, settings.dayBoundaryHour) !== historyDate) return false;
      if (modeFilter !== "all" && s.mode !== modeFilter) return false;
      const resolved = resolveCategoryReference(s, categoryIndex);
      if (subjectFilter !== "all" && resolved.key !== subjectFilter) return false;
      if (q) {
        const matchTitle = s.taskTitle?.toLowerCase().includes(q) || s.taskAttributions?.some(part => part.taskTitle?.toLowerCase().includes(q));
        const matchNotes = s.notes?.toLowerCase().includes(q);
        const matchSubj = resolved.displayLabel.toLowerCase().includes(q);
        if (!matchTitle && !matchNotes && !matchSubj) return false;
      }
      return true;
    });
  }, [sessions, modeFilter, subjectFilter, historySearch, historyDate, settings.dayBoundaryHour, categoryIndex]);

  // Task breakdown: aggregated time per task
  const taskBreakdown = React.useMemo(() => {
    const map = new Map<string, { title: string; seconds: number; count: number }>();
    sessions.forEach((s) => {
      if (s.phase === "focus") {
        const parts = s.taskAttributions?.length ? s.taskAttributions : [{ taskId: s.taskId, taskTitle: s.taskTitle, durationSeconds: s.durationSeconds }];
        parts.forEach(part => {
          const key = part.taskId || "unlinked";
          const title = part.taskTitle || "Unlinked Focus";
          const curr = map.get(key) || { title, seconds: 0, count: 0 };
          curr.seconds += part.durationSeconds;
          curr.count += 1;
          map.set(key, curr);
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.seconds - a.seconds);
  }, [sessions]);

  return (
    <div className="flex flex-col gap-6 max-w-6xl mx-auto">
      {/* Top Controls: Granularity tabs, Date Navigator, Export & Add buttons */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        {/* Granularity tabs */}
        <div className="app-glass-surface flex items-center gap-1 bg-muted/60 p-1 rounded-2xl border border-border/40">
          {(["day", "week", "month", "year", "all"] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => openGranularity(g)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize transition ${
                granularity === g
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {g === "all" ? "All Time" : g}
            </button>
          ))}
        </div>

        {/* Date Navigator */}
        {granularity !== "all" && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrev}
              className="p-1.5 rounded-xl bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition"
              title="Previous period"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <span className="text-xs font-semibold text-foreground px-2 min-w-36 text-center">
              {range.label}
            </span>

            <button
              type="button"
              onClick={handleNext}
              className="p-1.5 rounded-xl bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition"
              title="Next period"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleResetToday}
              className="px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary/10 rounded-xl transition ml-1"
            >
              Today
            </button>
          </div>
        )}

        {/* Actions: Log Session, Export */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsManualModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold shadow-sm hover:bg-primary/95 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            Log Session
          </button>

          <div className="app-glass-surface flex items-center gap-1 bg-muted/60 p-0.5 rounded-xl border border-border/40">
            <button
              type="button"
              onClick={() => onExport("csv")}
              className="p-1.5 text-muted-foreground hover:text-foreground transition rounded-lg"
              title="Export CSV"
            >
              <FileSpreadsheet className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onExport("json")}
              className="p-1.5 text-muted-foreground hover:text-foreground transition rounded-lg"
              title="Export JSON"
            >
              <FileJson className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Summary KPI Cards Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-4">
        {/* Total Focus Time */}
        <div className="p-4 rounded-2xl border border-border/60 app-panel-fill flex flex-col justify-between">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium uppercase tracking-wider">Total Focus</span>
            <Clock className="w-4 h-4 text-primary" />
          </div>
          <div className="mt-2">
            <p className="font-mono text-2xl font-bold text-foreground">
              {formatDurationSeconds(metrics.totalFocusSeconds)}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1">
              {metrics.percentageChange >= 0 ? (
                <span className="text-emerald-500 font-semibold">+{metrics.percentageChange}%</span>
              ) : (
                <span className="text-rose-500 font-semibold">{metrics.percentageChange}%</span>
              )}
              <span>vs previous period</span>
            </p>
          </div>
        </div>

        {/* Daily Goal Progress */}
        <div className="p-4 rounded-2xl border border-border/60 app-panel-fill flex flex-col justify-between">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium uppercase tracking-wider">Today's Goal</span>
            <Target className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2">
            <div className="flex items-baseline justify-between">
              <p className="font-mono text-2xl font-bold text-foreground">{todayFocusMinutes}m</p>
              <span className="text-xs text-muted-foreground">/ {dailyGoalMinutes}m ({goalProgressPercent}%)</span>
            </div>
            {/* Mini Progress Bar */}
            <div className="w-full h-1.5 rounded-full bg-muted mt-2 overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                style={{ width: `${goalProgressPercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* Focus Streak */}
        <div className="p-4 rounded-2xl border border-border/60 app-panel-fill flex flex-col justify-between">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium uppercase tracking-wider">Focus Streak</span>
            <Flame className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2">
            <p className="font-mono text-2xl font-bold text-foreground">
              {streaks.currentStreak} <span className="text-xs font-normal text-muted-foreground">days</span>
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Best: {streaks.longestStreak} days
            </p>
          </div>
        </div>

        {/* All-time completed focus blocks, derived from synced session records. */}
        <div className="p-4 rounded-2xl border border-border/60 app-panel-fill flex flex-col justify-between">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium uppercase tracking-wider">Focus Cycles</span>
            <CheckCircle className="w-4 h-4 text-teal-500" />
          </div>
          <div className="mt-2">
            <p className="font-mono text-2xl font-bold text-foreground">
              {totalFocusCycles.toLocaleString()}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">completed focus blocks · all time</p>
          </div>
        </div>

        {/* Sessions & Completion */}
        <div className="p-4 rounded-2xl border border-border/60 app-panel-fill flex flex-col justify-between">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium uppercase tracking-wider">Completion</span>
            <Award className="w-4 h-4 text-violet-500" />
          </div>
          <div className="mt-2">
            <p className="font-mono text-2xl font-bold text-foreground">
              {metrics.completionRate}%
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {metrics.completedCount} finished / {metrics.sessionCount} total
            </p>
          </div>
        </div>
      </div>

      {/* Visualizations Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Primary Activity Bar Chart */}
        <div className="lg:col-span-8 p-5 rounded-3xl border border-border/60 app-panel-fill flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h4 className="font-semibold text-sm text-foreground">
              {granularity === "day"
                ? "Hourly Focus Distribution"
                : granularity === "week"
                ? "Daily Focus (Minutes)"
                : "Focus Categories (Minutes)"}
            </h4>
            <span className="text-xs text-muted-foreground font-mono">
              Avg: {formatDurationSeconds(metrics.averageSessionSeconds)} / session
            </span>
          </div>

          <div className="h-64 w-full">
            <MiniBarChart
              data={chartData}
              getLabel={(entry) => entry.label}
              getAriaLabel={(entry) => `${entry.label}: ${entry.minutes} minutes`}
              onBarClick={(entry) => {
                if ('dayId' in entry && typeof entry.dayId === 'string' && entry.dayId) {
                  setAnchorDate(parseISO(entry.dayId));
                  setGranularity('day');
                }
              }}
              isClickable={(entry) => Boolean('dayId' in entry && typeof entry.dayId === 'string' && entry.dayId)}
              series={[
                {
                  key: 'minutes',
                  label: 'Minutes',
                  getValue: (entry) => entry.minutes,
                  getColor: (entry, index) => ('color' in entry && typeof entry.color === 'string' && entry.color ? entry.color : index % 2 === 0 ? '#7c3aed' : '#9333ea'),
                  radiusClassName: 'rounded-t-[6px]',
                },
              ]}
              renderTooltip={(entry) => (
                <div className="app-glass-surface rounded-xl border border-border bg-card p-2 text-xs shadow-xl">
                  <p className="font-bold text-foreground">{entry.label}</p>
                  <p className="text-primary font-mono">{entry.minutes} mins</p>
                </div>
              )}
            />
          </div>
        </div>

        {/* Subject & Peak Performance Highlights */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          {/* Subject Distribution Donut */}
          <div className="p-5 rounded-3xl border border-border/60 app-panel-fill flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-semibold text-sm text-foreground">Focus Categories</h4>
              {onAssignCategory && uncategorizedRangeSessionIds.length > 0 && (
                <div className="relative" ref={reassignRef}>
                  <button
                    type="button"
                    disabled={activeCategories.length === 0 || reassigning}
                    onClick={() => setReassignOpen((prev) => !prev)}
                    aria-expanded={reassignOpen}
                    title={activeCategories.length === 0 ? "Create an active category first" : "Reassign Uncategorized sessions"}
                    className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-background/60 px-2 py-1 text-[10px] font-semibold text-muted-foreground hover:border-primary/40 hover:text-foreground disabled:opacity-45 whitespace-nowrap transition-colors"
                  >
                    <FolderInput className="w-3 h-3" />
                    <span>Reassign Uncategorized</span>
                  </button>
                  {reassignOpen && activeCategories.length > 0 && (
                    <div
                      role="menu"
                      aria-label="Reassign uncategorized focus sessions"
                      className="app-popup-surface absolute right-0 top-full z-30 mt-1.5 w-48 rounded-xl border border-border/75 bg-popover p-1 shadow-xl"
                    >
                      <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Move {uncategorizedRangeSessionIds.length} {uncategorizedRangeSessionIds.length === 1 ? "session" : "sessions"} to
                      </p>
                      <div className="max-h-48 overflow-y-auto">
                        {activeCategories.map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            role="menuitem"
                            disabled={reassigning}
                            onClick={async () => {
                              setReassigning(true);
                              try {
                                const count = await onAssignCategory(uncategorizedRangeSessionIds, { id: cat.id, name: cat.name });
                                toast.success(`Reassigned ${count} ${count === 1 ? "session" : "sessions"} to ${cat.name}`);
                                setReassignOpen(false);
                              } finally {
                                setReassigning(false);
                              }
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-popover-foreground hover:bg-muted transition-colors disabled:opacity-50"
                          >
                            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: cat.color }} />
                            <span className="truncate">{cat.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="h-40 w-full flex items-center justify-center">
              <MiniDonutChart
                data={subjectPieData}
                innerRadius={45}
                outerRadius={65}
                renderTooltip={(entry) => (
                  <div className="app-glass-surface rounded-xl border border-border bg-card p-2 text-xs shadow-xl">
                    <p className="font-bold text-foreground">{entry.name}</p>
                    <p className="text-primary font-mono tabular-nums">{entry.value} mins</p>
                  </div>
                )}
              />
            </div>

            {/* Focus category totals */}
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/40 text-xs">
              {focusCategories.map(({ key, name, value, color }) => (
                <div key={key} className="flex items-center gap-1.5 min-w-0">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                  <span className="truncate text-muted-foreground">{name}:</span>
                  <span className="ml-auto font-mono font-bold tabular-nums text-foreground">{value}m</span>
                </div>
              ))}
            </div>
          </div>

          {/* Peak Insight Cards */}
          <div className="p-4 rounded-2xl border border-border/60 app-panel-fill flex items-center justify-between text-xs">
            <div className="space-y-0.5">
              <span className="text-[11px] text-muted-foreground uppercase font-semibold">Peak Flow Hour</span>
              <p className="text-sm font-bold text-foreground">{metrics.bestHour}:00 - {metrics.bestHour + 1}:00</p>
            </div>
            <div className="space-y-0.5 text-right">
              <span className="text-[11px] text-muted-foreground uppercase font-semibold">Top Focus Day</span>
              <p className="text-sm font-bold text-foreground">{metrics.bestWeekday}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Task Time Breakdown Table */}
      {taskBreakdown.length > 0 && (
        <div className="p-5 rounded-3xl border border-border/60 app-panel-fill flex flex-col gap-3">
          <h4 className="font-semibold text-sm text-foreground">Task Time Allocation</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border/50 text-muted-foreground uppercase tracking-wider text-[10px]">
                  <th className="py-2.5 px-3">Task Name</th>
                  <th className="py-2.5 px-3">Sessions</th>
                  <th className="py-2.5 px-3">Total Focus Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/30">
                {taskBreakdown.slice(0, 8).map((t, idx) => (
                  <tr key={idx} className="hover:bg-muted/20 transition">
                    <td className="py-2.5 px-3 font-medium text-foreground">{t.title}</td>
                    <td className="py-2.5 px-3 font-mono text-muted-foreground">{t.count}</td>
                    <td className="py-2.5 px-3 font-mono font-bold text-primary">
                      {formatDurationSeconds(t.seconds)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Session History Log Section */}
      <div className="p-5 rounded-3xl border border-border/60 app-panel-fill flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div>
            <h4 className="font-semibold text-base text-foreground">Session History</h4>
            <p className="text-xs text-muted-foreground">
              Complete chronological audit trail. Edit or delete any past session.
            </p>
          </div>

          {/* Search & Filter Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <WorkspaceSearchInput
              value={historySearch}
              onValueChange={(val) => { setHistorySearch(val); setHistoryLimit(30); }}
              placeholder="Search sessions..."
              aria-label="Search sessions"
              variant="compact"
              containerClassName="w-48 sm:w-56"
            />

            <DateField value={historyDate} onChange={(event) => { setHistoryDate(event.target.value); setHistoryLimit(30); }} aria-label="Filter sessions by date" className="px-2.5 py-1 rounded-xl border border-border/60 bg-muted/30 text-xs text-foreground" />

            <select
              value={modeFilter}
              onChange={(e) => { setModeFilter(e.target.value); setHistoryLimit(30); }}
              aria-label="Filter by mode"
              className="px-2.5 py-1 rounded-xl border border-border/60 bg-muted/30 text-xs text-foreground"
            >
              <option value="all">All Modes</option>
              <option value="pomodoro">Pomodoro</option>
              <option value="ultradian">Ultradian</option>
              <option value="flow">Flow</option>
            </select>

            <select
              value={subjectFilter}
              onChange={(e) => { setSubjectFilter(e.target.value); setHistoryLimit(30); }}
              aria-label="Filter by category"
              className="px-2.5 py-1 rounded-xl border border-border/60 bg-muted/30 text-xs text-foreground"
            >
              <option value="all">All categories</option>
              {categoryFilterOptions.map((option) => (
                <option key={option.key} value={option.key}>{option.label}</option>
              ))}
            </select>
          </div>
        </div>

        {/* History List */}
        <div className="flex flex-col gap-2 pt-1 max-h-[500px] overflow-y-auto pr-1">
          {filteredHistory.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-8">
              No sessions found matching your filters.
            </p>
          ) : (
            filteredHistory.slice(0, historyLimit).map((s) => {
              const sessionDate = parseISO(s.startedAt);
              const resolved = resolveCategoryReference(s, categoryIndex);
              return (
                <div
                  key={s.id}
                  className="app-glass-surface group flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-2xl border border-border/50 bg-muted/15 hover:bg-muted/30 transition text-xs"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        s.mode === "ultradian"
                          ? "bg-amber-500/10 text-amber-500"
                          : "bg-primary/10 text-primary"
                      }`}
                    >
                      <Clock className="w-4 h-4" />
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-foreground">
                          {s.taskAttributions?.length ? s.taskAttributions.map(part => part.taskTitle || "Unlinked Focus").join(" → ") : s.taskTitle || "Unlinked Focus"}
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-muted text-muted-foreground border border-border/40">
                          <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: resolved.color }} />
                          <span>{resolved.displayLabel}</span>
                        </span>
                        {s.rating && (
                          <span className="flex items-center text-amber-400 text-[11px] font-bold">
                            {s.rating} ★
                          </span>
                        )}
                        {s.isManual && (
                          <span className="text-[10px] text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded">
                            manual
                          </span>
                        )}
                      </div>

                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {format(sessionDate, "MMM d, yyyy · h:mm a")} · {s.mode}
                      </p>

                      {s.notes && (
                        <p className="text-[11px] text-muted-foreground/90 mt-1 italic line-clamp-1">
                          "{s.notes}"
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                    <span className="font-mono text-sm font-bold text-primary">
                      {formatDurationSeconds(s.durationSeconds)}
                    </span>

                    <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition">
                      <button
                        type="button"
                        onClick={(event) => {
                          setEditOpener(event.currentTarget);
                          setSelectedSessionToEdit(s);
                        }}
                        className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition"
                        title="Edit session"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSession(s.id)}
                        className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg transition"
                        title="Delete session"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
        {filteredHistory.length > 0 && <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground"><span role="status" aria-live="polite">Showing {Math.min(historyLimit, filteredHistory.length)} of {filteredHistory.length}</span>{historyLimit < filteredHistory.length && <button type="button" onClick={() => setHistoryLimit(current => current + 30)} className="rounded-xl border border-border px-3 py-2 font-semibold text-foreground hover:bg-muted">Load more sessions</button>}</div>}
      </div>

      {/* Manual Add Session Modal */}
      <ManualSessionModal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        onSave={onAddSession}
      />

      {/* Edit Session Modal */}
      <EditSessionModal
        session={selectedSessionToEdit}
        anchorElement={editOpener}
        onClose={() => setSelectedSessionToEdit(null)}
        onSave={onEditSession}
        onDelete={onDeleteSession}
      />
    </div>
  );
}
