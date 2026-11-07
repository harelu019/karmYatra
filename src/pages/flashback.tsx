import { Skeleton } from '@/components/ui/skeleton';
import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { addDays, format } from "date-fns";
import { CalendarDays, Dice5, Sparkles } from "lucide-react";
import { EntryCompareView } from "@/components/EntryCompareView";
import { EntryDetailModal } from "@/components/EntryDetailModal";
import { useRandomEntry } from "@/hooks/useRandomEntry";
import { useReflections, type ReflectionEntry } from "@/hooks/useReflections";
import { getLocalTodayId, getMonthDay } from "@/utils/localDate";

const MIN_TOTAL_ENTRIES = 30;

export default function Flashback() {
  const { reflections, getReflectionByDate, error, isLoaded } = useReflections();
  const { oldEntries, totalEntries, currentPick, pickRandom } = useRandomEntry(reflections, isLoaded);
  const [jumpEntry, setJumpEntry] = useState<ReflectionEntry | null>(null);

  const today = getLocalTodayId();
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
      <div className="min-h-0 flex flex-col bg-background lumina-mesh-bg">
        <main className="relative flex-1 w-full py-7 sm:py-10">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-3 sm:px-4 md:px-6" aria-label="Loading journal memories" aria-busy="true">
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
    <div className="min-h-0 flex flex-col bg-background lumina-mesh-bg">

      <main className="relative flex-1 w-full py-7 sm:py-10">
        <div className="max-w-3xl mx-auto w-full flex flex-col gap-6 sm:gap-7 px-3 sm:px-4 md:px-6">

          {error && (
            <div role="status" className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-200">
              {error}
            </div>
          )}

          {/* ── Hero ── */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="flex items-center gap-2 mb-3">
              <div className="w-5 h-px bg-primary/40 rounded-full" />
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                Remember This?
              </p>
            </div>
            <p className="text-base text-muted-foreground mt-1.5 font-normal">
              See how far you've come — compare an old entry with today.
            </p>
            <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3" />
          </motion.div>

          {/* A small data-backed memory surface adapted from the reference design. */}
          <section className="grid gap-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <motion.button
              type="button"
              onClick={() => onThisDayEntry && setJumpEntry(onThisDayEntry)}
              disabled={!onThisDayEntry}
              whileHover={onThisDayEntry ? { y: -2 } : undefined}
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
            </motion.button>

            <div className="rounded-2xl border border-border/60 app-panel-fill p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Journal rhythm</p>
                <span className="text-[10px] font-medium text-muted-foreground">Last 12 weeks</span>
              </div>
              <div className="mt-3 grid grid-flow-col grid-rows-7 gap-1" aria-label="Journal entries over the last twelve weeks">
                {recentDays.map(({ dateId, date, hasEntry }) => (
                  <span key={dateId} title={`${format(date, 'EEE, MMM d')}${hasEntry ? ' · journal saved' : ' · no entry'}`} className={`aspect-square rounded-[3px] border border-border/30 ${hasEntry ? 'bg-primary/80 shadow-[0_0_10px_hsl(var(--primary)/0.2)]' : 'bg-muted/35'}`} />
                ))}
              </div>
              <p className="mt-2 text-[10px] text-muted-foreground">{reflections.length} saved {reflections.length === 1 ? 'day' : 'days'} · Select a memory to revisit it</p>
            </div>
          </section>

          {/* ── Content ── */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.15 }}
            className="rounded-2xl border border-border/60 bg-card p-5 sm:p-7 flex flex-col gap-5"
          >
            {notEnoughTotal && (
              <div className="flex flex-col items-center text-center gap-2 py-10">
                <span className="text-3xl">🌱</span>
                <p className="font-bold text-foreground">Keep journaling!</p>
                <p className="text-sm text-muted-foreground max-w-[320px]">
                  Come back in 30 days to see your growth. You've logged{" "}
                  <span className="font-semibold text-foreground">{totalEntries}</span> /{" "}
                  {MIN_TOTAL_ENTRIES} entries so far.
                </p>
              </div>
            )}

            {noOldEntries && (
              <div className="flex flex-col items-center text-center gap-2 py-10">
                <span className="text-3xl">🌿</span>
                <p className="font-bold text-foreground">You're still early in your journey</p>
                <p className="text-sm text-muted-foreground max-w-[320px]">
                  Keep going! Once an entry passes the 30-day mark, it'll show up here.
                </p>
              </div>
            )}

            {!notEnoughTotal && !noOldEntries && !currentPick && (
              <div className="flex flex-col items-center text-center gap-4 py-10">
                <span className="text-3xl">🎲</span>
                <p className="text-sm text-muted-foreground max-w-[320px]">
                  Pull up a random entry from 30+ days ago and see how far you've come.
                </p>
                <button
                  onClick={pickRandom}
                  className="flex items-center gap-2 h-11 px-5 rounded-2xl font-bold text-sm text-white bg-primary hover:bg-primary/90 shadow-lg shadow-primary/30 transition-all active:scale-[0.98]"
                >
                  <Dice5 className="w-4 h-4" />
                  Remember This?
                </button>
              </div>
            )}

            {currentPick && (
              <>
                <EntryCompareView oldEntry={currentPick} todayEntry={todayEntry} />

                <p className="text-center text-sm text-muted-foreground italic">
                  See how far you've come?
                </p>

                <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
                  <button
                    onClick={() => setJumpEntry(currentPick)}
                    className="flex items-center justify-center gap-2 h-11 px-4 rounded-2xl font-semibold text-sm text-foreground border border-border/70 bg-card hover:bg-muted/50 transition-colors"
                  >
                    Jump to this date
                  </button>
                  <button
                    onClick={pickRandom}
                    className="flex items-center justify-center gap-2 h-11 px-4 rounded-2xl font-bold text-sm text-white bg-primary hover:bg-primary/90 shadow-md shadow-primary/25 transition-all active:scale-[0.98]"
                  >
                    <Sparkles className="w-4 h-4" />
                    Get Another
                  </button>
                </div>
              </>
            )}
          </motion.div>

        </div>
      </main>

      <EntryDetailModal
        entry={jumpEntry}
        isOpen={!!jumpEntry}
        onClose={() => setJumpEntry(null)}
      />
    </div>
  );
}
