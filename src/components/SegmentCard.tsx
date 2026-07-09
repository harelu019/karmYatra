import React from 'react';
import { ArrowRightToLine, Clock, Edit3, History, Hourglass, Moon, Save, Trash2 } from 'lucide-react';
import { motion } from 'framer-motion';
import type { TimeSegment } from '../types/habits';

interface SegmentCardProps {
  segment: TimeSegment;
  colorClass: string;
  /** True once this segment's end time is behind the live clock (today's view only). */
  isPast?: boolean;
  onEdit: (segment: TimeSegment) => void;
  onTrack: (segment: TimeSegment) => void;
  onDelete: (id: string) => void;
  onSaveTemplate?: (segment: TimeSegment) => void;
  /** Starts a drag-to-move gesture from the card body (mousedown/touchstart). Omit to disable dragging. */
  onMoveStart?: (event: React.MouseEvent<HTMLElement> | React.TouchEvent<HTMLElement>) => void;
  /** Shows a "move to tomorrow" button; provided only for the day's last eligible segment. */
  onMoveToTomorrow?: (id: string) => void;
  /** Backward-compatible alias for older callers. */
  onExtendToNextDay?: (id: string) => void;
}

function formatTime(time: string): string {
  const [hourValue, minuteValue] = time.split(':').map(Number);
  const ampm = hourValue >= 12 ? 'PM' : 'AM';
  const hour = hourValue % 12 || 12;
  return `${hour}:${String(minuteValue).padStart(2, '0')} ${ampm}`;
}

function formatDuration(startTime: string, endTime: string): string {
  const [startHour, startMinute] = startTime.split(':').map(Number);
  const [endHour, endMinute] = endTime.split(':').map(Number);
  let totalMinutes = (endHour * 60 + endMinute) - (startHour * 60 + startMinute);
  if (totalMinutes <= 0) totalMinutes += 24 * 60;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export const SegmentCard = React.memo(function SegmentCard({
  segment,
  colorClass,
  isPast = false,
  onEdit,
  onTrack,
  onDelete,
  onSaveTemplate,
  onMoveStart,
  onMoveToTomorrow,
  onExtendToNextDay,
}: SegmentCardProps) {
  const visibleHabits = segment.habits.filter((habit) => !habit.archivedAt);
  const isLogged = Boolean(segment.isLogged);
  const isFadedPast = isPast && !isLogged;

  return (
    <motion.article
      layout
      initial={{ opacity: 0, scale: 0.96, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.2 }}
      onClick={isLogged ? undefined : () => onTrack(segment)}
      onMouseDown={onMoveStart}
      onTouchStart={onMoveStart}
      onKeyDown={
        isLogged
          ? undefined
          : (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onTrack(segment);
              }
            }
      }
      role={isLogged ? undefined : 'button'}
      tabIndex={isLogged ? undefined : 0}
      aria-label={isLogged ? undefined : `Track ${segment.name}`}
      className={`group h-full min-h-[58px] overflow-hidden rounded-2xl backdrop-blur-xl shadow-lg shadow-black/5 transition-opacity ${
        isLogged ? '' : 'cursor-pointer'
      } ${
        onMoveStart ? 'active:cursor-grabbing' : ''
      } ${
        isLogged
          ? 'border border-dashed border-muted-foreground/40 bg-muted/40'
          : 'border border-white/20 bg-card/70'
      } ${isFadedPast ? 'opacity-55 grayscale-[35%]' : ''}`}
      style={
        isLogged
          ? {
              backgroundImage:
                'repeating-linear-gradient(135deg, rgba(148,163,184,0.14) 0px, rgba(148,163,184,0.14) 1px, transparent 1px, transparent 7px)',
            }
          : undefined
      }
    >
      {isLogged ? (
        <div className="h-1.5 w-full bg-muted-foreground/30" />
      ) : (
        <div className={`h-1.5 w-full bg-gradient-to-r ${colorClass} ${isFadedPast ? 'opacity-60' : ''}`} />
      )}
      <div className="flex h-[calc(100%-0.375rem)] flex-col gap-1.5 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {isLogged && (
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-muted-foreground/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-muted-foreground">
                  <History className="h-2.5 w-2.5" />
                  Logged
                </span>
              )}
              {segment.isDefaultSleep && (
                <Moon className="h-3.5 w-3.5 shrink-0 text-indigo-400" aria-hidden="true" />
              )}
              <h3 className="truncate text-sm font-bold leading-tight text-foreground">
                {segment.name}
              </h3>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-medium text-muted-foreground">
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {formatTime(segment.startTime)} - {formatTime(segment.endTime)}
              </span>
              <span className="flex items-center gap-1">
                <Hourglass className="h-3 w-3" />
                {formatDuration(segment.startTime, segment.endTime)}
              </span>
              {segment.endsNextDay && (
                <span className="flex items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-[9px] font-bold text-primary">
                  <ArrowRightToLine className="h-2.5 w-2.5" />
                  Tomorrow
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {(onMoveToTomorrow ?? onExtendToNextDay) && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  (onMoveToTomorrow ?? onExtendToNextDay)?.(segment.id);
                }}
                aria-label="Move to tomorrow"
                title="Move to tomorrow"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
              >
                <ArrowRightToLine className="h-3.5 w-3.5" />
              </button>
            )}
            {onSaveTemplate && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSaveTemplate(segment);
                }}
                aria-label="Save segment as template"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
              >
                <Save className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onEdit(segment);
              }}
              aria-label="Edit segment"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Edit3 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onDelete(segment.id);
              }}
              aria-label="Delete segment"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-500"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {isLogged ? (
          segment.description && (
            <p className="line-clamp-2 text-[11px] italic leading-snug text-muted-foreground">
              {segment.description}
            </p>
          )
        ) : (
          visibleHabits.length > 0 && (
            <div className="flex flex-wrap gap-1.5 overflow-hidden">
              {visibleHabits.slice(0, 4).map((habit, index) => (
                <span
                  key={`${habit.id}-${index}`}
                  className="max-w-full truncate rounded-full border border-border/50 bg-background/50 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground"
                >
                  {habit.name}
                  {habit.type === 'numerical' && habit.unit ? ` · ${habit.unit}` : ''}
                </span>
              ))}
              {visibleHabits.length > 4 && (
                <span className="rounded-full border border-border/50 bg-background/50 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                  +{visibleHabits.length - 4}
                </span>
              )}
            </div>
          )
        )}
      </div>
    </motion.article>
  );
});

