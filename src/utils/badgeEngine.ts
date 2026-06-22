// ─── Badge Engine ────────────────────────────────────────────────────
// Pure function: (reflections, goals) -> { badges, stats }
//
// Nothing here touches Firestore or localStorage. Given the same
// reflections + goals, it always produces the same result — which is
// exactly what makes it safe across devices/browsers with no extra
// sync layer required.

import { differenceInCalendarDays, parseISO } from "date-fns";
import type { ReflectionEntry } from "@/hooks/useReflections";
import type { Goal } from "@/types/goals";
import { BADGE_DEFINITIONS, type BadgeState, type UserStats } from "@/types/badges";

interface Run {
  startDate: string;
  endDate: string;
  length: number;
}

/** Group a sorted-ascending list of yyyy-MM-dd date strings into
 * consecutive-day runs (gap of exactly 1 calendar day continues a run). */
function buildRuns(datesAsc: string[]): Run[] {
  if (datesAsc.length === 0) return [];

  const runs: Run[] = [];
  let runStart = datesAsc[0];
  let runEnd = datesAsc[0];

  for (let i = 1; i < datesAsc.length; i++) {
    const gap = differenceInCalendarDays(parseISO(datesAsc[i]), parseISO(datesAsc[i - 1]));
    if (gap === 1) {
      runEnd = datesAsc[i];
    } else {
      runs.push({ startDate: runStart, endDate: runEnd, length: differenceInCalendarDays(parseISO(runEnd), parseISO(runStart)) + 1 });
      runStart = datesAsc[i];
      runEnd = datesAsc[i];
    }
  }
  runs.push({ startDate: runStart, endDate: runEnd, length: differenceInCalendarDays(parseISO(runEnd), parseISO(runStart)) + 1 });

  return runs;
}

