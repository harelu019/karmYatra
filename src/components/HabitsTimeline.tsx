import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowUpDown,
  CalendarPlus,
  CheckCircle2,
  Hourglass,
  Moon,
  Plus,
  Settings2,
  Sparkles,
  X,
} from "lucide-react";
import { SegmentCard } from "./SegmentCard";
import type {
  HabitDefinition,
  HabitHistory,
  TimeSegment,
} from "../types/habits";
import type { SegmentTask } from "../types/tasks";

interface HabitsTimelineProps {
  segments: TimeSegment[];
  /** Read-only overnight overflow segments carried over from the previous day (endsNextDay: true there). */
  incomingSegments?: TimeSegment[];
  allDayHabits: HabitDefinition[];
  historyLogs?: HabitHistory;
  dateId?: string;
  loading: boolean;
  dateLabel?: string;
  /** Whether the rendered date is the actual current day (enables the live "now" line + past greying). */
  isToday?: boolean;
  /** User's configured sleep window (from Settings). Shades the corresponding stretch(es) of this day's grid. */
  sleepWindow?: { startTime: string; endTime: string } | null;
  /** Opens the default sleep block settings from the shaded sleep window. */
  onOpenSleepSettings?: () => void;
  onAdd: () => void;
  onEdit: (segment: TimeSegment) => void;
  onTrack?: (segment: TimeSegment) => void;
  onTrackAllDay?: () => void;
  onDelete: (id: string) => void;
  onSaveTemplate?: (segment: TimeSegment) => void;
  /** Commit a drag-to-move or drag-to-resize change (new start/end time) for a segment. */
  onResize?: (id: string, startTime: string, endTime: string, endsNextDay: boolean) => void;
  /** Moves a segment to tomorrow using the card action button. */
  onMoveToTomorrow?: (id: string) => void;
  /** Backward-compatible alias for older callers. */
  onExtendToNextDay?: (id: string) => void;
  /** Splits a segment into two equal-duration halves using the card action button. */
  onSplit?: (id: string) => void;
  /** Duplicates a segment into an independent copy at the same time slot using the card action button. */
  onDuplicate?: (id: string) => void;
  /** Looks up this segment's one-time tasks (item 6: shown alongside habits on the card, space permitting). */
  getTasksForSegment?: (segmentId: string) => SegmentTask[];
  /** Toggle a nested task's status */
  onToggleTask?: (taskId: string) => void;
  /** Start Focus session for a specific task */
  onStartFocusTask?: (task: SegmentTask) => void;
  /** Quick add a task directly into this segment */
  onQuickAddTask?: (segmentId: string, segmentName: string) => void;
  /** Quick-log a simple "what I did" event for an empty slot. */
  onQuickLog?: (
    startTime: string,
    endTime: string,
    name: string,
    description?: string,
  ) => void;
}

const HOUR_HEIGHT = 92;
const ALL_DAY_HEIGHT = 112;
const TIMELINE_HEIGHT = HOUR_HEIGHT * 24 + ALL_DAY_HEIGHT;
const SEGMENT_COLORS = [
  "from-cyan-400 via-sky-500 to-indigo-500",
  "from-emerald-400 via-teal-500 to-cyan-500",
  "from-amber-300 via-orange-400 to-rose-400",
  "from-fuchsia-400 via-pink-500 to-rose-500",
  "from-lime-300 via-emerald-400 to-teal-500",
  "from-blue-400 via-violet-500 to-fuchsia-500",
];

function formatHour(hour: number): string {
  if (hour === 0) return "12 AM";
  if (hour === 12) return "12 PM";
  return hour > 12 ? `${hour - 12} PM` : `${hour} AM`;
}

/** "9:05 AM" style label for a decimal-hour value, used in the live drag preview. */
function formatHourMinute(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24;
  const h = Math.floor(normalized);
  const m = Math.round((normalized - h) * 60);
  const ampm = h >= 12 ? "PM" : "AM";
  const displayHour = h % 12 || 12;
  return `${displayHour}:${String(m).padStart(2, "0")} ${ampm}`;
}

function timeToHours(time: string): number {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return hour + minute / 60;
}

