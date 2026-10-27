import { Link } from "wouter";
import * as React from "react";
import { useState, useMemo, useEffect } from "react";
import { format, parseISO, subDays } from "date-fns";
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
import { useFocusSessions } from "@/hooks/useFocusSessions";
import { ChevronLeft, ChevronRight, BookOpen, CheckCircle2, MoonStar, Timer } from "lucide-react";

const ITEMS_PER_PAGE = 5;

/** Late-night window (00:00–03:59) during which yesterday can still be journaled. */
const LATE_NIGHT_END_HOUR = 4;

function isLateNightWindow(d: Date) {
  return d.getHours() < LATE_NIGHT_END_HOUR;
}

/**
 * Compact today/yesterday switch shown only during the 12am–4am window.
 * Lets a night owl finish journaling for the day that just ended before
 * the app nudges them into "today".
 */
function DaySwitchToggle({
  target,
  onChange,
}: {
  target: "today" | "yesterday";
  onChange: (target: "today" | "yesterday") => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Choose which day to journal"
      className="relative inline-flex items-center p-0.5 rounded-full bg-muted/70 border border-border/60 shadow-sm shrink-0"
    >
      <motion.div
        className="absolute inset-y-0.5 w-[calc(50%-2px)] rounded-full bg-primary shadow-sm"
        animate={{ left: target === "today" ? "2px" : "calc(50% + 0px)" }}
        transition={{ type: "spring", stiffness: 500, damping: 38 }}
      />
      <button
        type="button"
        role="tab"
        aria-selected={target === "today"}
        data-testid="button-switch-today"
        onClick={() => onChange("today")}
        className={`relative z-10 px-2.5 sm:px-3 py-1.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wide rounded-full transition-colors duration-200 ${
          target === "today" ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        Today
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={target === "yesterday"}
        data-testid="button-switch-yesterday"
        onClick={() => onChange("yesterday")}
        className={`relative z-10 flex items-center gap-1 px-2.5 sm:px-3 py-1.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wide rounded-full transition-colors duration-200 ${
          target === "yesterday" ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <MoonStar className="w-3 h-3 shrink-0" />
        <span className="hidden sm:inline">Yesterday</span>
        <span className="sm:hidden">Yest.</span>
      </button>
    </div>
  );
}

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
  const { todayFocusSeconds } = useFocusSessions();
  const uid = user?.uid ?? "";

  // Re-evaluated periodically (not just on user-driven re-renders) so that if
  // someone leaves the tab open through 4am, the app still notices the window
  // has closed and the toggle disappears / snaps back to "today" on its own.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const today = format(now, "yyyy-MM-dd");
  const yesterday = format(subDays(now, 1), "yyyy-MM-dd");
  const lateNight = isLateNightWindow(now);

  // Which day the editor is currently pointed at. Only ever "yesterday"
  // during the 12am–4am window; resets to "today" once that window passes —
  // unless the user is mid-edit of an unsaved yesterday entry, in which case
  // we let them finish (their draft is autosaved regardless) rather than
  // yanking the editor out from under them while they're typing.
  const [journalTarget, setJournalTarget] = useState<"today" | "yesterday">("today");

  const activeDate = journalTarget === "yesterday" ? yesterday : today;

  const { draft, setDraft, clearDraft, isReady: draftIsReady } = useDraftJournal(uid, activeDate);

  const [wrong,   setWrong]   = useState("");
  const [good,    setGood]    = useState("");
  const [improve, setImprove] = useState("");
  const [rating,  setRating]  = useState(0);
  const [hasInitialized, setHasInitialized] = useState(false);
  const [initializedFor, setInitializedFor] = useState<string | null>(null);
  const [isEditMode,      setIsEditMode]      = useState(false);
  const [savingState, setSavingState] = useState<'idle' | 'saving' | 'saved'>('idle');

  const debounceTimerRef = React.useRef<NodeJS.Timeout | null>(null);
  const savedStateTimerRef = React.useRef<NodeJS.Timeout | null>(null);
  const lastSavedPayloadRef = React.useRef<string>('');

  const hasUnsavedInput = wrong.trim().length > 0 || good.trim().length > 0 || improve.trim().length > 0;
  const hasUnsavedYesterdayEdit = journalTarget === "yesterday" && !isEditMode && hasUnsavedInput;

  useEffect(() => {
    if (!lateNight && journalTarget === "yesterday" && !hasUnsavedYesterdayEdit) {
      setJournalTarget("today");
    }
  }, [lateNight, journalTarget, hasUnsavedYesterdayEdit]);

  // (Re)load the form whenever the loaded data settles OR the active date changes
  // (i.e. the person flips the Today/Yesterday switch). Gated on draftIsReady so
  // we never read a stale draft value left over from the previously active date.
  React.useEffect(() => {
    if (isLoaded && draftIsReady && initializedFor !== activeDate) {
      const existing = getReflectionByDate(activeDate);
      if (existing) {
        setWrong(existing.wrong);
        setGood(existing.good);
        setImprove(existing.improve);
        setRating(existing.rating ?? 0);
        setIsEditMode(true);
        lastSavedPayloadRef.current = JSON.stringify({
          date: activeDate,
          wrong: existing.wrong.trim(),
          good: existing.good.trim(),
          improve: existing.improve.trim(),
          rating: existing.rating ?? 0,
        });
      } else {
        let draftWrong = "";
        let draftGood = "";
        let draftImprove = "";
        let draftRating = 0;
        try {
          if (draft) {
            const parsed = JSON.parse(draft);
            if (parsed && typeof parsed === 'object') {
              if (parsed.wrong) draftWrong = parsed.wrong;
              if (parsed.good) draftGood = parsed.good;
              if (parsed.improve) draftImprove = parsed.improve;
              if (parsed.rating) draftRating = parsed.rating;
            }
          }
        } catch {
          // ignore
        }
        setWrong(draftWrong);
        setGood(draftGood);
        setImprove(draftImprove);
        setRating(draftRating);
        setIsEditMode(false);
        lastSavedPayloadRef.current = JSON.stringify({
          date: activeDate,
          wrong: draftWrong.trim(),
          good: draftGood.trim(),
          improve: draftImprove.trim(),
          rating: draftRating,
        });
      }
      setHasInitialized(true);
      setInitializedFor(activeDate);
      setSavingState('idle');
    }
  }, [isLoaded, draftIsReady, initializedFor, activeDate, getReflectionByDate, draft]);

  // Automatic background debounced saving to Firestore & local persistence
  React.useEffect(() => {
    if (!hasInitialized || initializedFor !== activeDate) {
      return;
    }

    const trimmedWrong = wrong.trim();
    const trimmedGood = good.trim();
    const trimmedImprove = improve.trim();
    const currentPayload = JSON.stringify({
      date: activeDate,
      wrong: trimmedWrong,
      good: trimmedGood,
      improve: trimmedImprove,
      rating,
    });

    if (currentPayload === lastSavedPayloadRef.current) {
      return;
    }

    // Always update local storage draft immediately for zero data loss
    setDraft(JSON.stringify({ wrong, good, improve, rating }));

    const hasAnyContent = trimmedWrong.length > 0 || trimmedGood.length > 0 || trimmedImprove.length > 0 || rating > 0;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    if (!hasAnyContent && !isEditMode) {
      setSavingState('idle');
      return;
    }

    setSavingState('saving');

    debounceTimerRef.current = setTimeout(async () => {
      try {
        const existing = getReflectionByDate(activeDate);
        const createdAt = existing?.createdAt || new Date().toISOString();

        await saveReflection({
          date: activeDate,
          wrong: trimmedWrong,
          good: trimmedGood,
          improve: trimmedImprove,
          rating,
          createdAt,
        });

        lastSavedPayloadRef.current = currentPayload;
        setIsEditMode(true);
        clearDraft();
        setSavingState('saved');

        if (savedStateTimerRef.current) {
          clearTimeout(savedStateTimerRef.current);
        }
        savedStateTimerRef.current = setTimeout(() => {
          setSavingState('idle');
        }, 2500);
      } catch (err) {
        console.error('Auto-save error:', err);
        setSavingState('idle');
      }
    }, 1000);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [wrong, good, improve, rating, hasInitialized, initializedFor, activeDate, isEditMode, saveReflection, getReflectionByDate, setDraft, clearDraft]);

  // Clean up debounce timers on unmount
  React.useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (savedStateTimerRef.current) clearTimeout(savedStateTimerRef.current);
    };
  }, []);

  const [page, setPage] = useState(1);
  const previousEntries = useMemo(
    () => reflections.filter((e) => e.date !== activeDate),
    [reflections, activeDate]
  );
  const totalPages     = Math.max(1, Math.ceil(previousEntries.length / ITEMS_PER_PAGE));
  const currentEntries = previousEntries.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  // Keep pagination in range when the active date (and therefore the
  // excluded-from-history entry) changes, or the list otherwise shrinks.
  useEffect(() => {
    setPage((p) => Math.min(p, totalPages));
  }, [totalPages]);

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
              <DraftIndicator savingState={savingState} isSaved={isEditMode} />
            </div>
            <div className="flex items-end justify-between gap-3 flex-wrap">
              <div>
                <h1 className="text-[2.6rem] sm:text-5xl font-bold tracking-tight text-foreground font-serif italic leading-none">
                  {format(parseISO(activeDate), "EEEE")}
                </h1>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Link
                  href="/focus"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-muted/80 hover:bg-muted text-foreground border border-border/50 hover:border-primary/40 transition-all shadow-sm"
                  title="Open Focus workspace (Shift+F)"
                >
                  <Timer className="w-3.5 h-3.5 text-primary" />
                  <span>
                    {todayFocusSeconds > 0
                      ? `${Math.round(todayFocusSeconds / 60)}m focused today`
                      : "Start Focus"}
                  </span>
                  <span className="text-[10px] text-muted-foreground ml-0.5 opacity-70 hidden sm:inline">⇧F</span>
                </Link>
                {lateNight && (
                  <DaySwitchToggle target={journalTarget} onChange={setJournalTarget} />
                )}
              </div>
            </div>
            <p className="text-base sm:text-lg text-muted-foreground mt-1.5 font-normal">
              {format(parseISO(activeDate), "MMMM d, yyyy")}
              {journalTarget === "yesterday" && (
                <span className="ml-2 text-xs font-semibold text-primary/70 align-middle">
                  · journaling for yesterday
                </span>
              )}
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
                  {journalTarget === "yesterday"
                    ? "Yesterday's reflection is active — your changes save automatically in the background."
                    : "Today's reflection is active — your changes save automatically in the background."}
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
              {journalTarget === "yesterday" ? "Rate Yesterday" : "Rate Today"}
            </p>
            <DayRating value={rating} onChange={setRating} size="lg" />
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
