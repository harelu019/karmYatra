import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  moveTodayMetric,
  normalizeTodayMetricsOrder,
  shiftTodayMetric,
  TODAY_METRIC_LABELS,
  type TodayMetricId,
} from '@/utils/todayMetricsOrder';

export interface TodayMetricCardItem {
  id: TodayMetricId;
  render: (sharedProps: {
    className: string;
    onClickCapture: (event: React.MouseEvent) => void;
    onKeyDown: (event: React.KeyboardEvent) => void;
    'data-metric-id': TodayMetricId;
    'data-dragging'?: 'true';
    'aria-roledescription': string;
  }) => React.ReactNode;
}

interface TodayMetricsStripProps {
  order: readonly TodayMetricId[];
  onOrderChange: (next: TodayMetricId[]) => void;
  itemsById: Record<TodayMetricId, TodayMetricCardItem>;
  reduceMotion: boolean;
}

const MOUSE_DRAG_THRESHOLD_PX = 6;
const TOUCH_HOLD_DELAY_MS = 220;
const TOUCH_SCROLL_CANCEL_PX = 8;
const EDGE_SCROLL_ZONE_PX = 40;
const EDGE_SCROLL_STEP_PX = 14;

/**
 * Zero-dependency horizontal drag-and-reorder metrics strip with click preservation,
 * touch press-and-hold safety, FLIP sibling transitions, edge auto-scroll, and Alt+Arrow support.
 */
