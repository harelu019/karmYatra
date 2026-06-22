import * as React from "react";
import { useState, useMemo } from "react";
import { format, parseISO } from "date-fns";
import { motion } from "framer-motion";
import { Navbar } from "@/components/Navbar";
import { EntryDetailModal } from "@/components/EntryDetailModal";
import { useReflections, ReflectionEntry } from "@/hooks/useReflections";
import { Search, CalendarDays, ChevronRight } from "lucide-react";

function EntryCard({
  entry,
  onClick,
  index,
}: {
  entry: ReflectionEntry;
  onClick: () => void;
  index: number;
}) {
  const fields = [
    { icon: "⚠️", text: entry.wrong,   colorClass: "text-rose-600 dark:text-rose-400",   bg: "bg-rose-50/60 dark:bg-rose-950/30",   border: "border-rose-200/50 dark:border-rose-800/40" },
    { icon: "✨", text: entry.good,    colorClass: "text-amber-600 dark:text-amber-400",  bg: "bg-amber-50/60 dark:bg-amber-950/30",  border: "border-amber-200/50 dark:border-amber-800/40" },
    { icon: "🚀", text: entry.improve, colorClass: "text-emerald-600 dark:text-emerald-400", bg: "bg-emerald-50/60 dark:bg-emerald-950/30", border: "border-emerald-200/50 dark:border-emerald-800/40" },
  ];

  const filledCount = fields.filter((f) => f.text).length;

  return (
    <motion.button
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index * 0.06, 0.4), ease: [0.22, 1, 0.36, 1] }}
      onClick={onClick}
      data-testid={`card-accomplishment-${entry.date}`}
      className="w-full text-left group"
    >
      <div className="h-full rounded-2xl border border-border/50 bg-card hover:border-primary/30 hover:shadow-lg transition-all duration-200 overflow-hidden flex flex-col">

        {/* Card header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-border/40 bg-muted/20">
          <div>
            <p className="font-bold text-sm sm:text-base text-foreground leading-tight">
              {format(parseISO(entry.date), "EEE, MMM d")}
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
              {format(parseISO(entry.date), "yyyy")} · {filledCount}/3 fields
            </p>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground/40 group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
        </div>

        {/* Field pills */}
        <div className="flex flex-col gap-2 p-4 flex-1">
          {fields.map((f, i) => (
            <div
              key={i}
              className={`flex items-start gap-2.5 rounded-xl px-3 py-2.5 border ${f.bg} ${f.border}`}
            >
              <span className="text-sm flex-shrink-0 mt-px">{f.icon}</span>
              <p className={`text-xs sm:text-sm leading-snug line-clamp-2 ${f.text ? "text-foreground/80" : "text-muted-foreground/40 italic"}`}>
                {f.text || "Nothing logged"}
              </p>
            </div>
          ))}
        </div>

        {/* Footer hint */}
        <div className="px-4 py-2.5 border-t border-border/30 text-[11px] font-medium text-primary opacity-0 group-hover:opacity-100 transition-opacity">
          Tap to read full entry →
        </div>
      </div>
    </motion.button>
  );
}

export default function Accomplishments() {
  const { reflections, isLoaded } = useReflections();
  const [selectedEntry, setSelectedEntry] = useState<ReflectionEntry | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [monthFilter, setMonthFilter] = useState("all");

  const filteredEntries = useMemo(() => {
    return reflections.filter((entry) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch = !q ||
        entry.wrong.toLowerCase().includes(q) ||
        entry.good.toLowerCase().includes(q) ||
        entry.improve.toLowerCase().includes(q);

      const matchesMonth = monthFilter === "all" || entry.date.startsWith(monthFilter);
      return matchesSearch && matchesMonth;
    });
  }, [reflections, searchQuery, monthFilter]);

  const uniqueMonths = useMemo(() => {
    const months = new Set<string>();
    reflections.forEach((e) => months.add(e.date.substring(0, 7)));
    return Array.from(months).sort().reverse();
  }, [reflections]);

  if (!isLoaded) return null;

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Navbar />

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 flex flex-col gap-8">

        {/* ── Header ── */}
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="space-y-1"
        >
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <span>📚</span> History
          </p>
          <h1 className="text-[1.75rem] sm:text-4xl font-bold tracking-tight text-foreground">
            Accomplishments
          </h1>
          <p className="text-sm text-muted-foreground">
            {reflections.length === 0
              ? "No entries yet — start reflecting on the Today tab."
              : `${reflections.length} journal ${reflections.length === 1 ? "entry" : "entries"} total`}
          </p>
          <div className="h-0.5 w-16 bg-gradient-to-r from-primary to-primary/20 rounded-full mt-3" />
        </motion.div>

        {/* ── Filters — stacked on mobile ── */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.15 }}
          className="flex flex-col sm:flex-row gap-3"
        >
          {/* Search */}
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              placeholder="Search entries..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-11 pl-10 pr-4 rounded-xl border border-border bg-background text-sm placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-all"
            />
          </div>

          {/* Month filter */}
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="h-11 px-4 rounded-xl border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-all sm:w-44 cursor-pointer"
          >
            <option value="all">All time</option>
            {uniqueMonths.map((m) => (
              <option key={m} value={m}>
                {format(parseISO(`${m}-01`), "MMMM yyyy")}
              </option>
            ))}
          </select>
        </motion.div>

        {/* ── Entry grid / empty state ── */}
        {filteredEntries.length === 0 ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex flex-col items-center justify-center py-24 gap-4 text-center"
          >
            <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center">
              <CalendarDays className="w-7 h-7 text-muted-foreground" />
            </div>
            <div className="space-y-1.5">
              <h3 className="font-semibold text-foreground">
                {reflections.length === 0 ? "No entries yet" : "No results found"}
              </h3>
              <p className="text-sm text-muted-foreground max-w-xs">
                {reflections.length === 0
                  ? "Go to Today to write your first reflection."
                  : "Try a different search or change the month filter."}
              </p>
            </div>
          </motion.div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pb-10">
            {filteredEntries.map((entry, i) => (
              <EntryCard
                key={entry.date}
                entry={entry}
                onClick={() => setSelectedEntry(entry)}
                index={i}
              />
            ))}
          </div>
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
