import { activityDateId } from './activityDay';
import {
  format,
  subDays,
  addDays,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  startOfYear,
  endOfYear,
  eachDayOfInterval,
  isSameDay,
  parseISO,
} from "date-fns";
import type { Category } from "../types/categories";
import { FocusSession } from "../types/focus";
import { buildCategoryLookupIndex, resolveCategoryReference } from "./categoryResolution";

/**
 * Returns the "focus day date string" (yyyy-MM-dd).
 * Per Decision 8 and Rule 11/28: if dayBoundaryHour = 4, times between 00:00 and 03:59:59
 * count as part of the previous calendar date.
 */
export function getFocusDateId(
  dateOrIso: string | Date | number,
  dayBoundaryHour: number = 4
): string {
  const date =
    typeof dateOrIso === "string"
      ? parseISO(dateOrIso)
      : typeof dateOrIso === "number"
      ? new Date(dateOrIso)
      : dateOrIso;

  if (isNaN(date.getTime())) {
    return format(new Date(), "yyyy-MM-dd");
  }

  return activityDateId(date, dayBoundaryHour);
}

/** Focus analytics follow the session clock, independent of an open journal day. */
export function getSessionFocusDayId(session: Pick<FocusSession, 'startedAt'>, dayBoundaryHour: number = 4): string {
  return getFocusDateId(session.startedAt, dayBoundaryHour);
}

export function formatDigitalTimer(seconds: number): string {
  const safeSec = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safeSec / 60);
  const secs = safeSec % 60;
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

export function formatDurationSeconds(seconds: number): string {
  const safeSec = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safeSec / 3600);
  const mins = Math.floor((safeSec % 3600) / 60);

  if (hours > 0 && mins > 0) {
    return `${hours}h ${mins}m`;
  }
  if (hours > 0) {
    return `${hours}h`;
  }
  return `${mins}m`;
}

export function formatDurationMinutes(minutes: number): string {
  return formatDurationSeconds(minutes * 60);
}

export interface StreakStats {
  currentStreak: number;
  longestStreak: number;
  streakDates: string[];
}

export function calculateFocusStreaks(
  sessions: FocusSession[],
  dayBoundaryHour: number = 4
): StreakStats {
  if (!sessions || sessions.length === 0) {
    return { currentStreak: 0, longestStreak: 0, streakDates: [] };
  }

  // Filter to valid focus sessions (only phase === "focus" and duration > 0)
  const focusDaysSet = new Set<string>();
  sessions.forEach((s) => {
    if (s.phase === "focus" && s.durationSeconds >= 60) {
      const dayId = getSessionFocusDayId(s, dayBoundaryHour);
      focusDaysSet.add(dayId);
    }
  });

  const sortedDays = Array.from(focusDaysSet).sort();
  if (sortedDays.length === 0) {
    return { currentStreak: 0, longestStreak: 0, streakDates: [] };
  }

  let longest = 0;
  let currentRun = 0;
  let prevDate: Date | null = null;

  for (const dayStr of sortedDays) {
    const curDate = parseISO(dayStr);
    if (!prevDate) {
      currentRun = 1;
    } else {
      const diffDays = Math.round(
        (curDate.getTime() - prevDate.getTime()) / (1000 * 60 * 60 * 24)
      );
      if (diffDays === 1) {
        currentRun++;
      } else if (diffDays > 1) {
        currentRun = 1;
      }
    }
    if (currentRun > longest) {
      longest = currentRun;
    }
    prevDate = curDate;
  }

  // Check current streak: must include today or yesterday (in focus day terms)
  const todayFocusDate = getFocusDateId(new Date(), dayBoundaryHour);
  const yesterdayFocusDate = format(subDays(parseISO(todayFocusDate), 1), "yyyy-MM-dd");

  let currentStreak = 0;
  if (focusDaysSet.has(todayFocusDate) || focusDaysSet.has(yesterdayFocusDate)) {
    let checkDate = focusDaysSet.has(todayFocusDate)
      ? parseISO(todayFocusDate)
      : parseISO(yesterdayFocusDate);

    while (focusDaysSet.has(format(checkDate, "yyyy-MM-dd"))) {
      currentStreak++;
      checkDate = subDays(checkDate, 1);
    }
  }

  return {
    currentStreak,
    longestStreak: Math.max(longest, currentStreak),
    streakDates: sortedDays,
  };
}