/** Converts decimal hours to "HH:MM", snapped to 5-minute increments. Used for drag interactions. */
function hourToTimeSnapped(hour: number): string {
  const totalMinutes =
    Math.round(Math.max(0, Math.min(24 * 60 - 5, hour * 60)) / 5) * 5;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Builds a map of segment id → z-index so that shorter (smaller) segments always
 * render above longer ones. When two segments fully overlap, the shorter one would
 * otherwise be hidden under the taller element — this ensures it stays on top.
 *
 * Algorithm: sort all segments by duration ascending (shortest first = highest
 * z-index), using the original array index as a stable tiebreaker. The dragging
 * segment overrides this with z-40 at the call site, so it never interferes.
 */
function computeZIndices(segments: TimeSegment[]): Map<string, number> {
  const ranked = segments
    .map((seg, idx) => ({
      id: seg.id,
      duration: effectiveEndHours(seg) - timeToHours(seg.startTime),
      idx,
    }))
    // Shorter duration → higher z-index rank (comes later in sorted order)
    .sort((a, b) => b.duration - a.duration || a.idx - b.idx);

  const map = new Map<string, number>();
  ranked.forEach((item, rank) => {
    // rank 0 = longest segment → lowest z-index (10)
    // rank n-1 = shortest segment → highest z-index (10 + n - 1)
    map.set(item.id, 10 + rank);
  });
  return map;
}

function segmentStyle(
  segment: TimeSegment,
  index: number,
  zIndex: number,
) {
  const start = timeToHours(segment.startTime);
  // Overnight segments are clipped at midnight on today's grid; the overflow renders
  // separately (as a read-only incoming block) at the top of tomorrow's grid.
  const end = effectiveEndHours(segment);
  const top = Math.max(0, start * HOUR_HEIGHT);
  const height = Math.max(
    58,
    Math.min(TIMELINE_HEIGHT - top, (end - start) * HOUR_HEIGHT),
  );
  const laneOffset = (index % 3) * 6;

  return {
    top,
    height,
    left: `${laneOffset}px`,
    right: `${Math.max(10, 18 - laneOffset)}px`,
    zIndex,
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

/** A segment's end hour as it should be treated on today's grid: clipped to midnight when it overflows into tomorrow. */
function effectiveEndHours(segment: TimeSegment): number {
  return segment.endsNextDay ? 24 : timeToHours(segment.endTime);
}

/**
 * Empty (unallocated) stretches of the day, including before the first and after the last
 * segment. `incomingSegments` (yesterday's overnight overflow, occupying 0 -> their endTime)
 * are folded in as occupied time too, so quick-log gaps never overlap a carried-over block.
 */
function getTimelineGaps(segments: TimeSegment[], incomingSegments: TimeSegment[] = []): TimelineGap[] {
  const occupied = [
    ...segments.map((segment) => [timeToHours(segment.startTime), effectiveEndHours(segment)] as const),
    ...incomingSegments.map((segment) => [0, Math.min(24, Math.max(0, timeToHours(segment.endTime)))] as const),
  ]
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);

  const gaps: TimelineGap[] = [];

  if (occupied.length === 0) {
    const fullDay = makeGap(0, 24);
    if (fullDay) gaps.push(fullDay);
    return gaps;
  }

  // Merge overlapping/adjacent occupied ranges first, so overlapping incoming + same-day
  // blocks don't produce a false gap between them.
  const merged: (readonly [number, number])[] = [];
  for (const [start, end] of occupied) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) {
      merged[merged.length - 1] = [last[0], Math.max(last[1], end)];
    } else {
      merged.push([start, end]);
    }
  }

  const leading = makeGap(0, merged[0][0]);
  if (leading) gaps.push(leading);

  for (let i = 0; i < merged.length - 1; i++) {
    const middle = makeGap(merged[i][1], merged[i + 1][0]);
    if (middle) gaps.push(middle);
  }

  const trailing = makeGap(merged[merged.length - 1][1], 24);
  if (trailing) gaps.push(trailing);

  return gaps;
}

/**
 * Converts a (possibly midnight-wrapping) sleep window into 0-2 shaded bands within a single
 * 24h day grid. E.g. 23:00-07:00 becomes [23-24] (tonight's bedtime) and [0-7] (this morning's
 * wake-up), so every day's timeline shows both halves of the user's sleep schedule.
 */
function getSleepBands(
  sleepWindow: { startTime: string; endTime: string } | null | undefined,
) {
  if (!sleepWindow) return [];
  const start = timeToHours(sleepWindow.startTime);
  const end = timeToHours(sleepWindow.endTime);
  if (start === end) return [];

  if (start < end) {
    return [{ top: start * HOUR_HEIGHT, height: (end - start) * HOUR_HEIGHT }];
  }
  // Wraps midnight: shade start→24 and 0→end.
  return [
    { top: start * HOUR_HEIGHT, height: (24 - start) * HOUR_HEIGHT },
    { top: 0, height: end * HOUR_HEIGHT },
  ];
}

/** Same bands as getSleepBands but in raw [startHour, endHour) form, for overlap math (untracked time, hours-left). */
function getSleepHourRanges(
  sleepWindow: { startTime: string; endTime: string } | null | undefined,
): Array<{ start: number; end: number }> {
  if (!sleepWindow) return [];
  const start = timeToHours(sleepWindow.startTime);
  const end = timeToHours(sleepWindow.endTime);
  if (start === end) return [];
  if (start < end) return [{ start, end }];
  return [
    { start, end: 24 },
    { start: 0, end },
  ];
}

