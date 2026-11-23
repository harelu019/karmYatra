import { useSettings } from '@/context/SettingsContext';
import { shortcutBinding, shortcutMatches, shortcutPermitted } from '@/hooks/useKeyboardShortcuts';
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { clockLabel, scheduleGestureSlot, SCHEDULE_SNAP_MINUTES, type ScheduleGestureKind, type ScheduleSlot } from '@/utils/schedulePlacement';
import { placeDailyBlock } from '@/utils/dailyBlockTime';
import { shiftTaskDate } from '@/utils/taskLists';

export interface ScheduleGestureItem {
  id: string;
  title: string;
  slot: ScheduleSlot;
  untimed?: boolean;
  allDay?: boolean;
  dailyBlock?: boolean;
}

export interface ScheduleGesturePreview {
  item: ScheduleGestureItem;
  slot: ScheduleSlot;
  shelf: boolean;
  dayOnly?: boolean;
  kind?: ScheduleGestureKind;
}

interface PointerGesture {
  item: ScheduleGestureItem;
  kind: ScheduleGestureKind;
  pointerId: number;
  originX: number;
  originY: number;
  x: number;
  y: number;
  grabOffset: number;
  dragging: boolean;
  preview: ScheduleGesturePreview | null;
}

export function useScheduleGesture(
  scrollRef: React.RefObject<HTMLDivElement | null>,
  commit: (preview: ScheduleGesturePreview) => void,
) {
  const { settings } = useSettings();
  const active = useRef<PointerGesture | null>(null);
  const frame = useRef(0);
  const suppressClick = useRef(0);
  const ghost = useRef<HTMLDivElement | null>(null);
  const highlighted = useRef<HTMLElement | null>(null);

  function clearPreview() {
    ghost.current?.remove();
    highlighted.current?.removeAttribute('data-drop-target');
    highlighted.current = null;
  }

  function paintPreview(next: ScheduleGesturePreview | null) {
    clearPreview();
    if (!next) return;
    const { dateId, start, end } = next.slot;
    const attr = next.shelf ? 'data-schedule-shelf' : 'data-schedule-timeline';
    const scope = next.shelf ? scrollRef.current?.closest('.schedule-planning-grid') ?? scrollRef.current : scrollRef.current;
    const excludedShelf = !next.shelf ? '' : next.item.id.startsWith('event:')
      ? ':not([data-schedule-task-shelf])' : ':not([data-schedule-event-shelf])';
    const destination = scope?.querySelector<HTMLElement>(`[${attr}="${dateId}"]${excludedShelf}`);
    if (!destination) return;
    if (next.shelf) {
      destination.setAttribute('data-drop-target', 'true');
      highlighted.current = destination;
      return;
    }
    const element = ghost.current ?? document.createElement('div');
    ghost.current = element;
    element.className = 'schedule-drop-preview';
    element.style.top = `${start / 1440 * 100}%`;
    element.style.height = `max(16px, ${(Math.min(1440, end) - start) / 1440 * 100}%)`;
    const endLabel = end > 1440 ? `${clockLabel(end % 1440)} tomorrow` : clockLabel(end);
    element.textContent = `${clockLabel(start)}–${endLabel} · ${next.item.title}`;
    destination.appendChild(element);
  }
  const commitRef = useRef(commit);
  commitRef.current = commit;

  function destination(gesture: PointerGesture): ScheduleGesturePreview | null {
    const { x, y, item, kind, grabOffset } = gesture;
    const under = document.elementFromPoint(x, y);
    const shelf = under?.closest<HTMLElement>('[data-schedule-shelf]');
    if (shelf?.hasAttribute('data-schedule-task-shelf') && item.id.startsWith('event:')) return null;
    if (shelf?.hasAttribute('data-schedule-event-shelf') && !item.id.startsWith('event:')) return null;
    const timeline = under?.closest<HTMLElement>('[data-schedule-timeline]');
    if (!item.dailyBlock && kind === 'move' && (shelf || item.allDay && timeline)) {
      const dateId = shelf?.dataset.scheduleShelf ?? timeline?.dataset.scheduleTimeline;
      return dateId ? { item, slot: { ...item.slot, dateId }, shelf: true, dayOnly: shelf?.hasAttribute("data-schedule-month"), kind } : null;
    }
    if (item.allDay) return null;
    const column = kind === 'move' ? timeline : scrollRef.current?.querySelector<HTMLElement>(`[data-schedule-timeline="${item.slot.dateId}"]`);
    if (!column?.dataset.scheduleTimeline || (item.dailyBlock && column.dataset.scheduleTimeline !== item.slot.dateId)) return null;
    const bounds = column.getBoundingClientRect();
    const minute = (y - bounds.top) / bounds.height * 1440;
    const slot = item.dailyBlock
      ? placeDailyBlock(item.slot, kind, minute, grabOffset)
      : scheduleGestureSlot(item.slot, kind, column.dataset.scheduleTimeline, minute, grabOffset);
    return { item, slot, shelf: false, kind };
  }

  function redraw() {
    const gesture = active.current;
    if (!gesture?.dragging) return;
    const scroller = scrollRef.current;
    if (scroller) {
      const bounds = scroller.getBoundingClientRect();
      const { x, y } = gesture;
      if (x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom) {
        const speed = (distance: number) => Math.min(18, Math.max(0, (40 - distance) * 0.45));
        scroller.scrollTop += speed(bounds.bottom - y) - speed(y - bounds.top);
        scroller.scrollLeft += speed(bounds.right - x) - speed(x - bounds.left);
      }
    }
    const next = destination(gesture);
    const previous = gesture.preview;
    if (next?.slot.dateId !== previous?.slot.dateId || next?.slot.start !== previous?.slot.start ||
      next?.slot.end !== previous?.slot.end || next?.shelf !== previous?.shelf) {
      gesture.preview = next;
      paintPreview(next);
    }
    frame.current = requestAnimationFrame(redraw);
  }

  function stop(save: boolean) {
    const gesture = active.current;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    active.current = null;
    clearPreview();
    if (gesture?.dragging) {
      suppressClick.current = Date.now() + 250;
      const final = save ? destination(gesture) : null;
      if (final) commitRef.current(final);
    }
  }

  useEffect(() => {
    const move = (event: globalThis.PointerEvent) => {
      const gesture = active.current;
      if (!gesture || gesture.pointerId !== event.pointerId) return;
      gesture.x = event.clientX;
      gesture.y = event.clientY;
      if (!gesture.dragging && Math.hypot(gesture.x - gesture.originX, gesture.y - gesture.originY) < 5) return;
      gesture.dragging = true;
      if (event.cancelable) event.preventDefault();
      if (!frame.current) frame.current = requestAnimationFrame(redraw);
    };
    const end = (event: globalThis.PointerEvent) => {
      const gesture = active.current;
      if (gesture?.pointerId !== event.pointerId) return;
      gesture.x = event.clientX; gesture.y = event.clientY;
      stop(event.type === 'pointerup');
    };
    const cancel = () => { if (active.current) stop(false); };
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && active.current) { event.preventDefault(); cancel(); }
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', key);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', key);
      window.removeEventListener('blur', cancel);
      cancelAnimationFrame(frame.current);
      active.current = null;
      clearPreview();
    };
  }, [scrollRef]);

  function start(event: PointerEvent<HTMLElement>, item: ScheduleGestureItem, kind: ScheduleGestureKind = 'move') {
    if (event.button !== 0 || !event.isPrimary || active.current || (event.pointerType !== 'mouse' && kind === 'move' && !item.dailyBlock &&
        !(event.target as HTMLElement).closest('[data-schedule-drag-grip]'))) return;
    const bounds = event.currentTarget.closest('[data-schedule-timeline]')?.getBoundingClientRect();
    active.current = {
      item, kind, pointerId: event.pointerId,
      originX: event.clientX, originY: event.clientY, x: event.clientX, y: event.clientY,
      grabOffset: kind === 'move' && !item.untimed && bounds ? (event.clientY - bounds.top) / bounds.height * 1440 - item.slot.start : 0,
      dragging: false, preview: null,
    };
  }

  function onCardKey(event: KeyboardEvent<HTMLElement>, item: ScheduleGestureItem) {
    if (!settings.enableShortcuts || event.repeat || event.defaultPrevented || event.nativeEvent.isComposing) return;
    const moves = [
      ['schedule:earlier', 'move', -1], ['schedule:later', 'move', 1],
      ['schedule:shorter', 'end', -1], ['schedule:longer', 'end', 1],
      ['schedule:dayEarlier', 'date', -1], ['schedule:dayLater', 'date', 1],
    ] as const;
    const match = moves.find(([id]) => {
      const binding = shortcutBinding(settings.keyboardBindings, id);
      return shortcutPermitted(binding, settings.enableCharacterShortcuts) && shortcutMatches(event.nativeEvent, binding);
    });
    if (!match) return;
    const [, action, direction] = match;
    const horizontal = action === 'date';
    if (horizontal ? item.dailyBlock : item.allDay || item.untimed) return;
    event.preventDefault();
    event.stopPropagation();
    const dateId = horizontal ? shiftTaskDate(item.slot.dateId, direction) : item.slot.dateId;
    const kind = action === 'end' ? 'end' : 'move';
    const minute = (kind === 'end' ? item.slot.end : item.slot.start) + (horizontal ? 0 : direction * SCHEDULE_SNAP_MINUTES);
    const slot = horizontal ? { ...item.slot, dateId } : item.dailyBlock
      ? placeDailyBlock(item.slot, kind, minute)
      : scheduleGestureSlot(item.slot, kind, dateId, minute);
    commitRef.current({ item, slot, shelf: Boolean(item.allDay || item.untimed), kind });
  }

  return { start, onCardKey, consumeClick: () => Date.now() < suppressClick.current };
}