export function computeBadgeState(
  reflections: ReflectionEntry[],
  goals: Goal[]
): { badges: BadgeState[]; stats: UserStats } {
  const sortedAsc = [...reflections].sort((a, b) => a.date.localeCompare(b.date));
  const datesAsc = sortedAsc.map((e) => e.date);
  const totalEntries = sortedAsc.length;

  const runs = buildRuns(datesAsc);
  const longestStreak = runs.reduce((max, r) => Math.max(max, r.length), 0);

  const lastEntryDate = datesAsc.length ? datesAsc[datesAsc.length - 1] : null;
  const today = new Date().toISOString().slice(0, 10);

  let currentStreak = 0;
  if (lastEntryDate) {
    const daysSinceLast = differenceInCalendarDays(parseISO(today), parseISO(lastEntryDate));
    if (daysSinceLast <= 1) {
      currentStreak = runs[runs.length - 1]?.length ?? 0;
    }
  }

  // ── Badge: First Reflection ──────────────────────────────────────
  const firstReflection: BadgeState = {
    ...BADGE_DEFINITIONS[0],
    earned: totalEntries >= 1,
    earnedAt: totalEntries >= 1 ? datesAsc[0] : undefined,
    progress: Math.min(totalEntries, 1),
    target: 1,
  };

  // ── Badge: 7-Day Streak ──────────────────────────────────────────
  const runs7 = runs.filter((r) => r.length >= 7);
  const sevenDayStreak: BadgeState = {
    ...BADGE_DEFINITIONS[1],
    earned: runs7.length > 0,
    earnedAt: runs7.length ? runs7[runs7.length - 1].endDate : undefined,
    progress: runs7.length ? 7 : Math.min(currentStreak, 7),
    target: 7,
    count: runs7.length,
  };

  // ── Badge: 30-Day Master ─────────────────────────────────────────
  const runs30 = runs.filter((r) => r.length >= 30);
  const thirtyDayMaster: BadgeState = {
    ...BADGE_DEFINITIONS[2],
    earned: runs30.length > 0,
    earnedAt: runs30.length ? runs30[runs30.length - 1].endDate : undefined,
    progress: runs30.length ? 30 : Math.min(currentStreak, 30),
    target: 30,
    count: runs30.length,
  };

  // ── Badge: Century Club ──────────────────────────────────────────
  const centuryClub: BadgeState = {
    ...BADGE_DEFINITIONS[3],
    earned: totalEntries >= 100,
    earnedAt: totalEntries >= 100 ? sortedAsc[99].date : undefined,
    progress: Math.min(totalEntries, 100),
    target: 100,
  };

  // ── Badge: Perfect Week (all 3 fields filled, 7 consecutive days) ─
  const perfectDatesAsc = sortedAsc
    .filter((e) => e.wrong.trim() && e.good.trim() && e.improve.trim())
    .map((e) => e.date);
  const perfectRuns = buildRuns(perfectDatesAsc);
  const perfectRuns7 = perfectRuns.filter((r) => r.length >= 7);

  let currentPerfectStreak = 0;
  if (perfectDatesAsc.length) {
    const lastPerfectDate = perfectDatesAsc[perfectDatesAsc.length - 1];
    const daysSince = differenceInCalendarDays(parseISO(today), parseISO(lastPerfectDate));
    if (daysSince <= 1) {
      currentPerfectStreak = perfectRuns[perfectRuns.length - 1]?.length ?? 0;
    }
  }

  const perfectWeek: BadgeState = {
    ...BADGE_DEFINITIONS[4],
    earned: perfectRuns7.length > 0,
    earnedAt: perfectRuns7.length ? perfectRuns7[perfectRuns7.length - 1].endDate : undefined,
    progress: perfectRuns7.length ? 7 : Math.min(currentPerfectStreak, 7),
    target: 7,
    count: perfectRuns7.length,
  };

  // ── Badge: Comeback King (10+ streak, 3+ day break, then resumed) ─
  let comebackCount = 0;
  let comebackEarnedAt: string | undefined;
  for (let i = 0; i < runs.length - 1; i++) {
    const prevRun = runs[i];
    const nextRun = runs[i + 1];
    const gapDays = differenceInCalendarDays(parseISO(nextRun.startDate), parseISO(prevRun.endDate));
    // gapDays === 1 means consecutive (no break). A 3-day break means
    // 3 missed calendar days in between, i.e. gapDays >= 4.
    if (prevRun.length >= 10 && gapDays >= 4) {
      comebackCount++;
      comebackEarnedAt = nextRun.startDate;
    }
  }
  const comebackKing: BadgeState = {
    ...BADGE_DEFINITIONS[5],
    earned: comebackCount > 0,
    earnedAt: comebackEarnedAt,
    progress: comebackCount > 0 ? 1 : 0,
    target: 1,
    count: comebackCount,
  };

  // ── Badge: Night Owl (7 entries created at/after 9 PM) ───────────
  const nightEntries = sortedAsc
    .filter((e) => {
      const d = new Date(e.createdAt);
      return !isNaN(d.getTime()) && d.getHours() >= 21;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const nightOwl: BadgeState = {
    ...BADGE_DEFINITIONS[6],
    earned: nightEntries.length >= 7,
    earnedAt: nightEntries.length >= 7 ? nightEntries[6].date : undefined,
    progress: Math.min(nightEntries.length, 7),
    target: 7,
    count: nightEntries.length,
  };

  // ── Badge: Goal Crusher (any completed goal) ─────────────────────
  const completedGoals = goals
    .filter((g) => g.completed)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const goalCrusher: BadgeState = {
    ...BADGE_DEFINITIONS[7],
    earned: completedGoals.length > 0,
    earnedAt: completedGoals.length ? completedGoals[completedGoals.length - 1].createdAt : undefined,
    progress: completedGoals.length > 0 ? 1 : 0,
    target: 1,
    count: completedGoals.length,
  };

  const badges: BadgeState[] = [
    firstReflection,
    sevenDayStreak,
    thirtyDayMaster,
    centuryClub,
    perfectWeek,
    comebackKing,
    nightOwl,
    goalCrusher,
  ];

  const stats: UserStats = {
    totalEntries,
    currentStreak,
    longestStreak,
    lastEntryDate,
    totalBadgesEarned: badges.filter((b) => b.earned).length,
  };

  return { badges, stats };
}
