import { Skeleton } from '@/components/ui/skeleton';
import { useEffect, useMemo, useState } from "react";
import { addDays, format } from "date-fns";
import { ArrowUpRight, CalendarDays, Dice5, Sparkles } from "lucide-react";
import { Link } from "wouter";
import { DayDrilldownModal } from "@/components/analysis/DayDrilldownModal";
import { EntryCompareView, type DayContextSummary } from "@/components/EntryCompareView";
import { EntryDetailModal } from "@/components/EntryDetailModal";
import { useAuth } from "@/context/AuthContext";
import { useActivityDay } from "@/hooks/useActivityDay";
import { useCategories } from "@/hooks/useCategories";
import { useChillSessions } from "@/hooks/useChillSessions";
import { useDayCycle } from "@/hooks/useDayCycle";
import { useFocusSessions } from "@/hooks/useFocusSessions";
import { useHabits } from "@/hooks/useHabits";
import { useRandomEntry } from "@/hooks/useRandomEntry";
import { useReflections, type ReflectionEntry } from "@/hooks/useReflections";
import { useTasks } from "@/hooks/useTasks";
import { doc, getDoc } from "@/lib/dataStore";
import { db } from "@/lib/firebase";
import type { HabitDefinition, TimeSegment } from "@/types/habits";
import { buildDayReviewSummary } from "@/utils/dayReviewSummary";
import { getHistoricalHabitsForDateWithMeta } from "@/utils/habitLibrary";
import { coerceHabitDefinition } from "@/utils/habitNormalization";
import { getMonthDay } from "@/utils/localDate";

const MIN_TOTAL_ENTRIES = 30;

interface DailyPlanSnapshot {
  blocksCount: number;
  placements: HabitDefinition[];
}

