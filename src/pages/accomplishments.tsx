import { journalFields, journalRatingScale, parseJournal } from '@/utils/journalMethods';
import { Link } from 'wouter';
import { useChillSessions } from '@/hooks/useChillSessions';
import { useSettings } from '@/context/SettingsContext';
import { getReviewDayBounds } from '@/utils/dayReviewSummary';
import { totalChillSeconds } from '@/utils/chillTime';
import { formatDurationSeconds } from '@/utils/focusTime';
import { Skeleton } from '@/components/ui/skeleton';
import * as React from "react";
import { useState, useMemo, useEffect } from "react";
import { endOfMonth, format, parseISO } from "date-fns";
import { EntryDetailModal } from "@/components/EntryDetailModal";
import { useReflections, ReflectionEntry, REFLECTION_ARCHIVE_PAGE_SIZE } from "@/hooks/useReflections";
import { DayRating } from "@/components/DayRating";
import { Search, CalendarDays, ChevronRight, Star } from "lucide-react";
import { WorkspaceSearchInput } from "@/components/ui/workspace-search-input";

const ARCHIVE_PAGE_SIZE = REFLECTION_ARCHIVE_PAGE_SIZE;

function EntryCard({
  entry,
  onClick,
}: {
  entry: ReflectionEntry;
  onClick: (anchor: HTMLElement) => void;
}) {
  const custom = parseJournal(entry.journal);
  const ratingScale = journalRatingScale(entry);
  const fields = custom ? journalFields(entry).map(field => ({
    label: field.heading, text: field.text, bg: 'bg-muted/25', border: 'border-border/50',
    textColor: 'text-foreground', isFav: false, emoji: '',
  })) : [
    {
      emoji: "💭",
      text: entry.wrong,
      label: "Fell short",
      bg: "bg-rose-50/70 dark:bg-rose-950/30",
      border: "border-rose-200/50 dark:border-rose-800/40",
      textColor: "text-rose-700/80 dark:text-rose-300/80",
      isFav: !!entry.favoriteWrong,
    },
    {
      emoji: "⭐",
      text: entry.good,
      label: "Proud of",
      bg: "bg-amber-50/70 dark:bg-amber-950/30",
      border: "border-amber-200/50 dark:border-amber-800/40",
      textColor: "text-amber-700/80 dark:text-amber-300/80",
      isFav: !!entry.favoriteGood,
    },
    {
      emoji: "🌱",
      text: entry.improve,
      label: "Intentions",
      bg: "bg-emerald-50/70 dark:bg-emerald-950/30",
      border: "border-emerald-200/50 dark:border-emerald-800/40",
      textColor: "text-emerald-700/80 dark:text-emerald-300/80",
      isFav: !!entry.favoriteImprove,
    },
  ];

  const filledCount = fields.filter((f) => f.text).length;

  return (
    <div
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick(e.currentTarget);
        }
      }}
      onClick={event => onClick(event.currentTarget)}
      data-keyboard-item={entry.date}
      data-testid={`card-accomplishment-${entry.date}`}
      className="ui-enter-surface w-full text-left group cursor-pointer [content-visibility:auto] [contain-intrinsic-size:auto_260px]"
    >
      <div className="app-glass-surface h-full rounded-2xl border border-border/60 bg-card hover:border-primary/35 transition-colors duration-200 overflow-hidden flex flex-col">
        {/* Card header */}
        <div className="app-glass-surface flex items-center justify-between px-4 py-3.5 border-b border-border/40 bg-muted/20">
          <div className="flex items-center gap-2">
            <div>
              <p className="font-bold text-sm text-foreground leading-tight flex items-center gap-1.5">
                {format(parseISO(entry.date), "EEE, MMM d")}
                {entry.favorite && (
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500 shrink-0" />
                )}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                {format(parseISO(entry.date), "yyyy")} · {filledCount}/{fields.length} filled
              </p>
              {!!entry.rating && ratingScale !== 0 && (
                <DayRating max={ratingScale} value={entry.rating} readOnly size="sm" className="items-start mt-1 -ml-0.5" />
              )}
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground/40 group-hover:text-primary group-hover:translate-x-0.5 transition-[transform,color] flex-shrink-0" />
        </div>

        {/* Field pills */}
        <div className="flex flex-col gap-2 p-3.5 flex-1">
          {fields.map((f, i) => (
            <div
              key={i}
              className={`flex items-start justify-between gap-2 rounded-xl px-3 py-2 border ${f.bg} ${f.border}`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <span className="text-xs flex-shrink-0 mt-px">{f.emoji}</span>
                <p
                  className={`text-xs leading-snug line-clamp-2 ${
                    f.text ? f.textColor : "text-muted-foreground/35 italic"
                  }`}
                >
                  {custom && <strong>{f.label} · </strong>}{f.text || "Nothing logged"}
                </p>
              </div>
              {f.isFav && (
                <Star className="w-3 h-3 fill-amber-400 text-amber-500 shrink-0 mt-0.5" />
              )}
            </div>
          ))}
        </div>

        {/* Hover footer */}
        <div className="px-4 py-2.5 border-t border-border/30 text-[11px] font-bold text-primary opacity-0 group-hover:opacity-100 transition-opacity tracking-wide">
          Tap to read full entry →
        </div>
      </div>
    </div>
  );
}

