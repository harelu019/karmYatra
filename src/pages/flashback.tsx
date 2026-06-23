import { useState } from "react";
import { motion } from "framer-motion";
import { Dice5, Sparkles } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { EntryCompareView } from "@/components/EntryCompareView";
import { EntryDetailModal } from "@/components/EntryDetailModal";
import { useRandomEntry } from "@/hooks/useRandomEntry";
import { useReflections, type ReflectionEntry } from "@/hooks/useReflections";

const MIN_TOTAL_ENTRIES = 30;

export default function Flashback() {
  const { oldEntries, totalEntries, currentPick, pickRandom, isLoaded } = useRandomEntry();
  const { getReflectionByDate } = useReflections();
  const [jumpEntry, setJumpEntry] = useState<ReflectionEntry | null>(null);

  const today = new Date().toISOString().slice(0, 10);
  const todayEntry = getReflectionByDate(today) ?? null;

  if (!isLoaded) return null;

  const notEnoughTotal = totalEntries < MIN_TOTAL_ENTRIES;
  const noOldEntries = !notEnoughTotal && oldEntries.length === 0;

  return (
    <div className="min-h-screen flex flex-col bg-background lumina-mesh-bg">
      <Navbar />

      <main className="relative z-10 flex-1 w-full py-7 sm:py-10">
        <div className="max-w-3xl mx-auto w-full flex flex-col gap-6 sm:gap-7 px-3 sm:px-4 md:px-6">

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
            <h1 className="text-[2.2rem] sm:text-5xl font-bold tracking-tight text-foreground font-serif italic leading-none">
              Flashback
            </h1>
            <p className="text-base text-muted-foreground mt-1.5 font-normal">
              See how far you've come — compare an old entry with today.
            </p>
            <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3" />
          </motion.div>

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
