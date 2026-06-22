import * as React from "react";
import { useState, useMemo } from "react";
import { format, parseISO } from "date-fns";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import { Navbar } from "@/components/Navbar";
import { ReflectionCard } from "@/components/ReflectionCard";
import { EntryDetailModal } from "@/components/EntryDetailModal";
import { useReflections, ReflectionEntry } from "@/hooks/useReflections";
import { ChevronLeft, ChevronRight, BookOpen, CheckCircle2 } from "lucide-react";

const ITEMS_PER_PAGE = 5;

function HistoryEntryRow({
  entry,
  onClick,
  index,
}: {
  entry: ReflectionEntry;
  onClick: () => void;
  index: number;
}) {
  const hasWrong = !!entry.wrong;
  const hasGood = !!entry.good;
  const hasImprove = !!entry.improve;

  return (
    <motion.button
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index * 0.06, 0.3) }}
      onClick={onClick}
      data-testid={`card-entry-${entry.date}`}
      className="w-full text-left group"
    >
      <div className="rounded-2xl border border-border/50 bg-card hover:border-primary/30 hover:shadow-md transition-all duration-200 overflow-hidden">
        {/* Date header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-border/40 bg-muted/30">
          <div className="flex items-center gap-2.5">
            <span className="text-base">📅</span>
            <span className="font-semibold text-sm sm:text-base text-foreground">
              {format(parseISO(entry.date), "EEE, MMM d, yyyy")}
            </span>
          </div>
          <span className="text-xs font-medium text-primary opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1">
            View <ChevronRight className="w-3 h-3" />
          </span>
        </div>

        {/* Field previews — stacked on mobile, row on sm+ */}
        <div className="flex flex-col sm:flex-row divide-y sm:divide-y-0 sm:divide-x divide-border/40">
          <div className="flex-1 px-4 sm:px-5 py-3 flex items-start gap-2.5 min-w-0">
            <span className="text-sm flex-shrink-0 mt-0.5">⚠️</span>
            <p className={`text-sm leading-snug line-clamp-2 ${hasWrong ? "text-muted-foreground group-hover:text-foreground" : "text-muted-foreground/40 italic"} transition-colors`}>
              {hasWrong ? entry.wrong : "—"}
            </p>
          </div>
          <div className="flex-1 px-4 sm:px-5 py-3 flex items-start gap-2.5 min-w-0">
            <span className="text-sm flex-shrink-0 mt-0.5">✨</span>
            <p className={`text-sm leading-snug line-clamp-2 ${hasGood ? "text-muted-foreground group-hover:text-foreground" : "text-muted-foreground/40 italic"} transition-colors`}>
              {hasGood ? entry.good : "—"}
            </p>
          </div>
          <div className="flex-1 px-4 sm:px-5 py-3 flex items-start gap-2.5 min-w-0">
            <span className="text-sm flex-shrink-0 mt-0.5">🚀</span>
            <p className={`text-sm leading-snug line-clamp-2 ${hasImprove ? "text-muted-foreground group-hover:text-foreground" : "text-muted-foreground/40 italic"} transition-colors`}>
              {hasImprove ? entry.improve : "—"}
            </p>
          </div>
        </div>
      </div>
    </motion.button>
  );
}