export default function Flashback() {
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const { todayId: today, boundaryHour } = useActivityDay();
  const { reflections, getReflectionByDate, error, isLoaded, acquireFullHistory: acquireReflectionsHistory } = useReflections();
  const { oldEntries, totalEntries, currentPick, pickRandom } = useRandomEntry(reflections, isLoaded);
  const { dayRecords, acquireFullHistory: acquireDayRecordsHistory } = useDayCycle();
  const { allCategories } = useCategories();
  const { sessions: focusSessions, acquireFullHistory: acquireFocusHistory } = useFocusSessions();
  const { sessions: chillSessions } = useChillSessions();
  const { allTasks, acquireFullHistory: acquireTasksHistory } = useTasks();
  const { savedHabits, allHabitRecords, historyLogs } = useHabits();
  useEffect(() => {
    const leases = [acquireReflectionsHistory(), acquireFocusHistory(), acquireTasksHistory(), acquireDayRecordsHistory()];
    void Promise.all(leases.map((lease) => lease.promise));
    return () => leases.forEach((lease) => lease.release());
  }, [acquireReflectionsHistory, acquireFocusHistory, acquireTasksHistory, acquireDayRecordsHistory]);

  const [entryOpener, setEntryOpener] = useState<HTMLElement | null>(null);
  const [jumpEntry, setJumpEntry] = useState<ReflectionEntry | null>(null);
  const [inspectDateId, setInspectDateId] = useState<string | null>(null);
  const [dayPlanCache, setDayPlanCache] = useState<Record<string, DailyPlanSnapshot>>({});

  const targetDatesKey = [currentPick?.date ?? '', today].filter(Boolean).join(',');

  useEffect(() => {
    if (!uid || !targetDatesKey) return;
    const dateIds = [...new Set(targetDatesKey.split(',').filter(Boolean))];
    let cancelled = false;
    Promise.all(
      dateIds.map(async (dateId) => {
        try {
          const snap = await getDoc(doc(db, 'users', uid, 'dailyHabits', dateId));
          if (!snap.exists()) return [dateId, { blocksCount: 0, placements: [] }] as const;
          const data = snap.data() as { segments?: TimeSegment[]; allDayHabits?: unknown[] };
          const segments = Array.isArray(data.segments) ? data.segments : [];
          const blocksCount = segments.filter((s) => !s?.isDefaultSleep).length;
          const placements: HabitDefinition[] = [];
          if (Array.isArray(data.allDayHabits)) {
            data.allDayHabits.forEach((raw) => {
              const h = coerceHabitDefinition(raw);
              if (h) placements.push(h);
            });
          }
          segments.forEach((seg) => {
            if (Array.isArray(seg?.habits)) {
              seg.habits.forEach((raw) => {
                const h = coerceHabitDefinition(raw);
                if (h) placements.push(h);
              });
            }
          });
          return [dateId, { blocksCount, placements }] as const;
        } catch {
          return [dateId, { blocksCount: 0, placements: [] }] as const;
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      setDayPlanCache((prev) => ({
        ...prev,
        ...Object.fromEntries(entries),
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [uid, targetDatesKey]);

  const buildDayContext = useMemo(() => {
    return (dateId: string | undefined): DayContextSummary | null => {
      if (!dateId) return null;
      const dayRecord = dayRecords.find((r) => r.dateId === dateId);
      const dayPlan = dayPlanCache[dateId];
      const dayTasks = allTasks.filter((t) => t.dateId === dateId && !t.isInbox && !t.deletedAt);
      const historicalHabits = getHistoricalHabitsForDateWithMeta(
        savedHabits,
        dayPlan?.placements ?? [],
        allHabitRecords,
        historyLogs,
        dateId,
        today,
      );
      const summary = buildDayReviewSummary({
        dateId,
        todayId: today,
        dayBoundaryHour: boundaryHour,
        sessions: focusSessions,
        chillSessions,
        tasks: dayTasks,
        habits: historicalHabits.map((item) => item.habit),
        history: historyLogs,
        priorities: dayRecord?.topPriorities ?? [],
        rating: dayRecord?.summarySnapshot?.rating ?? 0,
        categories: allCategories,
      });

      const habitsCompleted = historicalHabits.filter(
        (item) => historyLogs[item.habit.id]?.[dateId]?.status === 'finished',
      ).length;

      return {
        dateId,
        focusSeconds: summary.totalFocusSeconds || dayRecord?.summarySnapshot?.totalFocusSeconds || 0,
        chillSeconds: summary.totalChillSeconds ?? dayRecord?.summarySnapshot?.totalChillSeconds ?? 0,
        habitsCompleted: historicalHabits.length > 0 ? habitsCompleted : (dayRecord?.summarySnapshot?.habitsCompleted ?? 0),
        habitsTotal: historicalHabits.length > 0 ? historicalHabits.length : (dayRecord?.summarySnapshot?.habitsTotal ?? 0),
        tasksCompleted: summary.tasksCompleted,
        tasksPlanned: summary.tasksPlanned,
        blocksCount: dayPlan?.blocksCount,
        dayStatus: dayRecord?.status,
        startedAt: dayRecord?.startedAt,
        endedAt: dayRecord?.endedAt,
        expectedStartTime: dayRecord?.expectedStartTime,
        expectedEndTime: dayRecord?.expectedEndTime,
        startStatus: dayRecord?.startStatus,
        endStatus: dayRecord?.endStatus,
        startVarianceMinutes: dayRecord?.startVarianceMinutes,
        endVarianceMinutes: dayRecord?.endVarianceMinutes,
      };
    };
  }, [dayRecords, dayPlanCache, allTasks, savedHabits, allHabitRecords, historyLogs, today, boundaryHour, focusSessions, chillSessions, allCategories]);

  const oldContext = useMemo(
    () => (currentPick ? buildDayContext(currentPick.date) : null),
    [buildDayContext, currentPick],
  );
  const todayContext = useMemo(
    () => buildDayContext(today),
    [buildDayContext, today],
  );

  const todayEntry = getReflectionByDate(today) ?? null;
  const monthDay = getMonthDay(today);
  const onThisDayEntry = useMemo(() => reflections
    .filter((entry) => entry.date !== today && getMonthDay(entry.date) === monthDay)
    .sort((a, b) => b.date.localeCompare(a.date))[0] ?? null,
  [reflections, monthDay, today]);
  const savedDates = useMemo(() => new Set(reflections.map((entry) => entry.date)), [reflections]);
  const recentDays = useMemo(() => Array.from({ length: 84 }, (_, index) => {
    const date = addDays(new Date(), index - 83);
    const dateId = format(date, 'yyyy-MM-dd');
    return { dateId, date, hasEntry: savedDates.has(dateId) };
  }), [savedDates]);

  if (!isLoaded) {
    return (
      <div className="app-glass-canvas min-h-0 flex flex-col bg-background lumina-mesh-bg">
        <main className="workspace-page relative flex-1 w-full">
        <div className="flex w-full flex-col gap-3.5 sm:gap-6" aria-label="Loading journal memories" aria-busy="true">
            <Skeleton className="h-14 w-64 rounded-xl bg-muted/50" />
            <Skeleton className="h-32 rounded-2xl border border-border/50 bg-card/45" />
            <Skeleton className="h-80 rounded-2xl border border-border/50 bg-card/45" />
          </div>
        </main>
      </div>
    );
  }

  const notEnoughTotal = totalEntries < MIN_TOTAL_ENTRIES;
  const noOldEntries = !notEnoughTotal && oldEntries.length === 0;

  return (
    <div className="app-glass-canvas min-h-0 flex flex-col bg-background lumina-mesh-bg">

      <main className="workspace-page relative flex-1 w-full">
        <div className="w-full flex flex-col gap-3.5 sm:gap-7">

          {error && (
            <div role="status" className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-200">
              {error}
            </div>
          )}

          {/* ── Hero ── */}
          <div className="ui-enter-surface">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-5 h-px bg-primary/40 rounded-full" />
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                Remember This?
              </p>
            </div>
            <p className="text-base text-muted-foreground mt-1.5 font-normal">
              See how far you've come — compare an old entry, its full schedule, habits, and timing against today.
            </p>
            <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3" />
          </div>

          {/* A small data-backed memory surface adapted from the reference design. */}
          <section className="grid gap-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <button
              type="button"
              onClick={event => { setEntryOpener(event.currentTarget); if (onThisDayEntry) setJumpEntry(onThisDayEntry); }}
              disabled={!onThisDayEntry}

              className="rounded-2xl border border-border/60 app-panel-fill p-4 text-left transition-colors hover:border-primary/30 disabled:cursor-default"
            >
              <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-primary">
                <CalendarDays className="h-3.5 w-3.5" /> On this day
              </div>
              {onThisDayEntry ? (
                <>
                  <p className="mt-3 text-sm font-semibold text-foreground">{format(new Date(`${onThisDayEntry.date}T12:00:00`), 'MMMM d, yyyy')}</p>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{onThisDayEntry.good || onThisDayEntry.improve || onThisDayEntry.wrong}</p>
                </>
              ) : (
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">An entry from this date in another year will appear here when you have one.</p>
              )}
            </button>

            <div className="rounded-2xl border border-border/60 app-panel-fill p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Journal rhythm</p>
                <div className="flex items-center gap-2.5">
                  <span className="text-[10px] font-medium text-muted-foreground">Last 12 weeks</span>
                  <Link
                    href="/analysis?tab=trends"
                    className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-primary hover:underline"
                  >
                    <span>Full Trends</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>
              <div className="mt-3 grid grid-flow-col grid-rows-7 gap-1" aria-label="Journal entries over the last twelve weeks">
                {recentDays.map(({ dateId, date, hasEntry }) => (
                  <button
                    key={dateId}
                    type="button"
                    data-keyboard-item={dateId} onClick={() => setInspectDateId(dateId)}
                    aria-label={`Inspect ${format(date, 'EEEE, MMMM d')}${hasEntry ? ' (journal saved)' : ''}`}
                    title={`${format(date, 'EEE, MMM d')}${hasEntry ? ' · journal saved — click to inspect day' : ' · inspect recorded sessions'}`}
                    className={`aspect-square rounded-[3px] border border-border/30 transition-transform hover:scale-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      hasEntry ? 'bg-primary/80' : 'bg-muted/35 hover:bg-muted/60'
                    }`}
                  />
                ))}
              </div>
              <p className="mt-2 text-[10px] text-muted-foreground">{reflections.length} saved {reflections.length === 1 ? 'day' : 'days'} · Click any square to inspect journal + schedule + focus timeline</p>
            </div>
          </section>

          {/* ── Content ── */}
          <div className="ui-enter-surface app-glass-surface rounded-xl sm:rounded-2xl border border-border/60 bg-card p-3.5 sm:p-7 flex flex-col gap-3.5 sm:gap-5">
            {notEnoughTotal && (
              <div className="flex flex-col items-center text-center gap-2 py-6 sm:py-10">
                <span className="text-2xl sm:text-3xl">🌱</span>
                <p className="font-bold text-foreground">Keep journaling!</p>
                <p className="text-xs sm:text-sm text-muted-foreground max-w-[320px]">
                  Come back in 30 days to see your growth. You've logged{" "}
                  <span className="font-semibold text-foreground">{totalEntries}</span> /{" "}
                  {MIN_TOTAL_ENTRIES} entries so far.
                </p>
              </div>
            )}

            {noOldEntries && (
              <div className="flex flex-col items-center text-center gap-2 py-6 sm:py-10">
                <span className="text-2xl sm:text-3xl">🌿</span>
                <p className="font-bold text-foreground">You're still early in your journey</p>
                <p className="text-xs sm:text-sm text-muted-foreground max-w-[320px]">
                  Keep going! Once an entry passes the 30-day mark, it'll show up here.
                </p>
              </div>
            )}

            {!notEnoughTotal && !noOldEntries && !currentPick && (
              <div className="flex flex-col items-center text-center gap-3 sm:gap-4 py-6 sm:py-10">
                <span className="text-2xl sm:text-3xl">🎲</span>
                <p className="text-xs sm:text-sm text-muted-foreground max-w-[320px]">
                  Pull up a random entry from 30+ days ago and see how far you've come.
                </p>
                <button
                  onClick={pickRandom}
                  className="flex items-center gap-2 h-10 px-4 sm:h-11 sm:px-5 rounded-xl sm:rounded-2xl font-bold text-xs sm:text-sm text-white bg-primary hover:bg-primary/90 shadow-lg shadow-primary/30 transition-[transform,background-color] active:scale-[0.98]"
                >
                  <Dice5 className="w-4 h-4" />
                  Remember This?
                </button>
              </div>
            )}

            {currentPick && (
              <>
                <EntryCompareView
                  oldEntry={currentPick}
                  todayEntry={todayEntry}
                  todayId={today}
                  oldContext={oldContext}
                  todayContext={todayContext}
                  onInspectDay={(dateId) => setInspectDateId(dateId)}
                />

                <p className="text-center text-sm text-muted-foreground italic">
                  See how far you've come?
                </p>

                <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
                  <button
                    onClick={event => { setEntryOpener(event.currentTarget); setJumpEntry(currentPick); }}
                    className="flex items-center justify-center gap-2 h-11 px-4 rounded-2xl font-semibold text-sm text-foreground border border-border/70 bg-card hover:bg-muted/50 transition-colors"
                  >
                    Jump to this date
                  </button>
                  <button
                    onClick={pickRandom}
                    className="flex items-center justify-center gap-2 h-11 px-4 rounded-2xl font-bold text-sm text-white bg-primary hover:bg-primary/90 shadow-md shadow-primary/25 transition-[transform,background-color] active:scale-[0.98]"
                  >
                    <Sparkles className="w-4 h-4" />
                    Get Another
                  </button>
                </div>
              </>
            )}
          </div>

        </div>
      </main>

      <EntryDetailModal
        anchorElement={entryOpener}
        entry={jumpEntry}
        isOpen={!!jumpEntry}
        onClose={() => setJumpEntry(null)}
        onOpenDayTimeline={(dateId) => {
          setJumpEntry(null);
          setInspectDateId(dateId);
        }}
      />

      <DayDrilldownModal
        dateId={inspectDateId}
        onClose={() => setInspectDateId(null)}
      />
    </div>
  );
}