export interface GranularityRange {
  type: "day" | "week" | "month" | "year" | "all";
  startDate: Date;
  endDate: Date;
  label: string;
}

export function getGranularityRange(
  type: "day" | "week" | "month" | "year" | "all",
  anchorDate: Date,
  weekStartsOn: "monday" | "sunday" = "monday",
  dayBoundaryHour: number = 4
): GranularityRange {
  const weekStartOpt = { weekStartsOn: weekStartsOn === "monday" ? 1 : 0 } as const;

  switch (type) {
    case "day": {
      // The navigator selects a calendar date. Applying the study-day boundary
      // to its midnight would silently select the preceding day.
      const start = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate());
      return {
        type: "day",
        startDate: start,
        endDate: start,
        label: format(start, "EEEE, MMMM d, yyyy"),
      };
    }
    case "week": {
      const start = startOfWeek(anchorDate, weekStartOpt);
      const end = endOfWeek(anchorDate, weekStartOpt);
      return {
        type: "week",
        startDate: start,
        endDate: end,
        label: `${format(start, "MMM d")} – ${format(end, "MMM d, yyyy")}`,
      };
    }
    case "month": {
      const start = startOfMonth(anchorDate);
      const end = endOfMonth(anchorDate);
      return {
        type: "month",
        startDate: start,
        endDate: end,
        label: format(start, "MMMM yyyy"),
      };
    }
    case "year": {
      const start = startOfYear(anchorDate);
      const end = endOfYear(anchorDate);
      return {
        type: "year",
        startDate: start,
        endDate: end,
        label: format(start, "yyyy"),
      };
    }
    case "all":
    default: {
      return {
        type: "all",
        startDate: new Date(2020, 0, 1),
        endDate: new Date(2035, 11, 31),
        label: "All Time",
      };
    }
  }
}

export interface FocusMetricsSummary {
  totalFocusSeconds: number;
  totalBreakSeconds: number;
  sessionCount: number;
  completedCount: number;
  abandonedCount: number;
  averageSessionSeconds: number;
  longestSessionSeconds: number;
  completionRate: number; // 0 - 100
  // Previous period comparison
  prevPeriodFocusSeconds: number;
  percentageChange: number; // e.g. +15 or -5
  // Subject & Category breakdown
  subjectMinutes: Record<string, number>;
  categoryMinutes?: Record<string, number>;
  // Mode breakdown
  modeMinutes: Record<string, number>;
  // Hourly distribution (0 to 23)
  hourlyMinutes: number[];
  // Weekday distribution (0 Mon ... 6 Sun)
  weekdayMinutes: number[];
  bestHour: number;
  bestWeekday: string;
}

