// ─── EntryCompareView ────────────────────────────────────────────────
// Feature 4: Renders the old-entry vs today's-entry comparison.
// Desktop: side-by-side. Mobile: stacked. Old entry is muted, today's
// entry is full-brightness — same field color tokens as ReflectionCard.

import { format, parseISO, differenceInCalendarDays } from "date-fns";
import { motion } from "framer-motion";
import { CalendarClock, Star } from "lucide-react";
import type { ReflectionEntry } from "@/hooks/useReflections";
import type { DayState, DayTimingStatus } from "@/types/dayCycle";
import { formatVarianceLabel } from "@/utils/dayScheduleTiming";
import { formatDurationSeconds } from "@/utils/focusTime";
import { journalFields, journalRatingScale } from "@/utils/journalMethods";

export interface DayContextSummary {
  dateId: string;
  focusSeconds: number;
  chillSeconds: number;
  habitsCompleted: number;
  habitsTotal: number;
  tasksCompleted: number;
  tasksPlanned: number;
  blocksCount?: number;
  dayStatus?: DayState;
  startedAt?: string;
  endedAt?: string;
  expectedStartTime?: string;
  expectedEndTime?: string;
  startStatus?: DayTimingStatus;
  endStatus?: DayTimingStatus;
  startVarianceMinutes?: number;
  endVarianceMinutes?: number;
}

function formatIsoClock(iso?: string): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return format(new Date(ms), "HH:mm");
}

function DayContextStrip({
  context,
  muted,
  onInspectDay,
}: {
  context: DayContextSummary;
  muted: boolean;
  onInspectDay?: (dateId: string) => void;
}) {
  const startClock = formatIsoClock(context.startedAt);
  const endClock = formatIsoClock(context.endedAt);
  const breakLabel =
    context.chillSeconds > 0 && context.chillSeconds < 60
      ? `${context.chillSeconds}s`
      : formatDurationSeconds(context.chillSeconds);
  const startVar = formatVarianceLabel(context.startVarianceMinutes, context.startStatus);
  const endVar = formatVarianceLabel(context.endVarianceMinutes, context.endStatus);

  return (
    <div
      className={`rounded-xl border px-3 py-2.5 ${
        muted ? "border-border/40 bg-muted/15" : "border-border/60 bg-muted/25"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums text-muted-foreground">
          <span className="text-foreground font-medium">Focus {formatDurationSeconds(context.focusSeconds)}</span>
          <span>·</span>
          <span>Break {breakLabel}</span>
          <span>·</span>
          <span>Habits {context.habitsCompleted}/{context.habitsTotal}</span>
          <span>·</span>
          <span>Tasks {context.tasksCompleted}/{context.tasksPlanned}</span>
          {typeof context.blocksCount === "number" && context.blocksCount > 0 && (
            <>
              <span>·</span>
              <span>{context.blocksCount} {context.blocksCount === 1 ? "block" : "blocks"}</span>
            </>
          )}
        </div>
        {onInspectDay && (
          <button
            type="button"
            onClick={() => onInspectDay(context.dateId)}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border/60 bg-card px-2.5 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/10"
          >
            <CalendarClock className="h-3.5 w-3.5" />
            <span>Inspect Full Day</span>
          </button>
        )}
      </div>

      {(startClock || endClock) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
          {startClock && (
            <span>
              Started <strong className="font-semibold text-foreground">{startClock}</strong>
              {context.expectedStartTime ? ` vs ${context.expectedStartTime}` : ""}
              {startVar ? ` (${startVar})` : ""}
            </span>
          )}
          {endClock && (
            <span>
              Closed <strong className="font-semibold text-foreground">{endClock}</strong>
              {context.expectedEndTime ? ` vs ${context.expectedEndTime}` : ""}
              {endVar ? ` (${endVar})` : ""}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function FieldRow({
  label,
  color,
  text,
  muted,
}: {
  label: string;
  color: string;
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
        className={`flex items-center gap-2 mb-1.5 text-[11px] font-bold uppercase tracking-[0.08em] ${
          muted ? "text-muted-foreground/65" : "text-foreground"
        }`}
      >
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        <span>{label}</span>
      </div>
      <p
        className={`text-sm leading-relaxed whitespace-pre-wrap ${
          muted ? "text-muted-foreground/75" : "text-foreground"
        }`}
      >
        {text.trim() ? text : <span className="italic text-muted-foreground/45">Nothing logged</span>}
      </p>
    </div>
  );
}

function EntryColumn({
  entry,
  context,
  fallbackDateId,
  dateLabel,
  muted,
  onInspectDay,
}: {
  entry: ReflectionEntry | null;
  context?: DayContextSummary | null;
  fallbackDateId?: string;
  dateLabel: string;
  muted: boolean;
  onInspectDay?: (dateId: string) => void;
}) {
  const fields = entry ? journalFields(entry) : [];
  const ratingScale = entry ? journalRatingScale(entry) : 0;
  const displayDateId = entry?.date ?? context?.dateId ?? fallbackDateId;

  return (
    <div
      className={`app-glass-surface flex-1 rounded-2xl border p-4 flex flex-col gap-3 ${
        muted ? "border-border/45 bg-muted/10 opacity-90" : "border-primary/30 bg-card shadow-sm"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`text-xs font-bold uppercase tracking-[0.1em] ${
            muted ? "text-muted-foreground/75" : "text-primary"
          }`}
        >
          {dateLabel}
        </span>
        <div className="flex items-center gap-2.5">
          {entry?.rating && entry.rating > 0 && ratingScale > 0 ? (
            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums text-amber-600 dark:text-amber-400">
              <Star className="h-3 w-3 fill-current" />
              {entry.rating}/{ratingScale}
            </span>
          ) : null}
          {displayDateId && (
            <span className="text-[11px] text-muted-foreground/70 tabular-nums">
              {format(parseISO(displayDateId), "MMM d, yyyy")}
            </span>
          )}
        </div>
      </div>

      {context && (
        <DayContextStrip context={context} muted={muted} onInspectDay={onInspectDay} />
      )}

      {entry ? (
        fields.map((f, idx) => (
          <FieldRow key={`${f.heading}-${idx}`} label={f.heading} color={f.color} text={f.text} muted={muted} />
        ))
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 py-5 text-center">
          <p className="text-sm text-muted-foreground/70 italic">
            No journal entry logged for today yet.
          </p>
          {!context && displayDateId && onInspectDay && (
            <button
              type="button"
              onClick={() => onInspectDay(displayDateId)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border/60 bg-muted/25 px-3 text-xs font-semibold text-primary hover:bg-primary/10"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              <span>Inspect Today</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function EntryCompareView({
  oldEntry,
  todayEntry,
  todayId,
  oldContext,
  todayContext,
  onInspectDay,
}: {
  oldEntry: ReflectionEntry;
  todayEntry: ReflectionEntry | null;
  todayId?: string;
  oldContext?: DayContextSummary | null;
  todayContext?: DayContextSummary | null;
  onInspectDay?: (dateId: string) => void;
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
      <EntryColumn
        entry={oldEntry}
        context={oldContext}
        fallbackDateId={oldEntry.date}
        dateLabel={`${daysAgo} days ago`}
        muted
        onInspectDay={onInspectDay}
      />
      <EntryColumn
        entry={todayEntry}
        context={todayContext}
        fallbackDateId={todayId}
        dateLabel="Today"
        muted={false}
        onInspectDay={onInspectDay}
      />
    </motion.div>
  );
}