/** Minutes of overlap between an [startHour, endHour) range and the sleep window(s). */
function sleepOverlapMinutes(
  startHour: number,
  endHour: number,
  sleepRanges: Array<{ start: number; end: number }>,
): number {
  let minutes = 0;
  for (const range of sleepRanges) {
    const overlapStart = Math.max(startHour, range.start);
    const overlapEnd = Math.min(endHour, range.end);
    if (overlapEnd > overlapStart) minutes += (overlapEnd - overlapStart) * 60;
  }
  return minutes;
}

/**
 * Snap a click's vertical offset (within the gap) to the nearest hour, clamped to the gap's
 * actual bounds. Gaps that are shorter than an hour, or don't start on the hour, can't fit a
 * whole snapped hour without spilling into the adjacent occupied segment — so in that case the
 * result is clamped to the gap's real edges instead of being forced onto an hour boundary.
 */
function snapClickToHour(
  gap: TimelineGap,
  offsetY: number,
): { startHour: number; endHour: number } {
  const rawHour = gap.startHour + offsetY / HOUR_HEIGHT;
  const snapped = Math.round(rawHour);
  const latestStart = Math.max(gap.startHour, gap.endHour - 1);
  const startHour = Math.min(Math.max(gap.startHour, snapped), latestStart);
  const endHour = Math.min(gap.endHour, startHour + 1);
  return { startHour, endHour };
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
      setNowHour(
        now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600,
      );
    };
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [enabled]);

  return nowHour;
}

