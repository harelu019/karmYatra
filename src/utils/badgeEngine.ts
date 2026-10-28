import { differenceInCalendarDays, parseISO } from "date-fns";
import type { ReflectionEntry } from "@/hooks/useReflections";
import type { Goal } from "@/types/goals";
import type { Promise as UserPromise } from "@/types/promises";
import type { SavedAnalysisReport } from "@/types/reports";
import type { FocusSession } from "@/types/focus";
import { getFocusDateId } from "@/utils/focusTime";
import { getLocalTodayId } from "@/utils/localDate";
import { BADGE_DEFINITIONS, type BadgeState, type UserStats } from "@/types/badges";

interface Run {
  startDate: string;
  endDate: string;
  length: number;
}

function buildRuns(datesAsc: string[]): Run[] {
  if (datesAsc.length === 0) return [];

  const runs: Run[] = [];
  let runStart = datesAsc[0];
  let runEnd = datesAsc[0];

  for (let i = 1; i < datesAsc.length; i++) {
    const gap = differenceInCalendarDays(parseISO(datesAsc[i]), parseISO(datesAsc[i - 1]));
    if (gap === 1) {
      runEnd = datesAsc[i];
    } else if (gap > 1) {
      runs.push({
        startDate: runStart,
        endDate: runEnd,
        length: differenceInCalendarDays(parseISO(runEnd), parseISO(runStart)) + 1,
      });
      runStart = datesAsc[i];
      runEnd = datesAsc[i];
    }
  }
  runs.push({
    startDate: runStart,
    endDate: runEnd,
    length: differenceInCalendarDays(parseISO(runEnd), parseISO(runStart)) + 1,
  });

  return runs;
}