export default function accomplishments() {
  const { reflections, isLoaded, saveReflection, error, hasOlderEntries, loadingOlderEntries, loadOlderEntries, loadReflectionByDate, releasePagedHistory } = useReflections();
  const [entryOpener, setEntryOpener] = useState<HTMLElement | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<ReflectionEntry | null>(
    null,
  );
  const { sessions: chillSessions } = useChillSessions();
  const { settings } = useSettings();
  const [searchQuery, setSearchQuery] = useState("");
  const [monthFilter, setMonthFilter] = useState("all");
  const chillMonthEnd = monthFilter === 'all' ? Infinity : getReviewDayBounds(format(endOfMonth(new Date(`${monthFilter}-01T12:00:00`)), 'yyyy-MM-dd'), settings.dayBoundaryHour)[1];
  const chillMonthStart = monthFilter === 'all' ? -Infinity : getReviewDayBounds(`${monthFilter}-01`, settings.dayBoundaryHour)[0];
  const chillTotal = totalChillSeconds(chillSessions, chillMonthStart, chillMonthEnd);
  const [showFavOnly, setShowFavOnly] = useState(false);
  const [ratingFilter, setRatingFilter] = useState("all");
  const [visibleCount, setVisibleCount] = useState(ARCHIVE_PAGE_SIZE);

  useEffect(() => () => releasePagedHistory(), [releasePagedHistory]);

  useEffect(() => {
    if (!isLoaded) return;
    const openDate = async (requestedDate: string | null) => {
      if (!requestedDate) return;
      const requestedEntry = await loadReflectionByDate(requestedDate);
      if (requestedEntry) {
        setEntryOpener(null);
        setSelectedEntry(requestedEntry);
        window.history.replaceState(window.history.state, '', window.location.pathname);
      }
    };
    void openDate(new URLSearchParams(window.location.search).get('date'));
    const handleOpen = (event: Event) => { void openDate((event as CustomEvent<{ date?: string }>).detail?.date ?? null); };
    window.addEventListener('lumina_journal_open', handleOpen);
    return () => window.removeEventListener('lumina_journal_open', handleOpen);
  }, [isLoaded, loadReflectionByDate]);

  useEffect(() => {
    const clear = () => {
      setSearchQuery('');
      setMonthFilter('all');
      setRatingFilter('all');
      setShowFavOnly(false);
    };
    window.addEventListener('karmyatra:clear-filters', clear);
    return () => window.removeEventListener('karmyatra:clear-filters', clear);
  }, []);

  const filteredEntries = useMemo(() => {
    return reflections.filter((entry) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        !q ||
        journalFields(entry).some(field => `${field.heading} ${field.text}`.toLowerCase().includes(q));

      const matchesMonth =
        monthFilter === "all" || entry.date.startsWith(monthFilter);

      const matchesFav = !showFavOnly || entry.favorite || entry.favoriteWrong || entry.favoriteGood || entry.favoriteImprove;

      const matchesRating =
        ratingFilter === "all" || (entry.rating ?? 0) === Number(ratingFilter);

      return matchesSearch && matchesMonth && matchesFav && matchesRating;
    });
  }, [reflections, searchQuery, monthFilter, showFavOnly, ratingFilter]);

  useEffect(() => {
    setVisibleCount(ARCHIVE_PAGE_SIZE);
  }, [searchQuery, monthFilter, showFavOnly, ratingFilter]);

  const visibleEntries = useMemo(
    () => filteredEntries.slice(0, visibleCount),
    [filteredEntries, visibleCount],
  );
  const hasMoreEntries = visibleCount < filteredEntries.length || hasOlderEntries;

  const uniqueMonths = useMemo(() => {
    const months = new Set<string>();
    reflections.forEach((e) => months.add(e.date.substring(0, 7)));
    return Array.from(months).sort().reverse();
  }, [reflections]);

  const favCount = useMemo(() =>
    reflections.filter((e) => e.favorite || e.favoriteWrong || e.favoriteGood || e.favoriteImprove).length,
    [reflections]
  );

  if (!isLoaded) {
    return (
      <div className="app-glass-canvas min-h-0 flex flex-col bg-background lumina-mesh-bg">
        <main className="workspace-page relative flex-1 w-full">
        <div className="flex w-full flex-col gap-3.5 sm:gap-6" aria-label="Loading journal archive" aria-busy="true">
            <Skeleton className="h-14 w-56 rounded-xl bg-muted/50" />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-64 rounded-2xl border border-border/50 bg-card/45" />)}
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="app-glass-canvas min-h-0 flex flex-col bg-background lumina-mesh-bg">

      <main className="workspace-page relative flex-1 w-full">
        <div className="w-full flex flex-col gap-3.5 sm:gap-6">
          {error && <div role="status" className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-200">{error}</div>}
          {/* ── Page Header ── */}
          <div className="ui-enter-surface">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-5 h-px bg-primary/40 rounded-full" />
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary/80">
                Journal Archive
              </p>
            </div>
            <p className="text-sm text-muted-foreground mt-1.5">
              {reflections.length === 0
                ? "No entries yet — start reflecting on the Today tab."
                : `${reflections.length} journal ${reflections.length === 1 ? "entry" : "entries"} loaded${hasOlderEntries ? " · older entries available" : " in total"}`}
            </p>
            {chillTotal > 0 && <Link href="/focus?tab=break" className="mt-2 inline-flex rounded-lg bg-teal-600/10 px-2 py-1 text-xs font-medium text-teal-800 hover:underline dark:text-teal-200">Break Time · {chillTotal < 60 ? `${chillTotal}s` : formatDurationSeconds(chillTotal)}</Link>}
            <div className="h-1 w-12 bg-gradient-to-r from-primary to-primary/25 rounded-full mt-3" />
          </div>

          {/* ── Filters ── */}
          <div
            className="ui-enter-surface flex flex-col gap-3"
          >
            {/* Search */}
            <WorkspaceSearchInput
              data-keyboard-archive-search
              data-keyboard-fallback
              aria-label="Search archive"
              placeholder="Search your reflections..."
              value={searchQuery}
              onValueChange={setSearchQuery}
              variant="hero"
              containerClassName="flex-1"
            />
            {hasOlderEntries && (
              <p className="text-xs text-muted-foreground">
                Search, month, and favourite filters cover loaded entries. Load older entries below to expand the archive.
              </p>
            )}

            {/* Month filter + Rating filter + Favourites — wraps on small screens */}
            <div
              data-keyboard-filter-bar
              onKeyDown={(e) => {
                if (e.key === 'Escape' && e.target instanceof HTMLElement) e.target.blur();
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <select
                value={monthFilter}
                data-active-filter={monthFilter !== "all" ? "true" : undefined}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="flex-1 min-w-[130px] h-10 px-3 rounded-2xl border border-border/70 bg-card text-sm text-foreground
                         focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/50
                         transition-colors duration-200 cursor-pointer shadow-sm"
              >
                <option value="all">All time</option>
                {uniqueMonths.map((m) => (
                  <option key={m} value={m}>
                    {format(parseISO(`${m}-01`), "MMMM yyyy")}
                  </option>
                ))}
              </select>

              <select
                value={ratingFilter}
                data-active-filter={ratingFilter !== "all" ? "true" : undefined}
                onChange={(e) => setRatingFilter(e.target.value)}
                aria-label="Filter by day rating"
                className="flex-1 min-w-[130px] h-10 px-3 rounded-2xl border border-border/70 bg-card text-sm text-foreground
                         focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/50
                         transition-colors duration-200 cursor-pointer shadow-sm"
              >
                <option value="all">Any rating</option>
                <option value="0">Unrated / 0 ★</option>
                <option value="1">★☆☆☆☆ (1)</option>
                <option value="2">★★☆☆☆ (2)</option>
                <option value="3">★★★☆☆ (3)</option>
                <option value="4">★★★★☆ (4)</option>
                <option value="5">★★★★★ (5)</option>
              </select>

              <button
                type="button"
                data-active-filter={showFavOnly ? "true" : undefined}
                aria-pressed={showFavOnly}
                onClick={() => setShowFavOnly(!showFavOnly)}
                className={`flex items-center gap-2 px-4 py-2 h-10 rounded-2xl border text-sm font-medium transition-colors duration-200 shrink-0 ${
                  showFavOnly
                    ? "bg-amber-500/10 border-amber-500/40 text-amber-600 dark:text-amber-400 shadow-sm"
                    : "bg-card border-border/70 text-muted-foreground hover:text-foreground hover:border-border"
                }`}
              >
                <Star className={`w-4 h-4 transition-colors ${showFavOnly ? "fill-amber-400 text-amber-500" : ""}`} />
                Favourites
                {favCount > 0 && (
                  <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-full ${
                    showFavOnly
                      ? "bg-amber-500/20 text-amber-600 dark:text-amber-400"
                      : "bg-muted text-muted-foreground"
                  }`}>
                    {favCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* ── Grid or empty state ── */}
          {filteredEntries.length === 0 ? (
            <div
              className="ui-enter-surface flex flex-col items-center justify-center py-10 sm:py-20 gap-3.5 sm:gap-5 text-center"
            >
              <div className="w-16 h-16 rounded-2xl bg-muted/80 border border-border/50 flex items-center justify-center">
                {showFavOnly ? (
                  <Star className="w-7 h-7 text-muted-foreground/60" />
                ) : (
                  <CalendarDays className="w-7 h-7 text-muted-foreground/60" />
                )}
              </div>
              <div className="space-y-1.5">
                <h3 className="font-bold text-base text-foreground">
                  {reflections.length === 0
                    ? "No reflections yet"
                    : showFavOnly
                    ? "No favourites yet"
                    : "No results found"}
                </h3>
                <p className="text-sm text-muted-foreground max-w-[260px] leading-relaxed">
                  {reflections.length === 0
                    ? "Head to Today to write your first reflection."
                    : showFavOnly
                    ? "Open any journal entry and tap the ⭐ to favourite it."
                    : "Try a different search term or change the month filter."}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pb-6">
                {visibleEntries.map((entry) => (
                  <EntryCard
                    key={entry.date}
                    entry={entry}
                    onClick={anchor => { setEntryOpener(anchor); setSelectedEntry(entry); }}
                  />
                ))}
              </div>
              {hasMoreEntries && (
                <div className="flex justify-center pb-10">
                  <button
                    type="button"
                    disabled={loadingOlderEntries}
                    onClick={async () => {
                      if (visibleCount < filteredEntries.length) {
                        setVisibleCount((prev) => Math.min(filteredEntries.length, prev + ARCHIVE_PAGE_SIZE));
                        return;
                      }
                      await loadOlderEntries();
                      setVisibleCount((prev) => prev + ARCHIVE_PAGE_SIZE);
                    }}
                    className="rounded-xl border border-border/70 bg-card px-4 py-2 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-foreground transition-colors"
                  >
                    {loadingOlderEntries
                      ? "Loading older entries…"
                      : visibleCount < filteredEntries.length
                        ? `Show more entries (${filteredEntries.length - visibleCount} remaining)`
                        : "Load older entries"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      <EntryDetailModal
        anchorElement={entryOpener}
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