export function HabitsTimeline({
  segments,
  incomingSegments = [],
  allDayHabits,
  historyLogs,
  dateId,
  loading,
  dateLabel = "today",
  isToday = false,
  sleepWindow,
  onOpenSleepSettings,
  onAdd,
  onEdit,
  onTrack,
  onTrackAllDay,
  onDelete,
  onSaveTemplate,
  onQuickLog,
  onResize,
  onMoveToTomorrow,
  onExtendToNextDay,
  onSplit,
  onDuplicate,
  getTasksForSegment,
  onToggleTask,
  onStartFocusTask,
  onQuickAddTask,
}: HabitsTimelineProps) {
  const activeAllDayHabits = allDayHabits.filter((habit) => !habit.archivedAt);
  // Every non-logged segment can be moved to tomorrow — there's no reason to restrict this
  // to a single "latest ending" segment now that the move is a real, safe cross-day
  // relocation (see moveSegmentToTomorrow in useHabits.ts) rather than a same-day overnight
  // extension. A segment that already ends next day has nowhere further to move to, so
  // that's the only case still excluded.
  const moveToTomorrow = onMoveToTomorrow ?? onExtendToNextDay;
  const [quickLog, setQuickLog] = useState<{
    top: number;
    startHour: number;
    endHour: number;
  } | null>(null);
  const [quickLogText, setQuickLogText] = useState("");
  const [quickLogDescription, setQuickLogDescription] = useState("");
  const nowHour = useNowHour(isToday);
  const nowTop = ALL_DAY_HEIGHT + nowHour * HOUR_HEIGHT;
  const sleepBands = getSleepBands(sleepWindow);
  const sleepHourRanges = getSleepHourRanges(sleepWindow);
  const totalSleepMinutes = sleepHourRanges.reduce(
    (sum, range) => sum + (range.end - range.start) * 60,
    0,
  );
  const untrackedMinutes = getTimelineGaps(segments, incomingSegments).reduce((sum, gap) => {
    const asleep = sleepOverlapMinutes(
      gap.startHour,
      gap.endHour,
      sleepHourRanges,
    );
    return sum + Math.max(0, gap.minutes - asleep);
  }, 0);
  const minutesLeftToday = Math.max(
    0,
    (24 - nowHour) * 60 - sleepOverlapMinutes(nowHour, 24, sleepHourRanges),
  );

  /** Live preview (start/end hours) while a segment is being dragged; committed to onResize on release. */
  const [dragPreview, setDragPreview] = useState<{
    id: string;
    startHour: number;
    endHour: number;
  } | null>(null);
  const dragState = useRef<{
    id: string;
    mode: "move" | "resize-top" | "resize-bottom";
    startClientY: number;
    originalStart: number;
    originalEnd: number;
    moved: boolean;
    armed: boolean;
    // Pixels the container has been auto-scrolled since this drag began. Added to the raw
    // pointer delta so the segment keeps growing/moving even while the pointer itself is
    // held stationary at the viewport's edge.
    scrollOffset: number;
  } | null>(null);
  const dragCleanup = useRef<(() => void) | null>(null);
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Set right before a drag/resize ends when real movement occurred, so the browser's
  // synthetic click that follows mouseup/touchend on the same element can be swallowed
  // instead of firing onTrack. Cleared once consumed by that click.
  const justDraggedId = useRef<string | null>(null);
  // The timeline's scrollable viewport — auto-scrolled during a drag when the pointer
  // nears its top/bottom edge, so dragging past the visible area doesn't require the
  // user to manually scroll and restart the gesture.
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const autoScrollFrame = useRef<number | null>(null);
  const autoScrollSpeed = useRef(0);

  function stopAutoScroll() {
    if (autoScrollFrame.current !== null) {
      cancelAnimationFrame(autoScrollFrame.current);
      autoScrollFrame.current = null;
    }
    autoScrollSpeed.current = 0;
  }

  /**
   * While a drag/resize is active, scrolls the timeline viewport when the pointer sits within
   * EDGE_ZONE px of the container's top or bottom edge — proportionally faster the closer the
   * pointer is to the edge — so a drag can keep going past what's currently on screen without
   * the user having to stop, manually scroll, and restart the gesture. Each scrolled pixel is
   * also added to the active drag's accumulated scroll offset, so the segment keeps growing/
   * moving even while the pointer itself is held stationary at the edge.
   */
  function updateAutoScroll(clientY: number, onScrollTick: (deltaY: number) => void) {
    const container = scrollContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const EDGE_ZONE = 56;
    const MAX_SPEED = 14;

    let speed = 0;
    const distanceFromTop = clientY - rect.top;
    const distanceFromBottom = rect.bottom - clientY;
    if (distanceFromTop >= 0 && distanceFromTop < EDGE_ZONE) {
      speed = -MAX_SPEED * (1 - distanceFromTop / EDGE_ZONE);
    } else if (distanceFromBottom >= 0 && distanceFromBottom < EDGE_ZONE) {
      speed = MAX_SPEED * (1 - distanceFromBottom / EDGE_ZONE);
    }

    autoScrollSpeed.current = speed;

    if (speed !== 0 && autoScrollFrame.current === null) {
      const step = () => {
        const el = scrollContainerRef.current;
        if (!el || autoScrollSpeed.current === 0) {
          autoScrollFrame.current = null;
          return;
        }
        const before = el.scrollTop;
        el.scrollTop += autoScrollSpeed.current;
        const actualDelta = el.scrollTop - before;
        if (actualDelta !== 0) onScrollTick(actualDelta);
        autoScrollFrame.current = requestAnimationFrame(step);
      };
      autoScrollFrame.current = requestAnimationFrame(step);
    } else if (speed === 0) {
      stopAutoScroll();
    }
  }

  // Guards against a leaked window listener if the component unmounts (e.g. route change) mid-drag.
  useEffect(() => {
    return () => {
      if (armTimer.current) clearTimeout(armTimer.current);
      dragCleanup.current?.();
      dragCleanup.current = null;
      dragState.current = null;
      stopAutoScroll();
    };
  }, []);

  function beginDrag(
    event: ReactMouseEvent<HTMLElement> | ReactTouchEvent<HTMLElement>,
    segment: TimeSegment,
    mode: "move" | "resize-top" | "resize-bottom",
  ) {
    if (!onResize) return;
    if ("button" in event && event.button !== 0) return;
    const isTouch = "touches" in event;
    // Touch needs a brief "hold to arm" delay so a fast scroll swipe starting on a
    // segment/handle isn't mistaken for a drag or resize. Mouse arms instantly since
    // there's no scroll-gesture ambiguity with a pointer device.
    const ARM_DELAY_MS = 180;
    const SCROLL_CANCEL_TOLERANCE = 6;

    if (!isTouch) event.stopPropagation();
    const clientY = isTouch ? event.touches[0].clientY : event.clientY;

    dragState.current = {
      id: segment.id,
      mode,
      startClientY: clientY,
      originalStart: timeToHours(segment.startTime),
      // Use the clipped (same-day) end as the drag's starting point. A resize-bottom drag
      // is still allowed to extend past this (see resize-bottom branch below), which is how
      // dragging a segment past midnight into tomorrow is supported.
      originalEnd: effectiveEndHours(segment),
      moved: false,
      armed: !isTouch,
      scrollOffset: 0,
    };

    if (!isTouch) {
      setDragPreview({
        id: segment.id,
        startHour: dragState.current.originalStart,
        endHour: dragState.current.originalEnd,
      });
    }

    const handlePointerMove = (
      moveEvent: globalThis.MouseEvent | globalThis.TouchEvent,
    ) => {
      const drag = dragState.current;
      if (!drag) return;
      const currentY =
        "touches" in moveEvent
          ? moveEvent.touches[0].clientY
          : moveEvent.clientY;

      if (!drag.armed) {
        // Not armed yet: if the finger has already moved past the tolerance, this is a
        // scroll gesture, not a drag attempt — bail out entirely and let the page scroll.
        if (Math.abs(currentY - drag.startClientY) > SCROLL_CANCEL_TOLERANCE) {
          if (armTimer.current) {
            clearTimeout(armTimer.current);
            armTimer.current = null;
          }
          cleanupListeners();
          stopAutoScroll();
          dragState.current = null;
        }
        return;
      }

      if ("touches" in moveEvent) moveEvent.preventDefault();
      const deltaHours =
        (currentY - drag.startClientY + drag.scrollOffset) / HOUR_HEIGHT;
      if (Math.abs(currentY - drag.startClientY) > 3) drag.moved = true;

      // Check whether the pointer is near the viewport's top/bottom edge and, if so, start
      // (or keep) auto-scrolling. Each scrolled pixel is folded into scrollOffset above so
      // the segment keeps extending even while the pointer itself stays put at the edge.
      updateAutoScroll(currentY, (scrolledPixels) => {
        const activeDrag = dragState.current;
        if (!activeDrag) return;
        activeDrag.scrollOffset += scrolledPixels;
        handlePointerMove(moveEvent);
      });

      let nextStart = drag.originalStart;
      let nextEnd = drag.originalEnd;
      const duration = drag.originalEnd - drag.originalStart;
      const MIN_DURATION = 5 / 60;

      if (drag.mode === "move") {
        nextStart = Math.max(
          0,
          Math.min(24 - duration, drag.originalStart + deltaHours),
        );
        nextEnd = nextStart + duration;
      } else if (drag.mode === "resize-top") {
        nextStart = Math.max(
          0,
          Math.min(
            drag.originalEnd - MIN_DURATION,
            drag.originalStart + deltaHours,
          ),
        );
        nextEnd = drag.originalEnd;
      } else {
        // Resizing the bottom handle may now run past midnight into tomorrow — capped at a
        // full 24h from this segment's own start, i.e. up to (but not past) the same
        // time-of-day tomorrow.
        nextEnd = Math.min(
          drag.originalStart + 24,
          Math.max(
            drag.originalStart + MIN_DURATION,
            drag.originalEnd + deltaHours,
          ),
        );
        nextStart = drag.originalStart;
      }

      setDragPreview({ id: drag.id, startHour: nextStart, endHour: nextEnd });
    };

    const handlePointerUp = () => {
      const drag = dragState.current;
      if (armTimer.current) {
        clearTimeout(armTimer.current);
        armTimer.current = null;
      }
      cleanupListeners();
      stopAutoScroll();

      if (drag && drag.armed && drag.moved) {
        if (drag.mode === "move") {
          justDraggedId.current = drag.id;
          // Safety net: if the browser never dispatches the expected synthetic click
          // (e.g. iOS Safari suppresses it after touchmove's preventDefault), this
          // clears the flag on the next tick so a later, unrelated tap on the same
          // segment is never incorrectly swallowed.
          setTimeout(() => {
            if (justDraggedId.current === drag.id) justDraggedId.current = null;
          }, 0);
        }
        setDragPreview((current) => {
          if (current && current.id === drag.id) {
            const startTime = hourToTimeSnapped(current.startHour);
            // A resize-bottom drag may now push endHour past 24 (into tomorrow); wrap it
            // back into a 0-24 clock time and flag the segment as ending next day whenever
            // that happens. Move/resize-top never exceed 24, so this is a no-op for them.
            const endsNextDay = current.endHour > 24 + 1e-9;
            const endTime = hourToTimeSnapped(
              endsNextDay ? current.endHour - 24 : current.endHour,
            );
            onResize?.(drag.id, startTime, endTime, endsNextDay);
          }
          return null;
        });
      } else {
        setDragPreview(null);
      }
      dragState.current = null;
    };

    function cleanupListeners() {
      window.removeEventListener("mousemove", handlePointerMove);
      window.removeEventListener("mouseup", handlePointerUp);
      window.removeEventListener("touchmove", handlePointerMove);
      window.removeEventListener("touchend", handlePointerUp);
      dragCleanup.current = null;
    }

    dragCleanup.current = cleanupListeners;
    window.addEventListener("mousemove", handlePointerMove);
    window.addEventListener("mouseup", handlePointerUp);
    // Must be non-passive so preventDefault can run once armed; while unarmed the
    // handler never calls preventDefault, so native scrolling isn't blocked.
    window.addEventListener("touchmove", handlePointerMove, { passive: false });
    window.addEventListener("touchend", handlePointerUp);

    if (isTouch) {
      armTimer.current = setTimeout(() => {
        armTimer.current = null;
        const drag = dragState.current;
        if (!drag || drag.id !== segment.id) return;
        drag.armed = true;
        setDragPreview({
          id: drag.id,
          startHour: drag.originalStart,
          endHour: drag.originalEnd,
        });
      }, ARM_DELAY_MS);
    }
  }

  function handleGapClick(
    gap: TimelineGap,
    event: ReactMouseEvent<HTMLDivElement>,
  ) {
    if (!onQuickLog) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const offsetY = event.clientY - rect.top;
    const { startHour, endHour } = snapClickToHour(gap, offsetY);
    setQuickLogText("");
    setQuickLogDescription("");
    setQuickLog({ top: startHour * HOUR_HEIGHT, startHour, endHour });
  }

  function submitQuickLog() {
    const name = quickLogText.trim();
    if (!name || !quickLog || !onQuickLog) {
      setQuickLog(null);
      return;
    }
    onQuickLog(
      hourToTimeSnapped(quickLog.startHour),
      hourToTimeSnapped(quickLog.endHour),
      name,
      quickLogDescription.trim() || undefined,
    );
    setQuickLog(null);
    setQuickLogText("");
    setQuickLogDescription("");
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

      <div
        ref={scrollContainerRef}
        className="h-[calc(100vh-14rem)] min-h-[560px] select-none overflow-y-auto overscroll-contain rounded-none border-y border-border/40 bg-background/45 backdrop-blur-sm sm:mt-4 sm:h-[calc(100vh-16rem)] sm:rounded-3xl sm:border"
      >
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
                    <p className="text-sm font-bold text-foreground">
                      All-Day Habits
                    </p>
                    <p className="mt-0.5 text-[11px] font-semibold text-muted-foreground">
                      Habits tracked throughout {dateLabel}
                    </p>
                  </div>
                  <Sparkles className="h-4 w-4 shrink-0 text-primary" />
                </div>
                {activeAllDayHabits.length > 0 ? (
                  <div className="mt-2 flex max-w-full flex-wrap gap-1.5 overflow-hidden">
                    {activeAllDayHabits.slice(0, 4).map((habit) => {
                      const state = dateId
                        ? historyLogs?.[habit.id]?.[dateId]
                        : undefined;
                      return (
                        <span
                          key={habit.id}
                          className="max-w-full truncate rounded-full border border-border/50 bg-background/50 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground"
                        >
                          {state?.status === "finished" && (
                            <CheckCircle2 className="mr-1 inline h-3 w-3 text-emerald-500" />
                          )}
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
                  <p className="mt-2 text-xs text-muted-foreground">
                    Tap to track once all-day habits are added.
                  </p>
                )}
              </button>
            </div>
          </div>

          {Array.from({ length: 24 }, (_, hour) => {
            const hourIsPast = isToday && hour + 1 <= nowHour;
            return (
              <div
                key={hour}
                className={`absolute left-0 right-0 border-t border-border/45 ${hourIsPast ? "bg-muted-foreground/[0.03]" : ""}`}
                style={{
                  top: ALL_DAY_HEIGHT + hour * HOUR_HEIGHT,
                  height: HOUR_HEIGHT,
                }}
              >
                <div
                  className={`sticky left-0 z-[1] w-16 bg-background/75 px-3 py-2 text-[10px] font-bold uppercase tracking-wide backdrop-blur-sm sm:w-20 sm:px-4 ${
                    hourIsPast
                      ? "text-muted-foreground/40"
                      : "text-muted-foreground"
                  }`}
                >
                  {formatHour(hour)}
                </div>
              </div>
            );
          })}

          {sleepBands.map((band, index) => {
            const isPrimaryBand =
              band.height === Math.max(...sleepBands.map((b) => b.height));
            return (
              <div
                key={`sleep-${index}`}
                className="pointer-events-none absolute left-16 right-0 z-[3] flex items-start justify-end overflow-hidden border-y border-indigo-400/25 pr-3 pt-1.5 sm:left-20"
                style={{
                  top: ALL_DAY_HEIGHT + band.top,
                  height: band.height,
                  backgroundImage:
                    "repeating-linear-gradient(135deg, rgba(129,140,248,0.16) 0px, rgba(129,140,248,0.16) 1px, transparent 1px, transparent 7px)",
                }}
              >
                {band.height >= 28 && (
                  <>
                    <span className="inline-flex items-center gap-1 rounded-full bg-background/60 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-indigo-400/80 backdrop-blur-sm">
                      <Moon className="h-2.5 w-2.5" />
                      {isPrimaryBand && totalSleepMinutes > 0
                        ? `Sleep · ${formatHoursMinutes(totalSleepMinutes)}`
                        : "Sleep"}
                    </span>
                    {onOpenSleepSettings && (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenSleepSettings();
                        }}
                        className="pointer-events-auto inline-flex items-center gap-1 rounded-full bg-background/75 px-2 py-0.5 text-[9px] font-semibold text-indigo-300 backdrop-blur-sm transition-colors hover:bg-indigo-400/20 hover:text-indigo-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-indigo-300"
                        aria-label="Open default sleep block settings"
                        title="Edit default sleep block settings"
                      >
                        <Settings2 className="h-2.5 w-2.5" />
                        Settings
                      </button>
                    )}
                  </>
                )}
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
            {!loading &&
              incomingSegments.map((segment, index) => {
                const endHour = Math.min(24, Math.max(0, timeToHours(segment.endTime)));
                if (endHour <= 0) return null;
                // Multiple overnight carry-overs are rare but possible (e.g. two habits both
                // spanning midnight) — offset each into its own lane like same-day segments do,
                // so they don't fully occlude one another.
                const laneOffset = (index % 3) * 6;
                return (
                  <div
                    key={`incoming-${segment.id}`}
                    className="pointer-events-none absolute z-[8] overflow-hidden rounded-2xl border border-dashed border-primary/30 bg-primary/[0.06] backdrop-blur-sm"
                    style={{
                      top: 0,
                      height: Math.max(28, endHour * HOUR_HEIGHT),
                      left: `${laneOffset + 4}px`,
                      right: `${Math.max(10, 18 - laneOffset)}px`,
                    }}
                  >
                    <div className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-primary/70">
                      <ArrowUpDown className="h-2.5 w-2.5 rotate-90" />
                      <span className="truncate">
                        {segment.name} · from yesterday · until{" "}
                        {formatHour(Math.floor(endHour))}
                      </span>
                    </div>
                  </div>
                );
              })}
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
                {getTimelineGaps(segments, incomingSegments).map((gap, index) => (
                  <div
                    key={`gap-${index}`}
                    onClick={
                      onQuickLog
                        ? (event) => handleGapClick(gap, event)
                        : undefined
                    }
                    className={`absolute left-0 right-0 z-[2] ${onQuickLog ? "cursor-pointer" : ""}`}
                    style={{ top: gap.top, height: gap.height }}
                  />
                ))}
                {incomingSegments.length === 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="pointer-events-none absolute left-4 right-4 top-16 rounded-2xl border border-dashed border-border bg-card/55 p-5 text-center backdrop-blur-xl"
                  >
                    <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                      <CalendarPlus className="h-5 w-5" />
                    </div>
                    <h3 className="text-sm font-bold text-foreground">
                      No segments yet
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      Add a named block, or tap anywhere on the timeline to log
                      what you did.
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
                )}
              </>
            ) : (
              <>
                <AnimatePresence>
                  {(() => {
                    const zIndices = computeZIndices(segments);
                    return segments.map((segment, index) => {
                    const isDragging = dragPreview?.id === segment.id;
                    const zIndex = zIndices.get(segment.id) ?? 10 + index;
                    const style = isDragging
                      ? {
                          ...segmentStyle(segment, index, zIndex),
                          top: Math.max(0, dragPreview.startHour * HOUR_HEIGHT),
                          height: Math.max(
                            58,
                            (dragPreview.endHour - dragPreview.startHour) *
                              HOUR_HEIGHT,
                          ),
                        }
                      : segmentStyle(segment, index, zIndex);

                    return (
                      <div
                        key={segment.id}
                        className={`absolute ${isDragging ? "z-40 transition-none" : "transition-[top,height] duration-150"}`}
                        style={style}
                      >
                        <div className="relative h-full">
                          <SegmentCard
                            segment={segment}
                            colorClass={
                              SEGMENT_COLORS[index % SEGMENT_COLORS.length]
                            }
                            tasks={getTasksForSegment?.(segment.id)}
                            habitStates={
                              dateId
                                ? Object.fromEntries(
                                    segment.habits.map((habit) => [
                                      habit.id,
                                      historyLogs?.[habit.id]?.[dateId] ?? {
                                        status: "pending",
                                      },
                                    ]),
                                  )
                                : undefined
                            }
                            isPast={
                              isToday && effectiveEndHours(segment) <= nowHour
                            }
                            onEdit={onEdit}
                            onTrack={(target) => {
                              if (justDraggedId.current === target.id) {
                                justDraggedId.current = null;
                                return;
                              }
                              (onTrack ?? onEdit)(target);
                            }}
                            onDelete={onDelete}
                            onSaveTemplate={
                              segment.isLogged ? undefined : onSaveTemplate
                            }
                            onMoveStart={
                              onResize
                                ? (event) => beginDrag(event, segment, "move")
                                : undefined
                            }
                            onMoveToTomorrow={
                              moveToTomorrow &&
                              !segment.isLogged &&
                              !segment.endsNextDay
                                ? moveToTomorrow
                                : undefined
                            }
                            onSplit={
                              onSplit && !segment.isLogged ? onSplit : undefined
                            }
                            onDuplicate={
                              onDuplicate && !segment.isLogged
                                ? onDuplicate
                                : undefined
                            }
                            onToggleTask={onToggleTask}
                            onStartFocusTask={onStartFocusTask}
                            onQuickAddTask={onQuickAddTask}
                          />
                          {onResize && (
                            <>
                              <div
                                onMouseDown={(event) =>
                                  beginDrag(event, segment, "resize-top")
                                }
                                onTouchStart={(event) =>
                                  beginDrag(event, segment, "resize-top")
                                }
                                className="group/handle absolute inset-x-0 top-0 z-20 flex h-3 cursor-ns-resize touch-none items-start justify-center"
                                aria-hidden="true"
                              >
                                <span className="mt-0.5 h-1 w-8 rounded-full bg-foreground/0 transition-colors group-hover/handle:bg-foreground/25" />
                              </div>
                              <div
                                onMouseDown={(event) =>
                                  beginDrag(event, segment, "resize-bottom")
                                }
                                onTouchStart={(event) =>
                                  beginDrag(event, segment, "resize-bottom")
                                }
                                className="group/handle absolute inset-x-0 bottom-0 z-20 flex h-3 cursor-ns-resize touch-none items-end justify-center"
                                aria-hidden="true"
                              >
                                <span className="mb-0.5 h-1 w-8 rounded-full bg-foreground/0 transition-colors group-hover/handle:bg-foreground/25" />
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  });
                  })()} 
                </AnimatePresence>

                {dragPreview && (
                  <div
                    className="pointer-events-none absolute left-16 right-2 z-30 flex items-center gap-1.5 rounded-lg border border-primary/50 bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary backdrop-blur-sm sm:left-20"
                    style={{
                      top:
                        Math.max(0, dragPreview.startHour * HOUR_HEIGHT) - 20,
                    }}
                  >
                    {formatHourMinute(dragPreview.startHour)} –{" "}
                    {formatHourMinute(dragPreview.endHour)}
                    {dragPreview.endHour > 24 && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-primary/20 px-1.5 py-0.5 text-[9px]">
                        <ArrowUpDown className="h-2.5 w-2.5 rotate-90" />
                        next day
                      </span>
                    )}
                  </div>
                )}

                {getTimelineGaps(segments, incomingSegments).map((gap, index) => {
                  const gapIsPast = isToday && gap.endHour <= nowHour;
                  return (
                    <div
                      key={`gap-${index}`}
                      onClick={
                        onQuickLog
                          ? (event) => handleGapClick(gap, event)
                          : undefined
                      }
                      className={`group absolute left-0 right-0 z-[5] flex items-center justify-center px-2 ${onQuickLog ? "cursor-pointer" : "pointer-events-none"} ${gapIsPast ? "opacity-40 grayscale" : ""}`}
                      style={{ top: gap.top, height: gap.height }}
                    >
                      <span className="flex max-w-full items-center gap-1 rounded-full border border-dashed border-border/60 bg-background/70 px-2.5 py-1 text-[10px] font-semibold text-muted-foreground backdrop-blur-sm transition-colors group-hover:border-primary/40 group-hover:text-primary">
                        <ArrowUpDown className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {formatGapDuration(gap.minutes)} free · tap to log
                        </span>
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
                  style={{
                    top: Math.min(quickLog.top, HOUR_HEIGHT * 24 - 170),
                  }}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-primary/80">
                      {formatHourMinute(quickLog.startHour)} –{" "}
                      {formatHourMinute(quickLog.endHour % 24)}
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
                    className="flex flex-col gap-1.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <input
                        autoFocus
                        type="text"
                        value={quickLogText}
                        onChange={(event) =>
                          setQuickLogText(event.target.value)
                        }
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
                    </div>
                    <textarea
                      value={quickLogDescription}
                      onChange={(event) =>
                        setQuickLogDescription(event.target.value.slice(0, 240))
                      }
                      placeholder="Short description (optional)"
                      rows={2}
                      maxLength={240}
                      className="min-w-0 resize-none rounded-xl border border-dashed border-border bg-muted/30 px-3 py-2 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  </form>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {!loading && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 px-3 sm:px-0">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-border/70 bg-card/60 px-3 py-1.5 text-[11px] font-semibold text-muted-foreground backdrop-blur-sm">
            <Hourglass className="h-3 w-3 shrink-0 text-muted-foreground/70" />
            <span className="font-bold text-foreground">
              {formatHoursMinutes(untrackedMinutes)}
            </span>
            untracked {dateLabel}
          </span>
          {isToday && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-border/70 bg-card/60 px-3 py-1.5 text-[11px] font-semibold text-muted-foreground backdrop-blur-sm">
              <Hourglass className="h-3 w-3 shrink-0 text-muted-foreground/70" />
              <span className="font-bold text-foreground">
                {formatHoursMinutes(minutesLeftToday)}
              </span>
              left {dateLabel}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
