import * as React from "react";
import { useState, useMemo } from "react";
import { format, parseISO } from "date-fns";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import { Navbar } from "@/components/Navbar";
import { ReflectionCard } from "@/components/ReflectionCard";
import { DayRating } from "@/components/DayRating";
import { EntryDetailModal } from "@/components/EntryDetailModal";
import { useReflections, ReflectionEntry } from "@/hooks/useReflections";
import { HistoryRowSkeleton } from "@/components/SkeletonCard";
import { useDraftJournal } from "@/hooks/useDraftJournal";
import { DraftIndicator } from "@/components/DraftIndicator";
import { useAuth } from "@/context/AuthContext";
import { ChevronLeft, ChevronRight, BookOpen, CheckCircle2, Sparkles } from "lucide-react";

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
  const hasWrong   = !!entry.wrong;
  const hasGood    = !!entry.good;
  const hasImprove = !!entry.improve;

  const fields = [
    { emoji: "💭", has: hasWrong,   text: entry.wrong,   label: "Fell short" },
    { emoji: "⭐", has: hasGood,    text: entry.good,    label: "Proud of"   },
    { emoji: "🌱", has: hasImprove, text: entry.improve, label: "Intentions" },
  ];

  return (
    <motion.button
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index * 0.06, 0.3) }}
      onClick={onClick}
      data-testid={`card-entry-${entry.date}`}
      className="w-full text-left group"
    >
      <div className="rounded-2xl border border-border/60 bg-card hover:border-primary/35 hover:shadow-md transition-all duration-250 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/40 bg-muted/30">
          <div className="flex items-center gap-2">
            <span className="text-sm">📅</span>
            <span className="font-semibold text-sm text-foreground">
              {format(parseISO(entry.date), "EEE, MMM d, yyyy")}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            {!!entry.rating && <DayRating value={entry.rating} readOnly size="sm" />}
            <span className="text-xs font-semibold text-primary opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1">
              View <ChevronRight className="w-3 h-3" />
            </span>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row sm:divide-x divide-y sm:divide-y-0 divide-border/30">
          {fields.map((f, i) => (
            <div key={i} className="flex-1 px-4 py-2.5 flex items-start gap-2 min-w-0">
              <span className="text-xs flex-shrink-0 mt-0.5">{f.emoji}</span>
              <p className={`text-xs leading-snug line-clamp-2 transition-colors ${
                f.has
                  ? "text-muted-foreground group-hover:text-foreground"
                  : "text-muted-foreground/35 italic"
              }`}>
                {f.has ? f.text : `Nothing logged`}
              </p>
            </div>
          ))}
        </div>
      </div>
    </motion.button>
  );
}

