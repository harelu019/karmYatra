import { useEffect, useState, type MouseEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpDown, CalendarPlus, CheckCircle2, Hourglass, Plus, Sparkles, X } from 'lucide-react';
import { SegmentCard } from './SegmentCard';
import type { HabitDefinition, HabitHistory, TimeSegment } from '../types/habits';

interface HabitsTimelineProps {
  segments: TimeSegment[];
  allDayHabits: HabitDefinition[];
  historyLogs?: HabitHistory;
  dateId?: string;
  loading: boolean;
  dateLabel?: string;
  /** Whether the rendered date is the actual current day (enables the live "now" line + past greying). */
  isToday?: boolean;
  onAdd: () => void;
  onEdit: (segment: TimeSegment) => void;
  onTrack?: (segment: TimeSegment) => void;
  onTrackAllDay?: () => void;
  onDelete: (id: string) => void;
  onSaveTemplate?: (segment: TimeSegment) => void;
  /** Quick-log a simple "what I did" event for an empty slot. */
  onQuickLog?: (startTime: string, endTime: string, name: string) => void;
}

const HOUR_HEIGHT = 92;
const ALL_DAY_HEIGHT = 112;
const TIMELINE_HEIGHT = HOUR_HEIGHT * 24 + ALL_DAY_HEIGHT;
const SEGMENT_COLORS = [
  'from-cyan-400 via-sky-500 to-indigo-500',
  'from-emerald-400 via-teal-500 to-cyan-500',
  'from-amber-300 via-orange-400 to-rose-400',
  'from-fuchsia-400 via-pink-500 to-rose-500',
  'from-lime-300 via-emerald-400 to-teal-500',
  'from-blue-400 via-violet-500 to-fuchsia-500',
];

function formatHour(hour: number): string {
  if (hour === 0) return '12 AM';
  if (hour === 12) return '12 PM';
  return hour > 12 ? `${hour - 12} PM` : `${hour} AM`;
}

function timeToHours(time: string): number {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return hour + minute / 60;
}

function hourToTime(hour: number): string {
  const clamped = Math.max(0, Math.min(24, hour));
  if (clamped >= 24) return '23:59';
  return `${String(Math.floor(clamped)).padStart(2, '0')}:00`;
}

function segmentStyle(segment: TimeSegment, index: number) {
  const start = timeToHours(segment.startTime);
  const end = timeToHours(segment.endTime);
  const top = Math.max(0, start * HOUR_HEIGHT);
  const height = Math.max(58, Math.min(TIMELINE_HEIGHT - top, (end - start) * HOUR_HEIGHT));
  const laneOffset = (index % 3) * 6;

  return {
    top,
    height,
    left: `${laneOffset}px`,
    right: `${Math.max(10, 18 - laneOffset)}px`,
    zIndex: 10 + index,
  };
}

