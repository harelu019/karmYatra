import { DailyBlockAccent, DailyBlockCapacityFill, formatBlockClock } from './DailyBlockAppearance';
import { useSmoothCompletion } from '@/hooks/useSmoothCompletion';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightToLine, Check, Clock, Copy, Edit3, History, Hourglass, MoreVertical, Moon, NotebookPen, Pause, Play, Plus, Save, Split, Trash2, Timer } from 'lucide-react';
import type { HabitDefinition, HabitState, TimeSegment } from '../types/habits';
import type { SegmentTask } from '../types/tasks';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { getSegmentCapacity, getOverageColor, getCapacityLabel } from '../utils/taskCapacity';
import { formatDurationSeconds } from '../utils/focusTime';

interface SegmentCardProps {
  segment: TimeSegment;
  colorClass: string;
  /** True once this segment's end time is behind the live clock (today's view only). */
  isPast?: boolean;
  /** This segment's one-time tasks (item 6: shown alongside habits with status coloring). */
  tasks?: SegmentTask[];
  /** habitId -> status/value for the current date, used to color-code each habit chip. */
  habitStates?: Record<string, { status: string; value?: number }>;
  /** Logged focus time in seconds for this segment. */
  focusedSeconds?: number;
  onEdit: (segment: TimeSegment) => void;
  onTrack: (segment: TimeSegment) => void;
  habitCanToggle?: (habit: HabitDefinition) => boolean;
  onToggleHabit?: (habit: HabitDefinition, state: HabitState) => Promise<void>;
  onDelete: (id: string) => void;
  onSaveTemplate?: (segment: TimeSegment) => void;
  onStartFocus?: (segment: TimeSegment) => void;
  /** Starts a drag-to-move gesture from the card body (mousedown/touchstart). Omit to disable dragging. */
  onMoveStart?: (event: React.MouseEvent<HTMLElement> | React.TouchEvent<HTMLElement>) => void;
  /** Shows a "move to tomorrow" button; provided only for the day's last eligible segment. */
  onMoveToTomorrow?: (id: string) => void;
  /** Backward-compatible alias for older callers. */
  onExtendToNextDay?: (id: string) => void;
  /** Shows a "split into two halves" button. */
  onSplit?: (id: string) => void;
  /** Shows a "duplicate segment" button; creates an independent copy at the same time slot. */
  onDuplicate?: (id: string) => void;
  /** Plan 2: Toggle status of a nested task */
  onToggleTask?: (taskId: string) => void | Promise<void>;
  /** Plan 2: Start or pause Focus session for a specific task */
  onStartFocusTask?: (task: SegmentTask) => void;
  /** Currently running focus task id so inline icon smoothly toggles Play/Pause */
  activeFocusTaskId?: string | null;
  /** Plan 2: Quick add a task directly into this segment */
  onQuickAddTask?: (segmentId: string, segmentName: string) => void;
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

/** Chip background/border/text classes matching the emerald (finished) / amber (skipped) convention used elsewhere in the app. */
function habitChipTone(state?: { status: string; value?: number }): string {
  if (!state) return 'border-border/50 bg-background/50 text-muted-foreground';
  if (state.status === 'finished') {
    return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300';
  }
  if (state.status === 'skipped') {
    return 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300';
  }
  return 'border-border/50 bg-background/50 text-muted-foreground';
}

function taskChipTone(finished: boolean): string {
  return finished
    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
    : 'border-border/50 bg-background/50 text-muted-foreground';
}

interface ChipItem {
  activate?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  checked?: boolean;
  disabled?: boolean;
  key: string;
  label: string;
  tone: string;
}

/**
 * Renders chips (habits + tasks) into whatever vertical space its parent gives it, showing as
 * many as actually fit and collapsing the remainder into a single "+N" chip — instead of a
 * hardcoded slice, so a taller card (e.g. after a drag-resize) reveals more items automatically.
 */
function ChipOverflowList({ items }: { items: ChipItem[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  // Start optimistic (show everything) so there's no flash-of-empty on first paint; the
  // layout effect immediately corrects this before the browser paints.
  const [visibleCount, setVisibleCount] = useState(items.length);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const measure = measureRef.current;
    if (!container || !measure) return;

    const recompute = () => {
      const maxHeight = container.clientHeight;
      const chipEls = Array.from(measure.children) as HTMLElement[];
      // The reserved "+N" chip is always the last measured child.
      const overflowChipHeight = chipEls[chipEls.length - 1]?.offsetHeight ?? 0;

      if (maxHeight <= 0 || chipEls.length <= 1) {
        setVisibleCount(items.length);
        return;
      }

      let fitCount = 0;
      let usedHeight = 0;
      for (let i = 0; i < items.length; i++) {
        const el = chipEls[i];
        if (!el) break;
        const rowBottom = el.offsetTop + el.offsetHeight;
        // Every remaining item fits with room to spare — no overflow chip needed.
        if (rowBottom <= maxHeight) {
          usedHeight = rowBottom;
          fitCount = i + 1;
          continue;
        }
        break;
      }

      if (fitCount >= items.length) {
        setVisibleCount(items.length);
        return;
      }

      // Not everything fit: reserve room for the "+N" chip on the last visible row.
      while (fitCount > 0) {
        const lastVisible = chipEls[fitCount - 1];
        const rowTop = lastVisible.offsetTop;
        if (rowTop + overflowChipHeight <= maxHeight || fitCount === 1) break;
        fitCount -= 1;
      }
      setVisibleCount(fitCount);
      void usedHeight;
    };

    recompute();
    const observer = new ResizeObserver(recompute);
    observer.observe(container);
    return () => observer.disconnect();
  }, [items]);

  const hiddenCount = items.length - visibleCount;

  return (
    <div ref={containerRef} className="relative min-h-0 flex-1 overflow-hidden">
      {/* Invisible measuring copy: every chip plus one "+N" placeholder, laid out identically
          to the real render, so we can read each chip's offsetTop/offsetHeight before painting. */}
      <div
        ref={measureRef}
        aria-hidden="true"
        className="pointer-events-none invisible absolute left-0 right-0 top-0 flex flex-wrap gap-1.5"
      >
        {items.map((item) => (
          <span
            key={`measure-${item.key}`}
            className="max-w-full truncate rounded-full border px-2 py-0.5 text-[10px] font-semibold"
          >
            {item.label}
          </span>
        ))}
        <span className="rounded-full border px-2 py-0.5 text-[10px] font-semibold">+00</span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {items.slice(0, visibleCount).map(item => {
          const classes = `max-w-full truncate rounded-full border px-2 py-0.5 text-[10px] font-semibold ${item.tone}`;
          return item.activate ? <button type="button" key={item.key} className={classes}
            disabled={item.disabled} aria-pressed={item.checked} onClick={item.activate}>{item.label}</button>
            : <span key={item.key} className={classes}>{item.label}</span>;
        })}
        {hiddenCount > 0 && (
          <span className="rounded-full border border-border/50 bg-background/50 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
            +{hiddenCount}
          </span>
        )}
      </div>
    </div>
  );
}

export const SegmentCard = React.memo(function SegmentCard({
  segment,
  colorClass,
  isPast = false,
  tasks = [],
  habitStates,
  focusedSeconds = 0,
  onEdit,
  onTrack,
  onToggleHabit,
  habitCanToggle,
  onDelete,
  onSaveTemplate,
  onStartFocus,
  onMoveStart,
  onMoveToTomorrow,
  onExtendToNextDay,
  onSplit,
  onDuplicate,
  onToggleTask,
  onStartFocusTask,
  activeFocusTaskId,
  onQuickAddTask,
}: SegmentCardProps) {
  const completion = useSmoothCompletion(segment.id);
  const visibleHabits = segment.habits.filter((habit) => !habit.archivedAt);
  const isLogged = Boolean(segment.isLogged);
  const isFadedPast = isPast && !isLogged;

  // Capacity computation — used for the background fill and label.
  const capacity = getSegmentCapacity(segment, tasks);
  const capacityLabel = getCapacityLabel(capacity);

  // Habits first (in segment order), then tasks — a single combined, space-aware list.
  // Each entry is rendered as a status-colored chip; overflow beyond what fits collapses to "+N".
  // Memoized on primitive values (ids/names/statuses) rather than the `tasks`/`habitStates`
  // object identities — both are rebuilt fresh by the parent on every render (e.g. while a
  // sibling segment is being dragged), and a new array reference there would otherwise
  // needlessly re-trigger ChipOverflowList's ResizeObserver measurement effect on every one
  // of those unrelated re-renders.
  const habitStatusKey = visibleHabits
    .map((habit) => `${habit.id}:${habitStates?.[habit.id]?.status ?? 'pending'}`)
    .join('|');
  const taskStatusKey = tasks.map((task) => `${task.id}:${task.status}`).join('|');

  const combinedItems = useMemo<
    Array<
      | { kind: 'habit'; key: string; label: string; tone: string }
      | { kind: 'task'; key: string; label: string; tone: string }
    >
  >(
    () => [
      ...visibleHabits.map((habit, index) => ({
        kind: 'habit' as const,
        key: `${habit.id}-${index}`,
        label: habit.name + (habit.type === 'numerical' && habit.unit ? ` · ${habit.unit}` : ''),
        tone: habitChipTone(habitStates?.[habit.id]),
      })),
      ...tasks.map((task) => ({
        kind: 'task' as const,
        key: task.id,
        label: task.title,
        tone: taskChipTone(task.status === 'finished'),
      })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally keyed on the
    // derived primitive strings above, not on the habits/tasks/habitStates object identities.
    [habitStatusKey, taskStatusKey],
  );

  return (
    <article
      onClick={isLogged ? undefined : () => onTrack(segment)}
      onMouseDown={onMoveStart}
      onTouchStart={onMoveStart}
      onKeyDown={
        isLogged
          ? undefined
          : (event) => {
              if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault();
                onTrack(segment);
              }
            }
      }
      data-keyboard-item={isLogged ? undefined : segment.id}
      role={isLogged ? undefined : 'button'}
      tabIndex={isLogged ? undefined : 0}
      aria-label={isLogged ? undefined : `Track ${segment.name}`}
      className={`ui-enter-surface app-glass-surface group relative h-full min-h-[58px] overflow-hidden rounded-2xl shadow-lg shadow-black/5 transition-opacity ${
        isLogged ? '' : 'cursor-pointer'
      } ${
        onMoveStart ? 'active:cursor-grabbing' : ''
      } ${
        isLogged
          ? 'border border-dashed border-muted-foreground/40 bg-muted/40 surface-tint'
          : 'border border-white/20 app-panel-fill'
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
        <DailyBlockAccent colorClass={colorClass} className={`h-1.5 w-full ${isFadedPast ? 'opacity-60' : ''}`} />
      )}

      {!isLogged && <DailyBlockCapacityFill capacity={capacity} />}

      {/* Content sits above the fill layer via relative z-10 */}
      <div className="relative z-10 flex h-[calc(100%-0.375rem)] flex-col gap-1.5 p-3">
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
              {!isLogged && segment.notes && (
                <span title={segment.notes} className="shrink-0">
                  <NotebookPen className="h-3 w-3 text-primary/70" aria-label="Has notes" />
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-medium text-muted-foreground">
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {formatBlockClock(segment.startTime)} - {formatBlockClock(segment.endTime)}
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
              {focusedSeconds > 0 && (
                <span className="flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-500 border border-emerald-500/25">
                  <Timer className="h-2.5 w-2.5" />
                  {formatDurationSeconds(focusedSeconds)} focused
                </span>
              )}
              {/* Capacity label — only when there's something meaningful to show */}
              {!isLogged && capacityLabel && (
                <span
                  className="flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-bold"
                  style={
                    capacity.isOverbooked
                      ? {
                          color: getOverageColor(capacity.overageRatio),
                          backgroundColor: `${getOverageColor(capacity.overageRatio)}22`,
                        }
                      : undefined
                  }
                  aria-label={capacityLabel}
                >
                  {!capacity.isOverbooked && (
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-primary/50" />
                  )}
                  <span className={capacity.isOverbooked ? '' : 'text-primary/80'}>
                    {capacityLabel}
                  </span>
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {onQuickAddTask && !isLogged && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onQuickAddTask(segment.id, segment.name);
                }}
                aria-label="Add task to this segment"
                title="Add task to block"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  onClick={(event) => event.stopPropagation()}
                  aria-label="More segment actions"
                  title="More actions"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                >
                  <MoreVertical className="h-3.5 w-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-56 rounded-2xl"
                onClick={(event) => event.stopPropagation()}
              >
                {onStartFocus && (
                  <DropdownMenuItem
                    onClick={(event) => {
                      event.stopPropagation();
                      onStartFocus(segment);
                    }}
                    className="mx-1 cursor-pointer gap-2 rounded-xl text-primary font-semibold"
                  >
                    <Timer className="h-3.5 w-3.5 text-primary" />
                    Start Focus Session
                  </DropdownMenuItem>
                )}
                {onSplit && (
                  <DropdownMenuItem
                    onClick={(event) => {
                      event.stopPropagation();
                      onSplit(segment.id);
                    }}
                    className="mx-1 cursor-pointer gap-2 rounded-xl"
                  >
                    <Split className="h-3.5 w-3.5" />
                    Split into two halves
                  </DropdownMenuItem>
                )}
                {onDuplicate && (
                  <DropdownMenuItem
                    onClick={(event) => {
                      event.stopPropagation();
                      onDuplicate(segment.id);
                    }}
                    className="mx-1 cursor-pointer gap-2 rounded-xl"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Duplicate segment
                  </DropdownMenuItem>
                )}
                {(onMoveToTomorrow ?? onExtendToNextDay) && (
                  <DropdownMenuItem
                    onClick={(event) => {
                      event.stopPropagation();
                      (onMoveToTomorrow ?? onExtendToNextDay)?.(segment.id);
                    }}
                    className="mx-1 cursor-pointer gap-2 rounded-xl"
                  >
                    <ArrowRightToLine className="h-3.5 w-3.5" />
                    Move to tomorrow
                  </DropdownMenuItem>
                )}
                {onSaveTemplate && (
                  <DropdownMenuItem
                    onClick={(event) => {
                      event.stopPropagation();
                      onSaveTemplate(segment);
                    }}
                    className="mx-1 cursor-pointer gap-2 rounded-xl"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save as template
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onClick={(event) => {
                    event.stopPropagation();
                    onEdit(segment);
                  }}
                  className="mx-1 cursor-pointer gap-2 rounded-xl"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit segment
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={(event) => {
                    event.stopPropagation();
                    onDelete(segment.id);
                  }}
                  className="mx-1 cursor-pointer gap-2 rounded-xl text-rose-500 focus:text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete segment
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {isLogged ? (
          segment.description && (
            <p className="line-clamp-2 text-[11px] italic leading-snug text-muted-foreground">
              {segment.description}
            </p>
          )
        ) : (
          <div className="flex flex-col gap-1.5">
            {/* Habits first */}
            {visibleHabits.length > 0 && (
              <ChipOverflowList
                items={visibleHabits.map((habit, index) => ({
                  key: `${habit.id}-${index}`,
                  label:
                    habit.name +
                    (habit.type === 'numerical' && habit.unit ? ` · ${habit.unit}` : ''),
                  tone: habitChipTone(habitStates?.[habit.id]),
                  checked: habit.type === 'checkmark' ? completion.isCompleting(habit.id) ||
                    (!completion.isReopening(habit.id) && habitStates?.[habit.id]?.status === 'finished') : undefined,
                  disabled: completion.isSaving(habit.id) || (habitCanToggle ? !habitCanToggle(habit) : false),
                  activate: (event: React.MouseEvent<HTMLButtonElement>) => {
                    event.stopPropagation();
                    if (!onToggleHabit || habit.type !== 'checkmark') { onTrack(segment); return; }
                    const prior = habitStates?.[habit.id];
                    const done = prior?.status === 'finished';
                    completion.toggleCompletion(habit.id, done, event.currentTarget,
                      () => onToggleHabit(habit, { ...prior, status: done ? 'pending' : 'finished' }));
                  },
                }))}
              />
            )}

            {/* Nested Tasks inside Segment block */}
            {tasks && tasks.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-border/30">
                {tasks.map((task) => {
                  const isDone = (task.status === 'finished' && !completion.isReopening(task.id)) || completion.isCompleting(task.id);
                  return (
                    <div
                      key={task.id}
                      data-completing={completion.isCompleting(task.id)}
                      onClick={(e) => e.stopPropagation()}
                      className={`app-glass-surface flex items-center justify-between gap-1.5 px-2 py-1 rounded-xl text-xs transition ${
                        isDone
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                          : 'bg-background/60 border border-border/40 text-foreground hover:bg-background/90'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          completion.toggleCompletion(task.id, task.status === 'finished', e.currentTarget, () => onToggleTask?.(task.id));
                        }}
                        role="checkbox" aria-checked={isDone} aria-label={`${isDone ? 'Reopen' : 'Complete'} ${task.title}`} disabled={completion.isSaving(task.id)}
                        className="completion-checkbox task-completion-checkbox size-3.5"
                      >
                        <Check aria-hidden="true" />
                      </button>

                      <span
                        className={`completion-title truncate flex-1 font-medium ${
                          isDone ? 'line-through text-muted-foreground' : ''
                        }`}
                      >
                        {task.title}
                      </span>

                      {task.estimatedMinutes && (
                        <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                          ~{task.estimatedMinutes}m
                        </span>
                      )}

                      {!isDone && onStartFocusTask && (() => {
                        const isFocusedHere = activeFocusTaskId === task.id;
                        return (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStartFocusTask(task);
                            }}
                            aria-pressed={isFocusedHere}
                            aria-label={isFocusedHere ? `Pause focus on ${task.title}` : `Focus on ${task.title}`}
                            className={`relative flex size-6 items-center justify-center rounded-md transition-[color,background-color,transform] duration-150 shrink-0 active:scale-95 ${
                              isFocusedHere
                                ? 'bg-primary text-primary-foreground'
                                : 'text-muted-foreground hover:bg-primary/15 hover:text-primary'
                            }`}
                            title={isFocusedHere ? 'Pause focus' : 'Focus on this task'}
                          >
                            <Play className={`absolute size-3 fill-current transition-[opacity,transform] duration-150 ${isFocusedHere ? 'scale-50 opacity-0' : 'scale-100 opacity-100'}`} />
                            <Pause className={`absolute size-3 fill-current transition-[opacity,transform] duration-150 ${isFocusedHere ? 'scale-100 opacity-100' : 'scale-50 opacity-0'}`} />
                          </button>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
});
