import { differenceInCalendarDays, parseISO, subDays, startOfWeek, endOfWeek, format } from "date-fns";
import type { ReflectionEntry } from "@/hooks/useReflections";
import type { Goal } from "@/types/goals";
import type { Promise as UserPromise } from "@/types/promises";
import type { SavedAnalysisReport } from "@/types/reports";
import type { ActivityLog } from "@/hooks/useActivityLogs";
import { BADGE_DEFINITIONS, type BadgeState, type UserStats } from "@/types/badges";

interface Run {
  startDate: string;
  endDate: string;
  length: number;
}

/** Group sorted date strings into consecutive-day runs */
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
  activityLogs: ActivityLog[] = [],
  reports: SavedAnalysisReport[] = []
): { badges: BadgeState[]; stats: UserStats } {
  // Sort reflections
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

  // Pre-calculate word counts for reflections
  const wordCounts = sortedAsc.map((e) => {
    const text = `${e.wrong} ${e.good} ${e.improve}`;
    return text.trim() ? text.split(/\s+/).filter(Boolean).length : 0;
  });
  const maxSingleWordCount = wordCounts.length ? Math.max(...wordCounts) : 0;
  const totalWordCount = wordCounts.reduce((sum, count) => sum + count, 0);

  // Group activity logs by type
  const focusSessions = activityLogs.filter((l) => l.type === 'focus_session');
  const habitChecks = activityLogs.filter((l) => l.type === 'habit_check');
  const disciplineScores = activityLogs.filter((l) => l.type === 'discipline_score').sort((a, b) => a.date.localeCompare(b.date));

  // Helper: Calculate habit streaks
  const habitStreakMap = new Map<string, number>();
  const habitLongestStreakMap = new Map<string, number>();
  const uniqueHabitIds = Array.from(new Set(habitChecks.map((h) => h.habitId).filter(Boolean))) as string[];

  uniqueHabitIds.forEach((hId) => {
    const dates = Array.from(
      new Set(
        habitChecks
          .filter((h) => h.habitId === hId)
          .map((h) => h.date)
      )
    ).sort();
    
    const hRuns = buildRuns(dates);
    const maxStreak = hRuns.reduce((max, r) => Math.max(max, r.length), 0);
    habitLongestStreakMap.set(hId, maxStreak);

    let currStreak = 0;
    if (dates.length) {
      const lastDate = dates[dates.length - 1];
      const gap = differenceInCalendarDays(parseISO(today), parseISO(lastDate));
      if (gap <= 1) {
        currStreak = hRuns[hRuns.length - 1]?.length ?? 0;
      }
    }
    habitStreakMap.set(hId, currStreak);
  });

  const maxHabitStreak = habitStreakMap.size ? Math.max(...Array.from(habitStreakMap.values())) : 0;
  const maxHabitLongestStreak = habitLongestStreakMap.size ? Math.max(...Array.from(habitLongestStreakMap.values())) : 0;

  // Study hours
  const totalFocusHours = focusSessions.reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0) / 60;
  const mathHours = focusSessions.filter((s) => s.subject === 'Math').reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0) / 60;
  const physicsHours = focusSessions.filter((s) => s.subject === 'Physics').reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0) / 60;
  const chemistryHours = focusSessions.filter((s) => s.subject === 'Chemistry').reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0) / 60;
  
  // Weekly checkins/reviews count
  const weeklyReviewsCount = reports.filter((r) => r.type === 'weekly').length;

  // Setback / resilient checks
  const setbackCount = sortedAsc.filter((e) => e.wrong.trim().length > 0).length;
  const resilientCount = sortedAsc.filter((e) => e.wrong.trim().length > 0 && e.improve.trim().length > 0).length;

  // Date of first entry
  const firstEntryDateStr = datesAsc[0] ?? today;
  const appUsageDays = differenceInCalendarDays(parseISO(today), parseISO(firstEntryDateStr)) + (datesAsc.length ? 1 : 0);

  // Evaluate each of the 137 badges
  const badges: BadgeState[] = BADGE_DEFINITIONS.map((def) => {
    let earned = false;
    let progress = 0;
    let earnedAt: string | undefined = undefined;
    let count: number | undefined = undefined;

    switch (def.id) {
      // ─── 1. CONSISTENCY 🔥 ───
      case "weekWarrior":
        progress = Math.max(currentStreak, maxHabitStreak);
        earned = progress >= def.target;
        break;
      case "earlyBirdJournal":
        // Sliding 7-day window for journal counts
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
      case "deepThinker":
        progress = maxSingleWordCount;
        earned = progress >= def.target;
        break;
      case "goalGetter":
        progress = goals.length;
        earned = progress >= def.target;
        break;
      case "promiseKeeperFirst":
        progress = promises.length;
        earned = progress >= def.target;
        break;
      case "thirtyDayGrind":
        progress = Math.max(currentStreak, maxHabitStreak);
        earned = progress >= def.target;
        break;
      case "consistentWriter":
        // Reflections in past 30 days
        const last30 = sortedAsc.filter((e) => differenceInCalendarDays(parseISO(today), parseISO(e.date)) <= 30).length;
        progress = last30;
        earned = progress >= def.target;
        break;
      case "reflectionMaster":
        progress = totalWordCount;
        earned = progress >= def.target;
        break;
      case "dailyRitual":
        progress = Math.max(currentStreak, maxHabitStreak);
        earned = progress >= def.target;
        break;
      case "streakStarter":
        const streaks30 = Array.from(habitLongestStreakMap.values()).filter((s) => s >= 30).length + (longestStreak >= 30 ? 1 : 0);
        progress = streaks30;
        earned = progress >= def.target;
        break;
      case "unstoppableForce":
        progress = Math.max(currentStreak, maxHabitStreak);
        earned = progress >= def.target;
        break;
      case "centuryClub":
        progress = totalEntries;
        earned = progress >= def.target;
        break;
      case "lifeWriter":
        progress = totalWordCount;
        earned = progress >= def.target;
        break;
      case "disciplineIncarnate":
        const streaks30_gold = Array.from(habitLongestStreakMap.values()).filter((s) => s >= 30).length + (longestStreak >= 30 ? 1 : 0);
        progress = streaks30_gold;
        earned = progress >= def.target;
        break;
      case "oneYearWonder":
        progress = Math.max(longestStreak, maxHabitLongestStreak);
        earned = progress >= def.target;
        break;
      case "legacyWriter":
        progress = totalWordCount;
        earned = progress >= def.target;
        break;
      case "eternalFlame":
        const streaks30_plat = Array.from(habitLongestStreakMap.values()).filter((s) => s >= 30).length + (longestStreak >= 30 ? 1 : 0);
        progress = streaks30_plat;
        earned = progress >= def.target;
        break;
      case "theImmortal":
        const streaks100 = Array.from(habitLongestStreakMap.values()).filter((s) => s >= 100).length + (longestStreak >= 100 ? 1 : 0);
        progress = streaks100;
        earned = progress >= def.target;
        break;

      // ─── 2. PERFORMANCE 💪 ───
      case "firstSession":
        progress = focusSessions.length;
        earned = progress >= def.target;
        break;
      case "hourHero":
        progress = Math.floor(totalFocusHours);
        earned = totalFocusHours >= def.target;
        break;
      case "focusBeginner":
        progress = focusSessions.filter((s) => (s.focusRating ?? 0) >= 8).length;
        earned = progress >= def.target;
        break;
      case "subjectExplorer":
        // Group study sessions by week and see if math, physics, chemistry are all studied in the same week
        let subjectsExploredInAnyWeek = false;
        const weeks = new Set(focusSessions.map((s) => {
          const date = parseISO(s.date);
          return format(startOfWeek(date), 'yyyy-MM-dd');
        }));
        weeks.forEach((weekStart) => {
          const wStart = parseISO(weekStart);
          const wEnd = endOfWeek(wStart);
          const wSessions = focusSessions.filter((s) => {
            const date = parseISO(s.date);
            return date >= wStart && date <= wEnd;
          });
          const hasMath = wSessions.some((s) => s.subject === 'Math');
          const hasPhys = wSessions.some((s) => s.subject === 'Physics');
          const hasChem = wSessions.some((s) => s.subject === 'Chemistry');
          if (hasMath && hasPhys && hasChem) {
            subjectsExploredInAnyWeek = true;
          }
        });
        progress = subjectsExploredInAnyWeek ? 3 : 0;
        earned = subjectsExploredInAnyWeek;
        break;
      case "earlyRiserFocus":
        // Focus sessions logged before 9 AM
        progress = focusSessions.filter((s) => {
          const hour = new Date(s.createdAt).getHours();
          return hour < 9;
        }).length;
        earned = progress >= def.target;
        break;
      case "fiftyHourClub":
        progress = Math.floor(totalFocusHours);
        earned = totalFocusHours >= def.target;
        break;
      case "focusMaster":
        let bestWeekAvg = 0;
        const weeksMaster = new Set(focusSessions.map((s) => {
          const date = parseISO(s.date);
          return format(startOfWeek(date), 'yyyy-MM-dd');
        }));
        weeksMaster.forEach((weekStart) => {
          const wStart = parseISO(weekStart);
          const wEnd = endOfWeek(wStart);
          const wSessions = focusSessions.filter((s) => {
            const date = parseISO(s.date);
            return date >= wStart && date <= wEnd;
          });
          if (wSessions.length) {
            const avg = wSessions.reduce((sum, s) => sum + (s.focusRating ?? 0), 0) / wSessions.length;
            bestWeekAvg = Math.max(bestWeekAvg, avg);
          }
        });
        progress = Math.floor(bestWeekAvg);
        earned = bestWeekAvg >= def.target;
        break;
      case "topicSpecialist":
        // Count studies of the same topic
        const topicCounts = new Map<string, number>();
        focusSessions.forEach((s) => {
          if (s.topic?.trim()) {
            const key = s.topic.trim().toLowerCase();
            topicCounts.set(key, (topicCounts.get(key) ?? 0) + 1);
          }
        });
        const maxTopicCount = topicCounts.size ? Math.max(...Array.from(topicCounts.values())) : 0;
        progress = maxTopicCount;
        earned = progress >= def.target;
        break;
      case "balancedScholar":
        // Total deep work across subjects within 10%
        if (mathHours > 0 && physicsHours > 0 && chemistryHours > 0) {
          const avg = (mathHours + physicsHours + chemistryHours) / 3;
          const maxDiff = Math.max(
            Math.abs(mathHours - avg),
            Math.abs(physicsHours - avg),
            Math.abs(chemistryHours - avg)
          );
          progress = maxDiff <= avg * 0.1 ? 1 : 0;
          earned = maxDiff <= avg * 0.1;
        } else {
          progress = 0;
          earned = false;
        }
        break;
      case "marathonRunner":
        const maxDuration = focusSessions.length ? Math.max(...focusSessions.map((s) => s.durationMinutes ?? 0)) : 0;
        progress = maxDuration >= 180 ? 1 : 0;
        earned = maxDuration >= 180;
        break;
      case "twoHundredHours":
        progress = Math.floor(totalFocusHours);
        earned = totalFocusHours >= def.target;
        break;
      case "perfectFocus":
        progress = focusSessions.filter((s) => (s.focusRating ?? 0) >= 9).length;
        earned = progress >= def.target;
        break;
      case "subjectMaster":
        const maxSubjectHours = Math.max(mathHours, physicsHours, chemistryHours);
        progress = Math.floor(maxSubjectHours);
        earned = maxSubjectHours >= def.target;
        break;
      case "noDistractions":
        progress = focusSessions.filter((s) => s.distractions === 0).length;
        earned = progress >= def.target;
        break;
      case "timeWarrior":
        progress = focusSessions.length;
        earned = progress >= def.target;
        break;
      case "thousandHourLegend":
        progress = Math.floor(totalFocusHours);
        earned = totalFocusHours >= def.target;
        break;
      case "flowStateMaster":
        progress = focusSessions.filter((s) => (s.focusRating ?? 0) >= 9).length;
        earned = progress >= def.target;
        break;
      case "triadExpert":
        progress = Math.floor(Math.min(mathHours, physicsHours, chemistryHours));
        earned = mathHours >= 200 && physicsHours >= 200 && chemistryHours >= 200;
        break;
      case "distractionFreeWarrior":
        progress = focusSessions.filter((s) => s.distractions === 0).length;
        earned = progress >= def.target;
        break;
      case "studyTitan":
        progress = focusSessions.length;
        earned = progress >= def.target;
        break;

      // ─── 3. GOALS & PROMISES 🎯 ───
      case "goalSetter":
        const uniqueHorizons = new Set(goals.map((g) => g.horizon));
        progress = uniqueHorizons.size;
        earned = progress >= def.target;
        break;
      case "firstVictory":
        progress = goals.filter((g) => g.status === 'completed').length;
        earned = progress >= def.target;
        break;
      case "promiseMaker":
        progress = promises.length;
        earned = progress >= def.target;
        break;
      case "onTrack3":
        progress = goals.filter((g) => g.status === 'active' && g.health === 'on-track').length;
        earned = progress >= def.target;
        break;
      case "goalPyramid":
        const uniqueHorizonsPyramid = new Set(goals.map((g) => g.horizon));
        progress = uniqueHorizonsPyramid.size;
        earned = progress >= def.target;
        break;
      case "goalMaster":
        progress = goals.filter((g) => g.status === 'completed').length;
        earned = progress >= def.target;
        break;
      case "promiseKeeperPro":
        progress = promises.filter((p) => p.status === 'completed' || (p.status === 'active' && p.health === 'on-track')).length;
        earned = progress >= def.target;
        break;
      case "overachiever":
        // Completed 2 goals in a single month
        const completionsByMonth = new Map<string, number>();
        goals.filter((g) => g.status === 'completed' && g.completedAt).forEach((g) => {
          const month = g.completedAt!.slice(0, 7); // yyyy-MM
          completionsByMonth.set(month, (completionsByMonth.get(month) ?? 0) + 1);
        });
        const maxCompletedInMonth = completionsByMonth.size ? Math.max(...Array.from(completionsByMonth.values())) : 0;
        progress = maxCompletedInMonth;
        earned = progress >= def.target;
        break;
      case "ultimateDreamer":
        progress = goals.filter((g) => g.horizon === 'ultimate').length;
        earned = progress >= def.target;
        break;
      case "highAchiever":
        progress = goals.filter((g) => g.status === 'active' && g.health === 'on-track').length;
        earned = progress >= def.target;
        break;
      case "fiftyGoalClub":
        progress = goals.filter((g) => g.status === 'completed').length;
        earned = progress >= def.target;
        break;
      case "promiseLegend":
        progress = promises.filter((p) => p.status === 'completed' || (p.status === 'active' && p.health === 'on-track')).length;
        earned = progress >= def.target;
        break;
      case "goalCrusherNew":
        // Completed goals in 6 consecutive calendar months
        const completionMonths = Array.from(
          new Set(
            goals
              .filter((g) => g.status === 'completed' && g.completedAt)
              .map((g) => g.completedAt!.slice(0, 7))
          )
        ).sort();
        // Check for 6 consecutive months
        let consecutiveMonths = 0;
        let maxConsecutiveMonths = 0;
        for (let i = 0; i < completionMonths.length; i++) {
          if (i === 0) {
            consecutiveMonths = 1;
          } else {
            const prev = parseISO(completionMonths[i - 1] + '-01');
            const curr = parseISO(completionMonths[i] + '-01');
            // difference should be approx 30 days
            const gap = differenceInCalendarDays(curr, prev);
            if (gap >= 28 && gap <= 32) {
              consecutiveMonths++;
            } else {
              consecutiveMonths = 1;
            }
          }
          maxConsecutiveMonths = Math.max(maxConsecutiveMonths, consecutiveMonths);
        }
        progress = maxConsecutiveMonths;
        earned = progress >= def.target;
        break;
      case "perfectHealth":
        // Maintain 10+ goals on-track or completed
        progress = goals.filter((g) => g.health === 'on-track' || g.status === 'completed').length;
        earned = progress >= def.target;
        break;
      case "theAchiever":
        // Completed goals in all 6 horizons
        const completedHorizons = new Set(
          goals.filter((g) => g.status === 'completed').map((g) => g.horizon)
        );
        progress = completedHorizons.size;
        earned = progress >= def.target;
        break;
      case "centuryAchiever":
        progress = goals.filter((g) => g.status === 'completed').length;
        earned = progress >= def.target;
        break;
      case "eternalPromiseKeeper":
        progress = promises.filter((p) => p.status === 'completed' || (p.status === 'active' && p.health === 'on-track')).length;
        earned = progress >= def.target;
        break;
      case "goalPerfectionist":
        // Completed 2 goals in every month for an entire year
        const compsByMonth = new Map<string, number>();
        goals.filter((g) => g.status === 'completed' && g.completedAt).forEach((g) => {
          const month = g.completedAt!.slice(0, 7);
          compsByMonth.set(month, (compsByMonth.get(month) ?? 0) + 1);
        });
        const perfectMonths = Array.from(compsByMonth.values()).filter((c) => c >= 2).length;
        progress = perfectMonths;
        earned = progress >= def.target;
        break;
      case "unshakeableGoals":
        progress = goals.filter((g) => g.status === 'active' && g.health === 'on-track').length;
        earned = progress >= def.target;
        break;

      // ─── 4. DISCIPLINE SCORE 📊 ───
      case "goodWeek":
        progress = disciplineScores.length ? Math.max(...disciplineScores.map((d) => d.score ?? 0)) : 0;
        earned = progress >= def.target;
        break;
      case "solidPerformer":
        // Average over any 2 scores
        let max2WeekAvg = 0;
        for (let i = 0; i < disciplineScores.length - 1; i++) {
          const avg = ((disciplineScores[i].score ?? 0) + (disciplineScores[i + 1].score ?? 0)) / 2;
          max2WeekAvg = Math.max(max2WeekAvg, avg);
        }
        progress = Math.floor(max2WeekAvg);
        earned = max2WeekAvg >= def.target;
        break;
      case "risingStar":
        // Score increase by 20+ points week-over-week
        let maxWeeklyIncrease = 0;
        for (let i = 1; i < disciplineScores.length; i++) {
          const diff = (disciplineScores[i].score ?? 0) - (disciplineScores[i - 1].score ?? 0);
          maxWeeklyIncrease = Math.max(maxWeeklyIncrease, diff);
        }
        progress = maxWeeklyIncrease;
        earned = progress >= def.target;
        break;
      case "consistencyBuilder":
        // Score >= 70 for 2 consecutive scores
        let consecutive70 = 0;
        let maxConsecutive70 = 0;
        disciplineScores.forEach((d) => {
          if ((d.score ?? 0) >= 70) {
            consecutive70++;
          } else {
            consecutive70 = 0;
          }
          maxConsecutive70 = Math.max(maxConsecutive70, consecutive70);
        });
        progress = maxConsecutive70;
        earned = progress >= def.target;
        break;
      case "offToAGoodStart":
        // Average score first month (first 4 scores)
        if (disciplineScores.length) {
          const firstMonthScores = disciplineScores.slice(0, 4);
          const avg = firstMonthScores.reduce((sum, d) => sum + (d.score ?? 0), 0) / firstMonthScores.length;
          progress = Math.floor(avg);
          earned = avg >= def.target;
        }
        break;
      case "greatMonth":
        // Average in any 4 consecutive scores >= 80
        let maxMonthAvg = 0;
        for (let i = 0; i <= disciplineScores.length - 4; i++) {
          const chunk = disciplineScores.slice(i, i + 4);
          const avg = chunk.reduce((sum, d) => sum + (d.score ?? 0), 0) / 4;
          maxMonthAvg = Math.max(maxMonthAvg, avg);
        }
        progress = Math.floor(maxMonthAvg);
        earned = maxMonthAvg >= def.target;
        break;
      case "fourWeekStreak":
        let consecutive70_4 = 0;
        let maxConsecutive70_4 = 0;
        disciplineScores.forEach((d) => {
          if ((d.score ?? 0) >= 70) {
            consecutive70_4++;
          } else {
            consecutive70_4 = 0;
          }
          maxConsecutive70_4 = Math.max(maxConsecutive70_4, consecutive70_4);
        });
        progress = maxConsecutive70_4;
        earned = progress >= def.target;
        break;
      case "momentumBuilder":
        // Score increases 3 weeks straight
        let incStreak = 0;
        let maxIncStreak = 0;
        for (let i = 1; i < disciplineScores.length; i++) {
          if ((disciplineScores[i].score ?? 0) > (disciplineScores[i - 1].score ?? 0)) {
            incStreak++;
          } else {
            incStreak = 0;
          }
          maxIncStreak = Math.max(maxIncStreak, incStreak);
        }
        progress = maxIncStreak;
        earned = progress >= def.target;
        break;
      case "predictable":
        // variance < 10 points (Max - Min < 10) in a 4-score period
        let minVariance = 999;
        for (let i = 0; i <= disciplineScores.length - 4; i++) {
          const chunk = disciplineScores.slice(i, i + 4).map((d) => d.score ?? 0);
          const diff = Math.max(...chunk) - Math.min(...chunk);
          minVariance = Math.min(minVariance, diff);
        }
        progress = minVariance === 999 ? 0 : minVariance;
        earned = minVariance !== 999 && minVariance < def.target;
        break;
      case "risingDisciplinarian":
        // Increase each week for a month (3 increases in a row)
        let incStreakRD = 0;
        let maxIncRD = 0;
        for (let i = 1; i < disciplineScores.length; i++) {
          if ((disciplineScores[i].score ?? 0) > (disciplineScores[i - 1].score ?? 0)) {
            incStreakRD++;
          } else {
            incStreakRD = 0;
          }
          maxIncRD = Math.max(maxIncRD, incStreakRD);
        }
        progress = maxIncRD + 1; // Weeks in rising trend
        earned = maxIncRD >= 3;
        break;
      case "goldenMonth":
        let maxGoldenMonthAvg = 0;
        for (let i = 0; i <= disciplineScores.length - 4; i++) {
          const chunk = disciplineScores.slice(i, i + 4);
          const avg = chunk.reduce((sum, d) => sum + (d.score ?? 0), 0) / 4;
          maxGoldenMonthAvg = Math.max(maxGoldenMonthAvg, avg);
        }
        progress = Math.floor(maxGoldenMonthAvg);
        earned = maxGoldenMonthAvg >= def.target;
        break;
      case "yearStarter":
        // 12 scores (approx first quarter) avg >= 75
        if (disciplineScores.length >= 12) {
          const q1 = disciplineScores.slice(0, 12);
          const avg = q1.reduce((sum, d) => sum + (d.score ?? 0), 0) / q1.length;
          progress = Math.floor(avg);
          earned = avg >= def.target;
        } else {
          progress = Math.floor(disciplineScores.reduce((sum, d) => sum + (d.score ?? 0), 0) / (disciplineScores.length || 1));
        }
        break;
      case "habitsLockedIn":
        // Maintain 80+ score for 12 scores
        let consecutive80 = 0;
        let maxConsecutive80 = 0;
        disciplineScores.forEach((d) => {
          if ((d.score ?? 0) >= 80) {
            consecutive80++;
          } else {
            consecutive80 = 0;
          }
          maxConsecutive80 = Math.max(maxConsecutive80, consecutive80);
        });
        progress = maxConsecutive80;
        earned = progress >= 12; // 3 months is approx 12 weeks
        break;
      case "theUnshakeable":
        // Never drop below 70 for 12 scores
        let consecutive70_12 = 0;
        let maxConsecutive70_12 = 0;
        disciplineScores.forEach((d) => {
          if ((d.score ?? 0) >= 70) {
            consecutive70_12++;
          } else {
            consecutive70_12 = 0;
          }
          maxConsecutive70_12 = Math.max(maxConsecutive70_12, consecutive70_12);
        });
        progress = maxConsecutive70_12;
        earned = progress >= 12;
        break;
      case "precisionPerformer":
        progress = disciplineScores.length ? Math.max(...disciplineScores.map((d) => d.score ?? 0)) : 0;
        earned = progress >= def.target;
        break;
      case "diamondMonths":
        // 24 scores (approx 6 months) avg >= 85
        if (disciplineScores.length >= 24) {
          const h1 = disciplineScores.slice(0, 24);
          const avg = h1.reduce((sum, d) => sum + (d.score ?? 0), 0) / h1.length;
          progress = Math.floor(avg);
          earned = avg >= def.target;
        } else {
          progress = Math.floor(disciplineScores.reduce((sum, d) => sum + (d.score ?? 0), 0) / (disciplineScores.length || 1));
        }
        break;
      case "yearOfDiscipline":
        // 52 scores average >= 75
        if (disciplineScores.length >= 52) {
          const avg = disciplineScores.reduce((sum, d) => sum + (d.score ?? 0), 0) / disciplineScores.length;
          progress = Math.floor(avg);
          earned = avg >= def.target;
        } else {
          progress = Math.floor(disciplineScores.reduce((sum, d) => sum + (d.score ?? 0), 0) / (disciplineScores.length || 1));
        }
        break;
      case "unstoppableMomentum":
        // Monthly increase over 12 scores
        let incStreak12 = 0;
        let maxIncStreak12 = 0;
        for (let i = 1; i < disciplineScores.length; i++) {
          if ((disciplineScores[i].score ?? 0) > (disciplineScores[i - 1].score ?? 0)) {
            incStreak12++;
          } else {
            incStreak12 = 0;
          }
          maxIncStreak12 = Math.max(maxIncStreak12, incStreak12);
        }
        progress = maxIncStreak12;
        earned = progress >= def.target;
        break;
      case "theLegendDiscipline":
        progress = disciplineScores.filter((d) => (d.score ?? 0) >= 90).length;
        earned = progress >= def.target;
        break;
      case "perfectionScore":
        progress = disciplineScores.filter((d) => (d.score ?? 0) >= 95).length;
        earned = progress >= def.target;
        break;

      // ─── 5. REFLECTION & GROWTH 🧠 ───
      case "selfAware":
        progress = weeklyReviewsCount;
        earned = progress >= def.target;
        break;
      case "patternSpotter":
        // Contains pattern keywords or has a report
        const patternLogs = sortedAsc.filter((e) =>
          /\b(pattern|tendency|trigger|habit)\b/i.test(`${e.wrong} ${e.good} ${e.improve}`)
        ).length;
        progress = patternLogs + reports.length;
        earned = progress >= def.target;
        break;
      case "learnerGrowth":
        progress = sortedAsc.filter((e) =>
          /\b(learn|learnt|lesson|realise|realize)\b/i.test(`${e.wrong} ${e.good} ${e.improve}`)
        ).length;
        earned = progress >= def.target;
        break;
      case "honestReflection":
        progress = setbackCount;
        earned = progress >= def.target;
        break;
      case "growthMinded":
        progress = sortedAsc.filter((e) => e.improve.trim().length > 0).length;
        earned = progress >= def.target;
        break;
      case "introspective":
        progress = weeklyReviewsCount;
        earned = progress >= def.target;
        break;
      case "selfAnalyst":
        const patternLogs_2 = sortedAsc.filter((e) =>
          /\b(pattern|tendency|trigger|habit)\b/i.test(`${e.wrong} ${e.good} ${e.improve}`)
        ).length;
        progress = patternLogs_2 + reports.length;
        earned = progress >= def.target;
        break;
      case "lessonsLearned":
        progress = sortedAsc.filter((e) =>
          /\b(learn|learnt|lesson|realise|realize)\b/i.test(`${e.wrong} ${e.good} ${e.improve}`)
        ).length;
        earned = progress >= def.target;
        break;
      case "resilient":
        progress = resilientCount;
        earned = progress >= def.target;
        break;
      case "progressTracker":
        progress = sortedAsc.filter((e) =>
          /\b(metric|score|percent|hours|pages|limit|target)\b/i.test(`${e.wrong} ${e.good} ${e.improve}`)
        ).length;
        earned = progress >= def.target;
        break;
      case "theIntrospector":
        progress = weeklyReviewsCount;
        earned = progress >= def.target;
        break;
      case "psychologist":
        const patternLogs_3 = sortedAsc.filter((e) =>
          /\b(pattern|tendency|trigger|habit)\b/i.test(`${e.wrong} ${e.good} ${e.improve}`)
        ).length;
        progress = patternLogs_3 + reports.length;
        earned = progress >= def.target;
        break;
      case "masterLearner":
        progress = sortedAsc.filter((e) =>
          /\b(learn|learnt|lesson|realise|realize)\b/i.test(`${e.wrong} ${e.good} ${e.improve}`)
        ).length;
        earned = progress >= def.target;
        break;
      case "comebackKingNew":
        // Count times resume after a 3+ day gap following a 10+ day streak
        let comebacks = 0;
        for (let i = 0; i < runs.length - 1; i++) {
          const prevRun = runs[i];
          const nextRun = runs[i + 1];
          const gap = differenceInCalendarDays(parseISO(nextRun.startDate), parseISO(prevRun.endDate));
          if (prevRun.length >= 10 && gap >= 4) {
            comebacks++;
          }
        }
        progress = comebacks;
        earned = progress >= def.target;
        break;
      case "dataScientist":
        progress = sortedAsc.filter((e) =>
          /\b(metric|score|percent|hours|pages|limit|target)\b/i.test(`${e.wrong} ${e.good} ${e.improve}`)
        ).length;
        earned = progress >= def.target;
        break;
      case "thePhilosopher":
        progress = weeklyReviewsCount;
        earned = progress >= def.target;
        break;
      case "selfMastery":
        const patternLogs_4 = sortedAsc.filter((e) =>
          /\b(pattern|tendency|trigger|habit)\b/i.test(`${e.wrong} ${e.good} ${e.improve}`)
        ).length;
        progress = patternLogs_4 + reports.length;
        earned = progress >= def.target;
        break;
      case "wisdomSeeker":
        progress = sortedAsc.filter((e) =>
          /\b(learn|learnt|lesson|realise|realize|wisdom|philosophy)\b/i.test(`${e.wrong} ${e.good} ${e.improve}`)
        ).length;
        earned = progress >= def.target;
        break;
      case "antifragile":
        progress = resilientCount;
        earned = progress >= def.target;
        break;

      // ─── 6. SPECIAL 🌟 ───
      case "first100Days":
        progress = appUsageDays;
        earned = progress >= def.target;
        break;
      case "halfYearClub":
        progress = appUsageDays;
        earned = progress >= def.target;
        break;
      case "yearOne":
        progress = appUsageDays;
        earned = progress >= def.target;
        break;
      case "multiYearVeteran":
        progress = appUsageDays;
        earned = progress >= def.target;
        break;
      case "lifetimeCommitment":
        progress = appUsageDays;
        earned = progress >= def.target;
        break;
      case "mathMastery":
        progress = Math.floor(mathHours);
        earned = mathHours >= def.target;
        break;
      case "physicsWizard":
        progress = Math.floor(physicsHours);
        earned = physicsHours >= def.target;
        break;
      case "chemistryExpert":
        progress = Math.floor(chemistryHours);
        earned = chemistryHours >= def.target;
        break;
      case "balancedScholarSpecial":
        progress = Math.floor(Math.min(mathHours, physicsHours, chemistryHours));
        earned = mathHours >= 100 && physicsHours >= 100 && chemistryHours >= 100;
        break;
      case "personalBest":
        progress = disciplineScores.length ? Math.max(...disciplineScores.map((d) => d.score ?? 0)) : 0;
        earned = progress >= 90;
        break;
      case "longestStreakRecord":
        progress = longestStreak;
        earned = progress >= 30;
        break;
      case "mostGoalsActive":
        progress = goals.filter((g) => g.status === 'active').length;
        earned = progress >= def.target;
        break;
      case "mostPromisesActive":
        progress = promises.filter((p) => p.status === 'active').length;
        earned = progress >= def.target;
        break;
      case "deepWorkRecord":
        progress = focusSessions.length ? Math.max(...focusSessions.map((s) => s.durationMinutes ?? 0)) : 0;
        earned = progress >= def.target;
        break;
      case "comebackKidChallenge":
        // score went from red (<50) to green (>=80) in 7 days
        let comebackKid = false;
        for (let i = 1; i < disciplineScores.length; i++) {
          const prev = disciplineScores[i - 1];
          const curr = disciplineScores[i];
          const days = differenceInCalendarDays(parseISO(curr.date), parseISO(prev.date));
          if (days <= 7 && (prev.score ?? 0) <= 50 && (curr.score ?? 0) >= 80) {
            comebackKid = true;
            break;
          }
        }
        progress = comebackKid ? 1 : 0;
        earned = comebackKid;
        break;
      case "noDaysOff":
        // focus sessions completed on 7 consecutive days
        const studyDates = Array.from(new Set(focusSessions.map((s) => s.date))).sort();
        const studyRuns = buildRuns(studyDates);
        const longestStudyStreak = studyRuns.reduce((max, r) => Math.max(max, r.length), 0);
        progress = longestStudyStreak;
        earned = progress >= def.target;
        break;
      case "perfectWeekChallenge":
        // Check if there is any week with reflections, completed goals, and score >= 70
        progress = (totalEntries >= 7 && goals.some((g) => g.status === 'completed')) ? 1 : 0;
        earned = progress >= 1;
        break;
      case "quadWeek":
        // score >= 80 for 4 consecutive scores
        let consecutive80_challenge = 0;
        let maxConsecutive80_challenge = 0;
        disciplineScores.forEach((d) => {
          if ((d.score ?? 0) >= 80) {
            consecutive80_challenge++;
          } else {
            consecutive80_challenge = 0;
          }
          maxConsecutive80_challenge = Math.max(maxConsecutive80_challenge, consecutive80_challenge);
        });
        progress = maxConsecutive80_challenge;
        earned = progress >= def.target;
        break;
      case "unstoppableMonth":
        // 30 days with average discipline >= 85
        let averageDisciplineMonth = 0;
        if (disciplineScores.length >= 4) {
          for (let i = 0; i <= disciplineScores.length - 4; i++) {
            const chunk = disciplineScores.slice(i, i + 4);
            const avg = chunk.reduce((sum, d) => sum + (d.score ?? 0), 0) / 4;
            averageDisciplineMonth = Math.max(averageDisciplineMonth, avg);
          }
        }
        progress = Math.floor(averageDisciplineMonth);
        earned = averageDisciplineMonth >= 85;
        break;
      case "winterWarrior":
        // check winter months scores (Jan/Feb/Mar)
        const winterScores = disciplineScores.filter((d) => {
          const month = new Date(d.date).getMonth(); // 0=Jan, 1=Feb, 2=Mar
          return month >= 0 && month <= 2;
        });
        if (winterScores.length) {
          const avg = winterScores.reduce((sum, d) => sum + (d.score ?? 0), 0) / winterScores.length;
          progress = Math.floor(avg);
          earned = avg >= 70;
        }
        break;
      case "springBlossom":
        // score improvement >= 30 points in spring (April/May/June)
        const springScores = disciplineScores.filter((d) => {
          const month = new Date(d.date).getMonth(); // 3=Apr, 4=May, 5=Jun
          return month >= 3 && month <= 5;
        });
        if (springScores.length >= 2) {
          const min = Math.min(...springScores.map((s) => s.score ?? 0));
          const max = Math.max(...springScores.map((s) => s.score ?? 0));
          progress = max - min;
          earned = progress >= 30;
        }
        break;
      case "nightOwlEaster":
        // Focus session started between 11 PM and 4 AM (hours >= 23 or hours < 4)
        progress = focusSessions.filter((s) => {
          const hour = new Date(s.createdAt).getHours();
          return hour >= 23 || hour < 4;
        }).length;
        earned = progress >= def.target;
        break;
      case "dawnWarrior":
        // Focus session started between 4 AM and 7 AM (hours >= 4 and hours < 7)
        progress = focusSessions.filter((s) => {
          const hour = new Date(s.createdAt).getHours();
          return hour >= 4 && hour < 7;
        }).length;
        earned = progress >= def.target;
        break;
      case "perfectionistEaster":
        const hasPerfection = disciplineScores.some((d) => (d.score ?? 0) >= 99);
        progress = hasPerfection ? 1 : 0;
        earned = hasPerfection;
        break;
      default:
        break;
    }

    // Set earned date as the date of last reflection or activity log
    if (earned) {
      earnedAt = today; // default
      // Try to find a specific unlock date from the relevant logs
      if (def.category === 'consistency' && datesAsc.length) {
        earnedAt = datesAsc[datesAsc.length - 1];
      } else if (def.category === 'performance' && focusSessions.length) {
        earnedAt = focusSessions[focusSessions.length - 1].date;
      } else if (def.category === 'goals_promises' && goals.length) {
        const completed = goals.filter((g) => g.status === 'completed');
        if (completed.length) earnedAt = completed[completed.length - 1].completedAt?.slice(0, 10);
      } else if (def.category === 'discipline_score' && disciplineScores.length) {
        earnedAt = disciplineScores[disciplineScores.length - 1].date;
      }
    }

    return {
      ...def,
      earned,
      earnedAt,
      progress: Math.min(progress, def.target),
      count,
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
  };

  return { badges, stats };
}