function formatGapDuration(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

/** "2h 15m" / "45m" / "0m" phrasing for the end-of-day untracked-time summary. */
function formatHoursMinutes(totalMinutes: number): string {
  const rounded = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(rounded / 60);
  const minutes = rounded % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

interface TimelineGap {
  top: number;
  height: number;
  minutes: number;
  startHour: number;
  endHour: number;
}

function makeGap(startHour: number, endHour: number): TimelineGap | null {
  const gapHours = endHour - startHour;
  if (gapHours <= 0.05) return null;
  return {
    top: startHour * HOUR_HEIGHT,
    height: gapHours * HOUR_HEIGHT,
    minutes: Math.round(gapHours * 60),
    startHour,
    endHour,
  };
}

/** Empty (unallocated) stretches of the day, including before the first and after the last segment. */
function getTimelineGaps(segments: TimeSegment[]): TimelineGap[] {
  const sorted = [...segments].sort(
    (a, b) => timeToHours(a.startTime) - timeToHours(b.startTime),
  );
  const gaps: TimelineGap[] = [];

  if (sorted.length === 0) {
    const fullDay = makeGap(0, 24);
    if (fullDay) gaps.push(fullDay);
    return gaps;
  }

  const leading = makeGap(0, timeToHours(sorted[0].startTime));
  if (leading) gaps.push(leading);

  for (let i = 0; i < sorted.length - 1; i++) {
    const middle = makeGap(timeToHours(sorted[i].endTime), timeToHours(sorted[i + 1].startTime));
    if (middle) gaps.push(middle);
  }

  const trailing = makeGap(timeToHours(sorted[sorted.length - 1].endTime), 24);
  if (trailing) gaps.push(trailing);

  return gaps;
}

/** Snap a click's vertical offset (within the gap) to the nearest hour, clamped to the gap's bounds. */
function snapClickToHour(gap: TimelineGap, offsetY: number): { startHour: number; endHour: number } {
  const rawHour = gap.startHour + offsetY / HOUR_HEIGHT;
  const snapped = Math.min(23, Math.max(0, Math.round(rawHour)));
  const startHour = Math.max(gap.startHour, Math.min(snapped, gap.endHour - 0.01));
  const endHour = Math.min(24, startHour + 1);
  return { startHour: Math.floor(startHour), endHour };
}

/** Tracks the current time-of-day as decimal hours, refreshing every 30s so the "now" line stays live. */
function useNowHour(enabled: boolean): number {
  const [nowHour, setNowHour] = useState(() => {
    const now = new Date();
    return now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
  });

  useEffect(() => {
    if (!enabled) return;
    const tick = () => {
      const now = new Date();
      setNowHour(now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600);
    };
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [enabled]);

  return nowHour;
}

export function HabitsTimeline({
  segments,
  allDayHabits,
  historyLogs,
  dateId,
  loading,
  dateLabel = 'today',
  isToday = false,
  onAdd,
  onEdit,
  onTrack,
  onTrackAllDay,
  onDelete,
  onSaveTemplate,
  onQuickLog,
}: HabitsTimelineProps) {
  const activeAllDayHabits = allDayHabits.filter((habit) => !habit.archivedAt);
  const [quickLog, setQuickLog] = useState<{ top: number; startHour: number; endHour: number } | null>(null);
  const [quickLogText, setQuickLogText] = useState('');
  const nowHour = useNowHour(isToday);
  const nowTop = ALL_DAY_HEIGHT + nowHour * HOUR_HEIGHT;
  const untrackedMinutes = getTimelineGaps(segments).reduce((sum, gap) => sum + gap.minutes, 0);

  function handleGapClick(gap: TimelineGap, event: MouseEvent<HTMLDivElement>) {
    if (!onQuickLog) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const offsetY = event.clientY - rect.top;
    const { startHour, endHour } = snapClickToHour(gap, offsetY);
    setQuickLogText('');
    setQuickLog({ top: startHour * HOUR_HEIGHT, startHour, endHour });
  }

  function submitQuickLog() {
    const name = quickLogText.trim();
    if (!name || !quickLog || !onQuickLog) {
      setQuickLog(null);
      return;
    }
    onQuickLog(hourToTime(quickLog.startHour), hourToTime(quickLog.endHour), name);
    setQuickLog(null);
    setQuickLogText('');
  }

  return (
    <section className="relative -mx-3 sm:mx-0">
      <div className="sticky top-14 z-20 flex items-center justify-between gap-3 border-y border-border/50 bg-background/85 px-3 py-3 backdrop-blur-xl sm:top-16 sm:rounded-2xl sm:border">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">
            Daily Timeline
          </p>
          <p className="truncate text-xs text-muted-foreground">
            Custom blocks for {dateLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={onAdd}
          className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-lg shadow-primary/20 transition-all hover:bg-primary/95"
        >
          <Plus className="h-4 w-4" />
          Add
        </button>
      </div>

      <div className="h-[calc(100vh-14rem)] min-h-[560px] overflow-y-auto overscroll-contain rounded-none border-y border-border/40 bg-background/45 backdrop-blur-sm sm:mt-4 sm:h-[calc(100vh-16rem)] sm:rounded-3xl sm:border">
        <div className="relative" style={{ height: TIMELINE_HEIGHT }}>
          <div className="absolute left-0 right-0 top-0 border-b border-border/50 bg-background/40">
            <div className="flex min-h-[112px] gap-3">
              <div className="sticky left-0 z-[1] flex w-16 shrink-0 items-start bg-background/75 px-3 py-3 text-[10px] font-bold uppercase tracking-wide text-muted-foreground backdrop-blur-sm sm:w-20 sm:px-4">
                All Day
              </div>
              <button
                type="button"
                onClick={onTrackAllDay ?? (() => {})}
                className="my-3 mr-3 flex min-w-0 flex-1 flex-col items-start justify-center rounded-2xl border border-border/60 bg-card/70 px-4 py-3 text-left shadow-lg shadow-black/5 backdrop-blur-xl transition-colors hover:border-primary/35"
              >
                <div className="flex w-full items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-foreground">All-Day Habits</p>
                    <p className="mt-0.5 text-[11px] font-semibold text-muted-foreground">
                      Habits tracked throughout {dateLabel}
                    </p>
                  </div>
                  <Sparkles className="h-4 w-4 shrink-0 text-primary" />
                </div>
                {activeAllDayHabits.length > 0 ? (
                  <div className="mt-2 flex max-w-full flex-wrap gap-1.5 overflow-hidden">
                    {activeAllDayHabits.slice(0, 4).map((habit) => {
                      const state = dateId ? historyLogs?.[habit.id]?.[dateId] : undefined;
                      return (
                        <span
                          key={habit.id}
                          className="max-w-full truncate rounded-full border border-border/50 bg-background/50 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground"
                        >
                          {state?.status === 'finished' && <CheckCircle2 className="mr-1 inline h-3 w-3 text-emerald-500" />}
                          {habit.name}
                        </span>
                      );
                    })}
                    {activeAllDayHabits.length > 4 && (
                      <span className="rounded-full border border-border/50 bg-background/50 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                        +{activeAllDayHabits.length - 4}
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">Tap to track once all-day habits are added.</p>
                )}
              </button>
            </div>
          </div>

          {Array.from({ length: 24 }, (_, hour) => {
            const hourIsPast = isToday && hour + 1 <= nowHour;
            return (
              <div
                key={hour}
                className={`absolute left-0 right-0 border-t border-border/45 ${hourIsPast ? 'bg-muted-foreground/[0.03]' : ''}`}
                style={{ top: ALL_DAY_HEIGHT + hour * HOUR_HEIGHT, height: HOUR_HEIGHT }}
              >
                <div
                  className={`sticky left-0 z-[1] w-16 bg-background/75 px-3 py-2 text-[10px] font-bold uppercase tracking-wide backdrop-blur-sm sm:w-20 sm:px-4 ${
                    hourIsPast ? 'text-muted-foreground/40' : 'text-muted-foreground'
                  }`}
                >
                  {formatHour(hour)}
                </div>
              </div>
            );
          })}

          {isToday && (
            <div
              className="pointer-events-none absolute left-0 right-0 z-20 flex items-center"
              style={{ top: nowTop }}
            >
              <span className="ml-[52px] h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500 shadow-[0_0_0_3px_rgba(244,63,94,0.25)] sm:ml-[68px]" />
              <span className="h-[2px] flex-1 bg-gradient-to-r from-rose-500 via-rose-500 to-rose-500/40" />
            </div>
          )}

          <div className="absolute bottom-0 left-16 right-0 top-[112px] border-l border-border/50 sm:left-20">
            {loading ? (
              <div className="absolute left-4 right-4 top-20 flex flex-col gap-3">
                {[0, 1, 2].map((item) => (
                  <div
                    key={item}
                    className="h-24 animate-pulse rounded-2xl border border-border/50 bg-card/50"
                  />
                ))}
              </div>
            ) : segments.length === 0 ? (
              <>
                {getTimelineGaps(segments).map((gap, index) => (
                  <div
                    key={`gap-${index}`}
                    onClick={onQuickLog ? (event) => handleGapClick(gap, event) : undefined}
                    className={`absolute left-0 right-0 z-[2] ${onQuickLog ? 'cursor-pointer' : ''}`}
                    style={{ top: gap.top, height: gap.height }}
                  />
                ))}
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="pointer-events-none absolute left-4 right-4 top-16 rounded-2xl border border-dashed border-border bg-card/55 p-5 text-center backdrop-blur-xl"
                >
                  <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                    <CalendarPlus className="h-5 w-5" />
                  </div>
                  <h3 className="text-sm font-bold text-foreground">No segments yet</h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Add a named block, or tap anywhere on the timeline to log what you did.
                  </p>
                  <button
                    type="button"
                    onClick={onAdd}
                    className="pointer-events-auto mt-4 inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New Segment
                  </button>
                </motion.div>
              </>
            ) : (
              <>
                <AnimatePresence>
                  {segments.map((segment, index) => (
                    <div
                      key={segment.id}
                      className="absolute"
                      style={segmentStyle(segment, index)}
                    >
                      <SegmentCard
                        segment={segment}
                        colorClass={SEGMENT_COLORS[index % SEGMENT_COLORS.length]}
                        isPast={isToday && timeToHours(segment.endTime) <= nowHour}
                        onEdit={onEdit}
                        onTrack={onTrack ?? onEdit}
                        onDelete={onDelete}
                        onSaveTemplate={onSaveTemplate}
                      />
                    </div>
                  ))}
                </AnimatePresence>

                {getTimelineGaps(segments).map((gap, index) => {
                  const gapIsPast = isToday && gap.endHour <= nowHour;
                  return (
                    <div
                      key={`gap-${index}`}
                      onClick={onQuickLog ? (event) => handleGapClick(gap, event) : undefined}
                      className={`group absolute left-0 right-0 z-[5] flex items-center justify-center px-2 ${onQuickLog ? 'cursor-pointer' : 'pointer-events-none'} ${gapIsPast ? 'opacity-40 grayscale' : ''}`}
                      style={{ top: gap.top, height: gap.height }}
                    >
                      <span className="flex max-w-full items-center gap-1 rounded-full border border-dashed border-border/60 bg-background/70 px-2.5 py-1 text-[10px] font-semibold text-muted-foreground backdrop-blur-sm transition-colors group-hover:border-primary/40 group-hover:text-primary">
                        <ArrowUpDown className="h-3 w-3 shrink-0" />
                        <span className="truncate">{formatGapDuration(gap.minutes)} free · tap to log</span>
                      </span>
                    </div>
                  );
                })}
              </>
            )}

            {quickLog && onQuickLog && (
              <>
                <div
                  className="absolute inset-0 z-30"
                  onClick={() => setQuickLog(null)}
                />
                <div
                  className="absolute left-2 right-2 z-40 rounded-2xl border border-primary/40 bg-card/95 p-2.5 shadow-xl shadow-black/10 backdrop-blur-xl"
                  style={{ top: Math.min(quickLog.top, HOUR_HEIGHT * 24 - 110) }}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-primary/80">
                      {formatHour(quickLog.startHour)} – {formatHour(quickLog.endHour % 24)}
                    </p>
                    <button
                      type="button"
                      onClick={() => setQuickLog(null)}
                      aria-label="Cancel"
                      className="flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      submitQuickLog();
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      autoFocus
                      type="text"
                      value={quickLogText}
                      onChange={(event) => setQuickLogText(event.target.value)}
                      placeholder="What did you spend time on?"
                      className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-muted/50 px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                    <button
                      type="submit"
                      disabled={!quickLogText.trim()}
                      className="flex h-10 shrink-0 items-center justify-center rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground disabled:opacity-45"
                    >
                      Save
                    </button>
                  </form>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {!loading && (
        <div className="mt-3 flex items-center justify-center gap-2 px-3 sm:px-0">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-border/70 bg-card/60 px-3 py-1.5 text-[11px] font-semibold text-muted-foreground backdrop-blur-sm">
            <Hourglass className="h-3 w-3 shrink-0 text-muted-foreground/70" />
            <span className="font-bold text-foreground">{formatHoursMinutes(untrackedMinutes)}</span>
            untracked {dateLabel}
          </span>
        </div>
      )}
    </section>
  );
}
