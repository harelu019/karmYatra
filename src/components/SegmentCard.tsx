import React from 'react';
import { Clock, Edit3, Trash2 } from 'lucide-react';
import { motion } from 'framer-motion';
import type { TimeSegment } from '../types/habits';

interface SegmentCardProps {
  segment: TimeSegment;
  colorClass: string;
  onEdit: (segment: TimeSegment) => void;
  onTrack: (segment: TimeSegment) => void;
  onDelete: (id: string) => void;
}

function formatTime(time: string): string {
  const [hourValue, minuteValue] = time.split(':').map(Number);
  const ampm = hourValue >= 12 ? 'PM' : 'AM';
  const hour = hourValue % 12 || 12;
  return `${hour}:${String(minuteValue).padStart(2, '0')} ${ampm}`;
}

export const SegmentCard = React.memo(function SegmentCard({
  segment,
  colorClass,
  onEdit,
  onTrack,
  onDelete,
}: SegmentCardProps) {
  return (
    <motion.article
      layout
      initial={{ opacity: 0, scale: 0.96, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.2 }}
      onClick={() => onTrack(segment)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onTrack(segment);
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`Track ${segment.name}`}
      className="group h-full min-h-[58px] overflow-hidden rounded-2xl border border-white/20 bg-card/70 backdrop-blur-xl shadow-lg shadow-black/5 cursor-pointer"
    >
      <div className={`h-1.5 w-full bg-gradient-to-r ${colorClass}`} />
      <div className="flex h-[calc(100%-0.375rem)] flex-col gap-1.5 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold leading-tight text-foreground">
              {segment.name}
            </h3>
            <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <Clock className="h-3 w-3" />
              <span>
                {formatTime(segment.startTime)} - {formatTime(segment.endTime)}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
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

        {segment.habits.length > 0 && (
          <div className="flex flex-wrap gap-1.5 overflow-hidden">
            {segment.habits.slice(0, 4).map((habit, index) => (
              <span
                key={`${habit.id}-${index}`}
                className="max-w-full truncate rounded-full border border-border/50 bg-background/50 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground"
              >
                {habit.name}
              </span>
            ))}
            {segment.habits.length > 4 && (
              <span className="rounded-full border border-border/50 bg-background/50 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                +{segment.habits.length - 4}
              </span>
            )}
          </div>
        )}
      </div>
    </motion.article>
  );
});