export function TodayMetricsStrip({
  order,
  onOrderChange,
  itemsById,
  reduceMotion,
}: TodayMetricsStripProps) {
  const normalizedOrder = normalizeTodayMetricsOrder(order);
  const trackRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Partial<Record<TodayMetricId, HTMLElement | null>>>({});
  const previousRectsRef = useRef<Map<TodayMetricId, DOMRect>>(new Map());
  const didDragRef = useRef(false);
  const holdTimerRef = useRef<number | null>(null);
  const edgeRafRef = useRef<number | null>(null);

  const [scrollState, setScrollState] = useState({ left: false, right: false });
  const [draggingId, setDraggingId] = useState<TodayMetricId | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const dragSessionRef = useRef<{
    id: TodayMetricId;
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    lastX: number;
    active: boolean;
  } | null>(null);

  const latestOrderRef = useRef(normalizedOrder);
  latestOrderRef.current = normalizedOrder;

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const stopEdgeScroll = useCallback(() => {
    if (edgeRafRef.current !== null) {
      window.cancelAnimationFrame(edgeRafRef.current);
      edgeRafRef.current = null;
    }
  }, []);

  const syncScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setScrollState({
      left: el.scrollLeft > 4,
      right: maxScroll - el.scrollLeft > 4,
    });
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    syncScrollState();
    el.addEventListener('scroll', syncScrollState, { passive: true });
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncScrollState) : null;
    observer?.observe(el);
    return () => {
      el.removeEventListener('scroll', syncScrollState);
      observer?.disconnect();
    };
  }, [syncScrollState, normalizedOrder.length]);

  const captureRects = useCallback(() => {
    const map = new Map<TodayMetricId, DOMRect>();
    for (const id of latestOrderRef.current) {
      const node = itemRefs.current[id];
      if (node) map.set(id, node.getBoundingClientRect());
    }
    previousRectsRef.current = map;
  }, []);

  // Animate sibling cards smoothly when metric positions swap (skipped when reduced motion is enabled).
  useLayoutEffect(() => {
    const prev = previousRectsRef.current;
    if (prev.size === 0 || reduceMotion) {
      previousRectsRef.current = new Map();
      return;
    }
    for (const id of normalizedOrder) {
      const node = itemRefs.current[id];
      const before = prev.get(id);
      if (!node || !before) continue;
      const after = node.getBoundingClientRect();
      const deltaX = before.left - after.left;
      if (Math.abs(deltaX) < 1) continue;
      node.style.transition = 'none';
      node.style.transform = `translate3d(${deltaX}px, 0, 0)`;
      // Force layout so the subsequent transform transition runs cleanly.
      void node.getBoundingClientRect();
      node.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
      node.style.transform = 'translate3d(0, 0, 0)';
    }
    previousRectsRef.current = new Map();
  }, [normalizedOrder, reduceMotion]);

  const reorderByPointerX = useCallback((clientX: number, id: TodayMetricId) => {
    const currentOrder = latestOrderRef.current;
    const currentIndex = currentOrder.indexOf(id);
    if (currentIndex === -1) return;

    let targetIndex = currentIndex;
    for (let i = 0; i < currentOrder.length; i += 1) {
      const candidateId = currentOrder[i];
      if (candidateId === id) continue;
      const node = itemRefs.current[candidateId];
      if (!node) continue;
      const rect = node.getBoundingClientRect();
      const midpoint = rect.left + rect.width / 2;
      if (i < currentIndex && clientX < midpoint) {
        targetIndex = i;
        break;
      }
      if (i > currentIndex && clientX > midpoint) {
        targetIndex = i;
      }
    }

    if (targetIndex !== currentIndex) {
      captureRects();
      const next = moveTodayMetric(currentOrder, id, targetIndex);
      latestOrderRef.current = next;
      onOrderChange(next);
      setAnnouncement(`${TODAY_METRIC_LABELS[id]} moved to position ${targetIndex + 1} of ${next.length}.`);
    }
  }, [captureRects, onOrderChange]);

  const tickEdgeScroll = useCallback(() => {
    const session = dragSessionRef.current;
    const track = trackRef.current;
    if (!session || !session.active || !track) {
      edgeRafRef.current = null;
      return;
    }
    const bounds = track.getBoundingClientRect();
    let scrollDelta = 0;
    if (session.lastX < bounds.left + EDGE_SCROLL_ZONE_PX) {
      scrollDelta = -EDGE_SCROLL_STEP_PX;
    } else if (session.lastX > bounds.right - EDGE_SCROLL_ZONE_PX) {
      scrollDelta = EDGE_SCROLL_STEP_PX;
    }
    if (scrollDelta !== 0) {
      const prevLeft = track.scrollLeft;
      track.scrollLeft += scrollDelta;
      if (track.scrollLeft !== prevLeft) {
        reorderByPointerX(session.lastX, session.id);
      }
    }
    edgeRafRef.current = window.requestAnimationFrame(tickEdgeScroll);
  }, [reorderByPointerX]);

  const finishDrag = useCallback(() => {
    clearHoldTimer();
    stopEdgeScroll();
    const session = dragSessionRef.current;
    dragSessionRef.current = null;
    if (session?.active) {
      didDragRef.current = true;
      window.setTimeout(() => {
        didDragRef.current = false;
      }, 0);
    }
    setDraggingId(null);
  }, [clearHoldTimer, stopEdgeScroll]);

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session || event.pointerId !== session.pointerId) return;
      session.lastX = event.clientX;
      const dx = event.clientX - session.startX;
      const dy = event.clientY - session.startY;
      const dist = Math.hypot(dx, dy);

      if (!session.active) {
        if (session.pointerType === 'touch') {
          if (dist > TOUCH_SCROLL_CANCEL_PX) {
            finishDrag();
          }
          return;
        }
        if (dist < MOUSE_DRAG_THRESHOLD_PX) return;
        session.active = true;
        setDraggingId(session.id);
        if (edgeRafRef.current === null) {
          edgeRafRef.current = window.requestAnimationFrame(tickEdgeScroll);
        }
      }

      if (event.cancelable) event.preventDefault();
      reorderByPointerX(event.clientX, session.id);
    };

    const handlePointerEnd = (event: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session || event.pointerId !== session.pointerId) return;
      finishDrag();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
      clearHoldTimer();
      stopEdgeScroll();
    };
  }, [clearHoldTimer, finishDrag, reorderByPointerX, stopEdgeScroll, tickEdgeScroll]);

  const beginPointerDrag = (id: TodayMetricId, event: React.PointerEvent) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    clearHoldTimer();
    const pointerId = event.pointerId;
    const pointerType = event.pointerType;
    dragSessionRef.current = {
      id,
      pointerId,
      pointerType,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      active: false,
    };

    if (pointerType === 'touch') {
      holdTimerRef.current = window.setTimeout(() => {
        const session = dragSessionRef.current;
        if (!session || session.pointerId !== pointerId) return;
        session.active = true;
        setDraggingId(id);
        if (edgeRafRef.current === null) {
          edgeRafRef.current = window.requestAnimationFrame(tickEdgeScroll);
        }
      }, TOUCH_HOLD_DELAY_MS);
    }
  };

  const handleClickCapture = (event: React.MouseEvent) => {
    if (didDragRef.current) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const handleKeyDown = (id: TodayMetricId, event: React.KeyboardEvent) => {
    if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    const delta = event.key === 'ArrowLeft' ? -1 : 1;
    const currentOrder = latestOrderRef.current;
    const next = shiftTodayMetric(currentOrder, id, delta);
    if (next.join('|') === currentOrder.join('|')) return;
    captureRects();
    onOrderChange(next);
    const nextIndex = next.indexOf(id);
    setAnnouncement(`${TODAY_METRIC_LABELS[id]} moved to position ${nextIndex + 1} of ${next.length}.`);
  };

  const scrollMetricsBy = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(160, Math.round(el.clientWidth * 0.65));
    el.scrollBy({
      left: direction * step,
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  };

  return (
    <div className="relative min-w-0 flex-1">
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
      {scrollState.left && (
        <button
          type="button"
          aria-label="Scroll today metrics left"
          onClick={() => scrollMetricsBy(-1)}
          className="absolute left-1 top-1/2 z-10 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-full border border-border/70 bg-card/95 text-muted-foreground shadow-sm transition-colors hover:bg-card hover:text-foreground"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      <div
        ref={trackRef}
        aria-label="Today summary metrics"
        className={cn(
          'flex items-stretch gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none snap-x snap-proximity py-0.5',
          draggingId ? 'select-none cursor-grabbing' : 'scroll-smooth',
        )}
      >
        {normalizedOrder.map((id) => {
          const item = itemsById[id];
          if (!item) return null;
          const isDragging = draggingId === id;
          return (
            <div
              key={id}
              ref={(node) => {
                itemRefs.current[id] = node;
              }}
              onPointerDown={(event) => beginPointerDrag(id, event)}
              className={cn(
                'flex flex-none w-[124px] sm:w-[130px] lg:flex-[1_0_126px] lg:min-w-[126px] snap-start select-none',
                isDragging ? 'z-20 cursor-grabbing opacity-90 scale-[1.02] shadow-md rounded-xl' : 'cursor-grab',
              )}
            >
              {item.render({
                className: cn(
                  'w-full flex-1',
                  isDragging && 'ring-2 ring-primary/45 border-primary/50',
                ),
                onClickCapture: handleClickCapture,
                onKeyDown: (event) => handleKeyDown(id, event),
                'data-metric-id': id,
                'data-dragging': isDragging ? 'true' : undefined,
                'aria-roledescription': 'Reorderable metric card. Press Alt plus Left or Right arrow to move.',
              })}
            </div>
          );
        })}
      </div>
      {scrollState.right && (
        <button
          type="button"
          aria-label="Scroll today metrics right"
          onClick={() => scrollMetricsBy(1)}
          className="absolute right-1 top-1/2 z-10 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-full border border-border/70 bg-card/95 text-muted-foreground shadow-sm transition-colors hover:bg-card hover:text-foreground"
        >
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