export function computeFocusMetrics(
  sessions: FocusSession[],
  range: GranularityRange,
  dayBoundaryHour: number = 4,
  allCategories: readonly Category[] = []
): FocusMetricsSummary {
  const categoryIndex = buildCategoryLookupIndex(allCategories);
  const rangeStartId = format(range.startDate, "yyyy-MM-dd");
  const rangeEndId = format(range.endDate, "yyyy-MM-dd");
  const rangeStartMs = range.startDate.getTime();
  const rangeEndMs = new Date(range.endDate).setHours(23, 59, 59, 999);

  // Compute duration of current range to look at previous period
  const durationMs = rangeEndMs - rangeStartMs;
  const prevStartMs = rangeStartMs - durationMs;
  const prevEndMs = rangeStartMs - 1;

  let totalFocusSeconds = 0;
  let totalBreakSeconds = 0;
  let sessionCount = 0;
  let completedCount = 0;
  let abandonedCount = 0;
  let longestSessionSeconds = 0;
  let prevPeriodFocusSeconds = 0;

  const subjectMinutes: Record<string, number> = {};

  const categoryMinutes: Record<string, number> = {};

  const modeMinutes: Record<string, number> = {
    pomodoro: 0,
    ultradian: 0,
  };

  const hourlyMinutes = new Array(24).fill(0);
  const weekdayMinutes = new Array(7).fill(0); // 0 = Mon, 6 = Sun

  sessions.forEach((s) => {
    const sessionDate = parseISO(s.startedAt);
    if (isNaN(sessionDate.getTime())) return;
    const sessionDayId = getSessionFocusDayId(s, dayBoundaryHour);
    const sessionTime = parseISO(sessionDayId).getTime();

    // Prior period calculation
    if (sessionTime >= prevStartMs && sessionTime <= prevEndMs) {
      if (s.phase === "focus") {
        prevPeriodFocusSeconds += s.durationSeconds;
      }
    }

    // Current period
    if (sessionDayId >= rangeStartId && sessionDayId <= rangeEndId) {
      if (s.phase === "focus") {
        totalFocusSeconds += s.durationSeconds;
        sessionCount++;
        if (s.completed) completedCount++;
        else abandonedCount++;

        if (s.durationSeconds > longestSessionSeconds) {
          longestSessionSeconds = s.durationSeconds;
        }

        const mins = Math.round(s.durationSeconds / 60);
        const resolved = resolveCategoryReference(s, categoryIndex);
        subjectMinutes[resolved.key] = (subjectMinutes[resolved.key] || 0) + mins;
        categoryMinutes[resolved.key] = (categoryMinutes[resolved.key] || 0) + mins;

        // Mode breakdown
        const mode = s.mode || "pomodoro";
        modeMinutes[mode] = (modeMinutes[mode] || 0) + mins;

        // Hourly breakdown (using actual starting hour)
        const hour = sessionDate.getHours();
        hourlyMinutes[hour] += mins;

        // Weekday breakdown (0 = Mon, 6 = Sun)
        const dayIdx = (parseISO(sessionDayId).getDay() + 6) % 7;
        weekdayMinutes[dayIdx] += mins;
      } else {
        totalBreakSeconds += s.durationSeconds;
      }
    }
  });

  const averageSessionSeconds =
    sessionCount > 0 ? Math.round(totalFocusSeconds / sessionCount) : 0;
  const completionRate =
    sessionCount > 0 ? Math.round((completedCount / sessionCount) * 100) : 0;

  let percentageChange = 0;
  if (prevPeriodFocusSeconds > 0) {
    percentageChange = Math.round(
      ((totalFocusSeconds - prevPeriodFocusSeconds) / prevPeriodFocusSeconds) * 100
    );
  } else if (totalFocusSeconds > 0) {
    percentageChange = 100;
  }

  // Find best hour
  let maxHourIdx = 9;
  let maxHourVal = -1;
  hourlyMinutes.forEach((val, idx) => {
    if (val > maxHourVal) {
      maxHourVal = val;
      maxHourIdx = idx;
    }
  });

  // Find best weekday
  const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  let maxDayIdx = 0;
  let maxDayVal = -1;
  weekdayMinutes.forEach((val, idx) => {
    if (val > maxDayVal) {
      maxDayVal = val;
      maxDayIdx = idx;
    }
  });

  return {
    totalFocusSeconds,
    totalBreakSeconds,
    sessionCount,
    completedCount,
    abandonedCount,
    averageSessionSeconds,
    longestSessionSeconds,
    completionRate,
    prevPeriodFocusSeconds,
    percentageChange,
    subjectMinutes,
    categoryMinutes,
    modeMinutes,
    hourlyMinutes,
    weekdayMinutes,
    bestHour: maxHourIdx,
    bestWeekday: dayNames[maxDayIdx],
  };
}