export default function Home() {
  const { reflections, isLoaded, saveReflection, getReflectionByDate } = useReflections();

  const today = format(new Date(), "yyyy-MM-dd");

  const [wrong, setWrong] = useState("");
  const [good, setGood] = useState("");
  const [improve, setImprove] = useState("");
  const [hasInitialized, setHasInitialized] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);

  React.useEffect(() => {
    if (isLoaded && !hasInitialized) {
      const existing = getReflectionByDate(today);
      if (existing) {
        setWrong(existing.wrong);
        setGood(existing.good);
        setImprove(existing.improve);
        setIsEditMode(true);
      }
      setHasInitialized(true);
    }
  }, [isLoaded, hasInitialized, getReflectionByDate, today]);

  const canSave = wrong.trim().length > 0 || good.trim().length > 0 || improve.trim().length > 0;

  const handleSave = () => {
    saveReflection({ date: today, wrong: wrong.trim(), good: good.trim(), improve: improve.trim(), createdAt: new Date().toISOString() });
    setIsEditMode(true);
    toast.success(isEditMode ? "Journal updated!" : "Journal saved!", { icon: "🎉", duration: 3000 });
  };

  const [page, setPage] = useState(1);
  const previousEntries = useMemo(() => reflections.filter((e) => e.date !== today), [reflections, today]);
  const totalPages = Math.max(1, Math.ceil(previousEntries.length / ITEMS_PER_PAGE));
  const currentEntries = previousEntries.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  const [selectedEntry, setSelectedEntry] = useState<ReflectionEntry | null>(null);

  if (!isLoaded) return null;

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Navbar />

      <main className="flex-1 w-full max-w-2xl mx-auto px-4 sm:px-6 py-8 sm:py-12 flex flex-col gap-8">

        {/* ── Hero ── */}
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="space-y-1"
        >
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <span>🌙</span> Daily Journal
          </p>
          <h1 className="text-[1.75rem] sm:text-4xl font-bold tracking-tight text-foreground leading-tight">
            {format(new Date(), "EEEE, MMMM d")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {format(new Date(), "yyyy")} · Reflect on your day
          </p>
          <div className="h-0.5 w-16 bg-gradient-to-r from-primary to-primary/20 rounded-full mt-3" />
        </motion.div>

        {/* ── Today's entry status pill ── */}
        <AnimatePresence>
          {isEditMode && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-900/40"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
              <span className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
                Today's entry saved — you can still update it below.
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── Reflection cards — single column on mobile ── */}
        <div className="flex flex-col gap-4">
          <ReflectionCard type="wrong"   value={wrong}   onChange={setWrong}   index={0} />
          <ReflectionCard type="good"    value={good}    onChange={setGood}    index={1} />
          <ReflectionCard type="improve" value={improve} onChange={setImprove} index={2} />
        </div>

        {/* ── Save button — always full-width, prominent ── */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5 }}
        >
          <button
            onClick={handleSave}
            disabled={!canSave}
            data-testid="button-save-journal"
            className="w-full h-14 rounded-2xl font-semibold text-base text-white
                       bg-gradient-to-r from-indigo-600 to-violet-600
                       shadow-lg shadow-indigo-500/25
                       hover:from-indigo-500 hover:to-violet-500
                       hover:shadow-indigo-500/40
                       disabled:opacity-40 disabled:cursor-not-allowed
                       transition-all duration-200 active:scale-[0.98]"
          >
            {isEditMode ? "Update Journal ✓" : "Save Journal"}
          </button>
        </motion.div>

        {/* ── Previous journals ── */}
        {previousEntries.length > 0 && (
          <motion.section
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.6 }}
            className="flex flex-col gap-5 pb-8"
          >
            {/* Section header */}
            <div className="flex items-center gap-2.5 pt-2 border-t border-border/40">
              <BookOpen className="w-4 h-4 text-muted-foreground" />
              <h2 className="text-base font-semibold text-foreground tracking-tight">
                Previous Journals
              </h2>
              <span className="ml-auto text-xs font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                {previousEntries.length}
              </span>
            </div>

            {/* Entry list */}
            <div className="flex flex-col gap-3">
              {currentEntries.map((entry, i) => (
                <HistoryEntryRow
                  key={entry.date}
                  entry={entry}
                  onClick={() => setSelectedEntry(entry)}
                  index={i}
                />
              ))}
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-4 pt-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="w-9 h-9 rounded-xl border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-40 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-medium text-muted-foreground tabular-nums">
                  {page} / {totalPages}
                </span>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="w-9 h-9 rounded-xl border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-40 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </motion.section>
        )}
      </main>

      <EntryDetailModal
        entry={selectedEntry}
        isOpen={!!selectedEntry}
        onClose={() => setSelectedEntry(null)}
      />
    </div>
  );
}