export default function Home() {
  const { reflections, isLoaded, isFetching, saveReflection, getReflectionByDate } = useReflections();
  const { user } = useAuth();
  const uid = user?.uid ?? "";

  const { draft, setDraft, savingState, clearDraft } = useDraftJournal(uid);

  const today = format(new Date(), "yyyy-MM-dd");

  const [wrong,   setWrong]   = useState("");
  const [good,    setGood]    = useState("");
  const [improve, setImprove] = useState("");
  const [rating,  setRating]  = useState(0);
  const [hasInitialized, setHasInitialized] = useState(false);
  const [isEditMode,      setIsEditMode]      = useState(false);

  React.useEffect(() => {
    if (isLoaded && !hasInitialized) {
      const existing = getReflectionByDate(today);
      if (existing) {
        setWrong(existing.wrong);
        setGood(existing.good);
        setImprove(existing.improve);
        setRating(existing.rating ?? 0);
        setIsEditMode(true);
      } else {
        // Try loading draft if there is no saved reflection
        try {
          if (draft) {
            const parsed = JSON.parse(draft);
            if (parsed && typeof parsed === 'object') {
              if (parsed.wrong) setWrong(parsed.wrong);
              if (parsed.good) setGood(parsed.good);
              if (parsed.improve) setImprove(parsed.improve);
              if (parsed.rating) setRating(parsed.rating);
            }
          }
        } catch {
          // ignore
        }
      }
      setHasInitialized(true);
    }
  }, [isLoaded, hasInitialized, getReflectionByDate, today, draft]);

  // Sync draft edits to local storage
  React.useEffect(() => {
    if (hasInitialized && !isEditMode) {
      const payload = JSON.stringify({ wrong, good, improve, rating });
      setDraft(payload);
    }
  }, [wrong, good, improve, rating, hasInitialized, isEditMode, setDraft]);

  const canSave = wrong.trim().length > 0 || good.trim().length > 0 || improve.trim().length > 0;

  const handleSave = () => {
    saveReflection({
      date: today,
      wrong: wrong.trim(),
      good: good.trim(),
      improve: improve.trim(),
      rating,
      createdAt: new Date().toISOString(),
    });
    setIsEditMode(true);
    clearDraft();
    toast.success(isEditMode ? "Reflection updated!" : "Reflection saved!", {
      icon: "✨",
      duration: 3000,
    });
  };

  const [page, setPage] = useState(1);
  const previousEntries = useMemo(
    () => reflections.filter((e) => e.date !== today),
    [reflections, today]
  );
  const totalPages     = Math.max(1, Math.ceil(previousEntries.length / ITEMS_PER_PAGE));
  const currentEntries = previousEntries.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  const [selectedEntry, setSelectedEntry] = useState<ReflectionEntry | null>(null);

  // First-ever load (no cache): show skeleton until Firebase responds
  if (!isLoaded) {
    return (
      <div className="min-h-screen flex flex-col bg-background lumina-mesh-bg">
        <Navbar />
        <main className="relative flex-1 w-full py-7 sm:py-10">
          <div className="max-w-6xl mx-auto w-full flex flex-col gap-6 sm:gap-7 px-3 sm:px-4 md:px-6">
            {/* Hero always visible */}
            <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
              <div className="flex items-center gap-2 mb-3">
                <div className="w-5 h-px bg-primary/40 rounded-full" />
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">Daily Reflection</p>
              </div>
              <h1 className="text-[2.6rem] sm:text-5xl font-bold tracking-tight text-foreground font-serif italic leading-none">
                {format(new Date(), "EEEE")}
              </h1>
              <p className="text-base sm:text-lg text-muted-foreground mt-1.5 font-normal">
                {format(new Date(), "MMMM d, yyyy")}
              </p>
              <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3" />
            </motion.div>

            {/* Skeleton cards */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3, delay: 0.1 }}
              className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch"
            >
              {[0, 1, 2].map((i) => (
                <div key={i} className="rounded-2xl border border-border/60 bg-card p-4 flex flex-col gap-3 min-h-[140px]">
                  <div className="h-4 w-24 rounded-md bg-muted animate-pulse" />
                  <div className="h-3 w-full rounded-md bg-muted animate-pulse" />
                  <div className="h-3 w-4/5 rounded-md bg-muted animate-pulse" />
                  <div className="h-3 w-3/5 rounded-md bg-muted animate-pulse" />
                </div>
              ))}
            </motion.div>

            {/* Save button skeleton */}
            <div className="h-14 w-full rounded-2xl bg-muted animate-pulse" />

            {/* History skeleton */}
            <div className="flex flex-col gap-2.5">
              {[0, 1, 2].map((i) => <HistoryRowSkeleton key={i} index={i} />)}
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-background lumina-mesh-bg">
      <Navbar />

      <main className="relative flex-1 w-full py-7 sm:py-10">
        <div className="max-w-6xl mx-auto w-full flex flex-col gap-6 sm:gap-7 px-3 sm:px-4 md:px-6">

          {/* ── Hero ── */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <div className="w-5 h-px bg-primary/40 rounded-full" />
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                  Daily Reflection
                </p>
              </div>
              <DraftIndicator savingState={savingState} />
            </div>
            <div className="flex items-end gap-3 flex-wrap">
              <h1 className="text-[2.6rem] sm:text-5xl font-bold tracking-tight text-foreground font-serif italic leading-none">
                {format(new Date(), "EEEE")}
              </h1>
            </div>
            <p className="text-base sm:text-lg text-muted-foreground mt-1.5 font-normal">
              {format(new Date(), "MMMM d, yyyy")}
            </p>
            <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3" />
          </motion.div>

          {/* ── Saved indicator ── */}
          <AnimatePresence>
            {isEditMode && (
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.25 }}
                className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200/70 dark:border-emerald-900/50 w-full"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                <span className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
                  Today's reflection is saved — you can still update it below.
                </span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Reflection cards ── */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
            <ReflectionCard type="wrong"   value={wrong}   onChange={setWrong}   index={0} />
            <ReflectionCard type="good"    value={good}    onChange={setGood}    index={1} />
            <ReflectionCard type="improve" value={improve} onChange={setImprove} index={2} />
          </div>

          {/* ── Day rating ── */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.35 }}
            className="w-full rounded-2xl border border-border/60 bg-card py-5 px-4 flex flex-col items-center gap-2"
          >
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Rate Today
            </p>
            <DayRating value={rating} onChange={setRating} size="lg" />
          </motion.div>

          {/* ── Save button ── */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.45 }}
            className="w-full"
          >
            <button
              onClick={handleSave}
              disabled={!canSave}
              data-testid="button-save-journal"
              className="w-full h-14 rounded-2xl font-bold text-[15px] text-white tracking-wide
                         bg-primary hover:bg-primary/90
                         shadow-lg shadow-primary/30
                         hover:shadow-primary/45 hover:shadow-xl
                         disabled:opacity-35 disabled:cursor-not-allowed
                         transition-all duration-200 active:scale-[0.985]
                         flex items-center justify-center gap-2.5
                         focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2"
            >
              <Sparkles className="w-4 h-4 opacity-80" />
              {isEditMode ? "Update Reflection" : "Save Reflection"}
            </button>
          </motion.div>

          {/* ── Past reflections ── */}
          {/* While background-fetching, show skeletons below real cached data */}
          <AnimatePresence>
            {isFetching && previousEntries.length === 0 && (
              <motion.div
                key="history-skeletons"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="flex flex-col gap-2.5"
              >
                <div className="flex items-center gap-2.5 pt-3 border-t border-border/50">
                  <div className="h-4 w-4 rounded bg-muted animate-pulse" />
                  <div className="h-4 w-32 rounded-md bg-muted animate-pulse" />
                </div>
                {[0, 1, 2].map((i) => <HistoryRowSkeleton key={i} index={i} />)}
              </motion.div>
            )}
          </AnimatePresence>

          {previousEntries.length > 0 && (
            <motion.section
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.15 }}
              className="flex flex-col gap-4 pb-8"
            >
              <div className="flex items-center gap-2.5 pt-3 border-t border-border/50">
                <BookOpen className="w-4 h-4 text-muted-foreground" />
                <h2 className="text-sm font-bold text-foreground tracking-tight">
                  Past Reflections
                </h2>
                <span className="ml-auto text-xs font-semibold text-muted-foreground bg-muted px-2.5 py-1 rounded-full">
                  {previousEntries.length}
                </span>
              </div>

              <div className="flex flex-col gap-2.5">
                {currentEntries.map((entry, i) => (
                  <HistoryEntryRow
                    key={entry.date}
                    entry={entry}
                    onClick={() => setSelectedEntry(entry)}
                    index={i}
                  />
                ))}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-4 pt-1">
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page === 1}
                    className="w-9 h-9 rounded-xl border border-border bg-card flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-35 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-sm font-semibold text-muted-foreground tabular-nums">
                    {page} / {totalPages}
                  </span>
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                    className="w-9 h-9 rounded-xl border border-border bg-card flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-35 transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </motion.section>
          )}

        </div>
      </main>

      <EntryDetailModal
        entry={selectedEntry}
        isOpen={!!selectedEntry}
        onClose={() => setSelectedEntry(null)}
        onUpdateEntry={async (updated) => {
          await saveReflection(updated);
          setSelectedEntry(updated);
        }}
      />
    </div>
  );
}
