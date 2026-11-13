// ─── EntryCompareView ────────────────────────────────────────────────
// Feature 4: Renders the old-entry vs today's-entry comparison.
// Desktop: side-by-side. Mobile: stacked. Old entry is muted, today's
// entry is full-brightness — same field color tokens as ReflectionCard.

import { format, parseISO, differenceInCalendarDays } from "date-fns";
import { motion } from "framer-motion";
import type { ReflectionEntry } from "@/hooks/useReflections";

const FIELD_CONFIG = [
  { key: "wrong" as const, emoji: "💭", label: "What I did wrong" },
  { key: "good" as const, emoji: "⭐", label: "What I'm proud of" },
  { key: "improve" as const, emoji: "🌱", label: "Tomorrow's intentions" },
];

function FieldRow({
  emoji,
  label,
  text,
  muted,
}: {
  emoji: string;
  label: string;
  text: string;
  muted: boolean;
}) {
  return (
    <div
      className={`app-glass-surface rounded-xl border p-3.5 ${
        muted ? "border-border/40 bg-muted/20" : "border-border/60 bg-card"
      }`}
    >
      <div
        className={`flex items-center gap-1.5 mb-1.5 text-[11px] font-bold uppercase tracking-[0.08em] ${
          muted ? "text-muted-foreground/60" : "text-primary"
        }`}
      >
        <span>{emoji}</span>
        <span>{label}</span>
      </div>
      <p
        className={`text-sm leading-relaxed whitespace-pre-wrap ${
          muted ? "text-muted-foreground/70" : "text-foreground"
        }`}
      >
        {text || <span className="italic text-muted-foreground/45">Nothing logged</span>}
      </p>
    </div>
  );
}

function EntryColumn({
  entry,
  dateLabel,
  muted,
}: {
  entry: ReflectionEntry | null;
  dateLabel: string;
  muted: boolean;
}) {
  return (
    <div
      className={`app-glass-surface flex-1 rounded-2xl border p-4 flex flex-col gap-3 ${
        muted ? "border-border/40 bg-muted/10 opacity-80" : "border-primary/30 bg-card shadow-sm"
      }`}
    >
      <div className="flex items-center justify-between">
        <span
          className={`text-xs font-bold uppercase tracking-[0.1em] ${
            muted ? "text-muted-foreground/60" : "text-primary"
          }`}
        >
          {dateLabel}
        </span>
        {entry && (
          <span className="text-[11px] text-muted-foreground/60 tabular-nums">
            {format(parseISO(entry.date), "MMM d, yyyy")}
          </span>
        )}
      </div>

      {entry ? (
        FIELD_CONFIG.map((f) => (
          <FieldRow key={f.key} emoji={f.emoji} label={f.label} text={entry[f.key]} muted={muted} />
        ))
      ) : (
        <p className="text-sm text-muted-foreground/60 italic py-4 text-center">
          No entry logged for today yet.
        </p>
      )}
    </div>
  );
}

export function EntryCompareView({
  oldEntry,
  todayEntry,
}: {
  oldEntry: ReflectionEntry;
  todayEntry: ReflectionEntry | null;
}) {
  const daysAgo = differenceInCalendarDays(new Date(), parseISO(oldEntry.date));

  return (
    <motion.div
      key={oldEntry.date}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="flex flex-col md:flex-row gap-4"
    >
      <EntryColumn entry={oldEntry} dateLabel={`${daysAgo} days ago`} muted />
      <EntryColumn entry={todayEntry} dateLabel="Today" muted={false} />
    </motion.div>
  );
}