export function computeBadgeState(
  reflections: ReflectionEntry[],
  goals: Goal[],
  promises: UserPromise[] = [],
  reports: SavedAnalysisReport[] = [],
  sessions: FocusSession[] = []
): { badges: BadgeState[]; stats: UserStats } {
  const sortedAsc = [...reflections].sort((a, b) => a.date.localeCompare(b.date));
  const datesAsc = sortedAsc.map((e) => e.date);
  const totalEntries = sortedAsc.length;

  const runs = buildRuns(datesAsc);
  const longestStreak = runs.reduce((max, r) => Math.max(max, r.length), 0);
  const lastEntryDate = datesAsc.length ? datesAsc[datesAsc.length - 1] : null;
  const today = getLocalTodayId();

  let currentStreak = 0;
  if (lastEntryDate) {
    const daysSinceLast = differenceInCalendarDays(parseISO(today), parseISO(lastEntryDate));
    if (daysSinceLast <= 1) {
      currentStreak = runs[runs.length - 1]?.length ?? 0;
    }
  }

  const wordCounts = sortedAsc.map((e) => {
    const text = `${e.wrong} ${e.good} ${e.improve}`;
    return text.trim() ? text.split(/\s+/).filter(Boolean).length : 0;
  });
  const maxSingleWordCount = wordCounts.length ? Math.max(...wordCounts) : 0;
  const totalWordCount = wordCounts.reduce((sum, count) => sum + count, 0);

  const weeklyReviewsCount = reports.filter((r) => r.type === 'weekly').length;

  const setbackCount = sortedAsc.filter((e) => e.wrong.trim().length > 0).length;
  const resilientCount = sortedAsc.filter((e) => e.wrong.trim().length > 0 && e.improve.trim().length > 0).length;

  const firstEntryDateStr = datesAsc[0] ?? today;
  const appUsageDays = differenceInCalendarDays(parseISO(today), parseISO(firstEntryDateStr)) + (datesAsc.length ? 1 : 0);

  // ── Focus & Deep Work Computations ──
  const validFocusSessions = sessions.filter(
    (s) => s.phase === "focus" && s.durationSeconds >= 60
  );
  const totalFocusSeconds = validFocusSessions.reduce((sum, s) => sum + s.durationSeconds, 0);
  const totalFocusHours = Math.floor(totalFocusSeconds / 3600);

  // Group focus sessions into unique dates (using 4 AM boundary rule)
  const focusDateSet = new Set(validFocusSessions.map((s) => getFocusDateId(s.startedAt, 4)));
  const focusDatesAsc = Array.from(focusDateSet).sort();
  const focusRuns = buildRuns(focusDatesAsc);
  let focusStreak = 0;
  if (focusDatesAsc.length) {
    const lastFocusDate = focusDatesAsc[focusDatesAsc.length - 1];
    const todayFocusId = getFocusDateId(new Date(), 4);
    const daysDiff = differenceInCalendarDays(parseISO(todayFocusId), parseISO(lastFocusDate));
    if (daysDiff <= 1) {
      focusStreak = focusRuns[focusRuns.length - 1]?.length ?? 0;
    }
  }

  const noviceSessions = validFocusSessions.filter((s) => s.durationSeconds >= 25 * 60).length;
  const deepWorkUltradians = validFocusSessions.filter(
    (s) => s.mode === "ultradian" && s.durationSeconds >= 85 * 60
  ).length;
  const mindfulBreaksCount = sessions.filter(
    (s) =>
      (s.phase === "shortBreak" || s.phase === "longBreak" || s.phase === "recovery") &&
      s.durationSeconds >= 90
  ).length;

  const badges: BadgeState[] = BADGE_DEFINITIONS.map((def) => {
    let earned = false;
    let progress = 0;
    let earnedAt: string | undefined = undefined;

    switch (def.id) {
      case "weekWarrior":
      case "thirtyDayGrind":
      case "unstoppableForce":
        progress = currentStreak;
        earned = progress >= def.target;
        break;
      case "earlyBirdJournal":
        let maxInAWeek = 0;
        for (let i = 0; i < datesAsc.length; i++) {
          const start = parseISO(datesAsc[i]);
          let inWeek = 1;
          for (let j = i + 1; j < datesAsc.length; j++) {
            const diff = differenceInCalendarDays(parseISO(datesAsc[j]), start);
            if (diff < 7) inWeek++;
            else break;
          }
          maxInAWeek = Math.max(maxInAWeek, inWeek);
        }
        progress = maxInAWeek;
        earned = progress >= def.target;
        break;
      case "consistentWriter":
        const last30 = sortedAsc.filter((e) => differenceInCalendarDays(parseISO(today), parseISO(e.date)) <= 30).length;
        progress = last30;
        earned = progress >= def.target;
        break;
      case "centuryClub":
        progress = totalEntries;
        earned = progress >= def.target;
        break;
      case "deepThinker":
        progress = maxSingleWordCount;
        earned = progress >= def.target;
        break;
      case "reflectionMaster":
        progress = totalWordCount;
        earned = progress >= def.target;
        break;

      case "firstGoal":
        progress = goals.length;
        earned = progress >= def.target;
        break;
      case "goalGetter":
        const uniqueHorizons = new Set(goals.map((g) => g.horizon));
        progress = uniqueHorizons.size;
        earned = progress >= def.target;
        break;
      case "firstVictory":
      case "goalMaster":
      case "goalCrusher":
        progress = goals.filter((g) => g.status === 'completed').length;
        earned = progress >= def.target;
        break;
      case "promiseMaker":
        progress = promises.length;
        earned = progress >= def.target;
        break;
      case "promiseKeeper":
      case "promiseLegend":
        progress = promises.filter((p) => p.status === 'completed').length;
        earned = progress >= def.target;
        break;

      case "selfAware":
      case "introspective":
      case "thePhilosopher":
        progress = weeklyReviewsCount;
        earned = progress >= def.target;
        break;
      case "honestReflection":
        progress = setbackCount;
        earned = progress >= def.target;
        break;
      case "resilient":
        progress = resilientCount;
        earned = progress >= def.target;
        break;

      case "first100Days":
      case "halfYearClub":
      case "yearOne":
        progress = appUsageDays;
        earned = progress >= def.target;
        break;
      case "mostGoalsActive":
        progress = goals.filter((g) => g.status === 'active').length;
        earned = progress >= def.target;
        break;
      case "mostPromisesActive":
        progress = promises.filter((p) => p.status === 'active').length;
        earned = progress >= def.target;
        break;

      // ── Focus & Deep Work Badges ──
      case "focusNovice":
        progress = noviceSessions;
        earned = progress >= def.target;
        break;
      case "deepWorkSprint":
        progress = deepWorkUltradians;
        earned = progress >= def.target;
        break;
      case "focusStreak3":
      case "focusStreak7":
        progress = focusStreak;
        earned = progress >= def.target;
        break;
      case "focusHour10":
      case "focusHour50":
      case "focusHour100":
        progress = totalFocusHours;
        earned = progress >= def.target;
        break;
      case "mindfulPacer":
        progress = mindfulBreaksCount;
        earned = progress >= def.target;
        break;
    }

    if (earned) {
      earnedAt = today;
      if (def.category === 'consistency' && datesAsc.length) {
        earnedAt = datesAsc[datesAsc.length - 1];
      } else if (def.category === 'focus' && focusDatesAsc.length) {
        earnedAt = focusDatesAsc[focusDatesAsc.length - 1];
      } else if (def.category === 'goals_promises' && goals.length) {
        const completed = goals.filter((g) => g.status === 'completed');
        if (completed.length) earnedAt = completed[completed.length - 1].completedAt?.slice(0, 10);
      }
    }

    return {
      ...def,
      earned,
      earnedAt,
      progress: Math.min(progress, def.target)
    };
  });

  const totalBadgesEarned = badges.filter((b) => b.earned).length;
  const totalPoints = badges.reduce((sum, b) => sum + (b.earned ? b.points : 0), 0);

  const stats: UserStats = {
    totalEntries,
    currentStreak,
    longestStreak,
    lastEntryDate,
    totalBadgesEarned,
    totalPoints,
    totalFocusSeconds,
    focusStreak,
  };

  return { badges, stats };
}
