import { useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarPlus, CheckCircle2, Plus, Sparkles } from 'lucide-react';
import { SegmentCard } from './SegmentCard';
import type { HabitDefinition, TimeSegment } from '../types/habits';

interface HabitsTimelineProps {
  segments: TimeSegment[];
  allDayHabits: HabitDefinition[];
  loading: boolean;
  dateLabel?: string;
  onAdd: () => void;
  onEdit: (segment: TimeSegment) => void;
  onTrack?: (segment: TimeSegment) => void;
  onTrackAllDay?: () => void;
  onDelete: (id: string) => void;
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

export function HabitsTimeline({
  segments,
  allDayHabits,
  loading,
  dateLabel = 'today',
  onAdd,
  onEdit,
  onTrack,
  onTrackAllDay,
  onDelete,
}: HabitsTimelineProps) {
  const handleDelete = useCallback(
    (id: string) => {
      if (confirm('Delete this time segment?')) {
        onDelete(id);
      }
    },
    [onDelete]
  );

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
                {allDayHabits.length > 0 ? (
                  <div className="mt-2 flex max-w-full flex-wrap gap-1.5 overflow-hidden">
                    {allDayHabits.slice(0, 4).map((habit) => (
                      <span
                        key={habit.id}
                        className="max-w-full truncate rounded-full border border-border/50 bg-background/50 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground"
                      >
                        {habit.state.status === 'finished' && <CheckCircle2 className="mr-1 inline h-3 w-3 text-emerald-500" />}
                        {habit.name}
                      </span>
                    ))}
                    {allDayHabits.length > 4 && (
                      <span className="rounded-full border border-border/50 bg-background/50 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                        +{allDayHabits.length - 4}
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">Tap to track once all-day habits are added.</p>
                )}
              </button>
            </div>
          </div>

          {Array.from({ length: 24 }, (_, hour) => (
            <div
              key={hour}
              className="absolute left-0 right-0 border-t border-border/45"
              style={{ top: ALL_DAY_HEIGHT + hour * HOUR_HEIGHT, height: HOUR_HEIGHT }}
            >
              <div className="sticky left-0 z-[1] w-16 bg-background/75 px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-muted-foreground backdrop-blur-sm sm:w-20 sm:px-4">
                {formatHour(hour)}
              </div>
            </div>
          ))}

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
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="absolute left-4 right-4 top-16 rounded-2xl border border-dashed border-border bg-card/55 p-5 text-center backdrop-blur-xl"
              >
                <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <CalendarPlus className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-bold text-foreground">No segments yet</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Add a named block and list the habits that belong there.
                </p>
                <button
                  type="button"
                  onClick={onAdd}
                  className="mt-4 inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Segment
                </button>
              </motion.div>
            ) : (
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
                      onEdit={onEdit}
                      onTrack={onTrack ?? onEdit}
                      onDelete={handleDelete}
                    />
                  </div>
                ))}
              </AnimatePresence>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
