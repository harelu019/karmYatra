import { useSettings } from '@/context/SettingsContext';
import { shortcutBinding, shortcutMatches, shortcutPermitted } from '@/hooks/useKeyboardShortcuts';
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import {
  canStartTaskRowDrag,
  isTaskRowDoublePress,
  taskReorderEdgeSpeed,
  taskReorderTargetIndex,
  TASK_REORDER_DOUBLE_PRESS_MS,
  TASK_REORDER_DRAG_DISTANCE,
  type TaskRowPress,
} from '@/utils/taskReorderGesture';
import { crossedIntoTodayAgenda, sendTodayAgendaDrag, TODAY_AGENDA_CLOSED } from '@/utils/todayAgendaDrop';

const ROW = '[data-task-reorder-row]';
const CONTENT = '[data-task-reorder-content]';
const OPEN = '[data-task-open]';
const CONTROL = 'button, a, input, select, textarea, label, [draggable="true"], [contenteditable="true"], [data-task-notes]';

interface ReorderOptions {
  ids: string[];
  busy: boolean;
  scope?: string;
  scheduleInTodayAgenda?: boolean;
  scrollContainer?: string;
  onStart?: () => void;
  onReorder: (ids: string[]) => void;
  onCommit: () => void;
  onCancel: () => void;
}

interface Tap {
  press: TaskRowPress;
  row: HTMLElement;
  timer: number;
}

interface Drag {
  list: HTMLElement;
  row: HTMLElement;
  content: HTMLElement;
  rows: HTMLElement[];
  scroll: HTMLElement | null;
  bottomNav: HTMLElement | null;
  offset: number;
  id: string;
  startX: number;
  x: number;
  y: number;
  agenda: HTMLElement | null;
  ghost: HTMLElement | null;
  frame: number;
  time: number;
  index: number;
  initialIndex: number;
}

interface Press {
  id: number;
  stop: () => void;
}

function rowFor(target: EventTarget | null, list: HTMLElement): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const row = target.closest<HTMLElement>(ROW);
  const control = target.closest(CONTROL);
  return row?.parentElement === list && (!control || control.matches(OPEN)) ? row : null;
}

function openRow(row: HTMLElement) {
  const button = row.querySelector<HTMLButtonElement>(OPEN);
  if (button?.isConnected) {
    button.focus({ preventScroll: true });
    button.click();
  }
}

function moveId(ids: string[], from: number, to: number): string[] {
  const order = [...ids];
  order.splice(to, 0, order.splice(from, 1)[0]);
  return order;
}

/** Match the held pointer to layout slots even when the workspace scrolls under it. */
export function useTaskReorderGesture(options: ReorderOptions) {
  const { settings } = useSettings();
  const latest = useRef(options);
  latest.current = options;
  const press = useRef<Press | null>(null);
  const tap = useRef<Tap | null>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [activeId, setActiveId] = useState<string>();
  const [announcement, setAnnouncement] = useState('');

  function clearTap() {
    if (!tap.current) return;
    window.clearTimeout(tap.current.timer);
    delete tap.current.row.dataset.taskReorderPrimed;
    tap.current = null;
  }

  function resetGesture() {
    press.current?.stop();
    clearTap();
    stopDrag(false);
    suppressClick.current = false;
  }

  function syncRows(active: Drag) {
    const ids = new Set(latest.current.ids);
    active.rows = Array.from(active.list.children).filter((child): child is HTMLElement =>
      child instanceof HTMLElement && ids.has(child.dataset.taskReorderRow ?? '')
    );
    active.index = active.rows.indexOf(active.row);
  }

  function position(active: Drag, reorder: boolean) {
    const top = active.list.getBoundingClientRect().top + active.list.clientTop;
    const dragTop = active.y - active.offset;
    const translate = dragTop - top - active.row.offsetTop;
    active.content.style.translate = `0 ${translate}px`;
    if (!reorder || active.index < 0) return active.index;
    const to = taskReorderTargetIndex(active.rows.length, active.index, dragTop - top + active.row.offsetHeight / 2,
      (index) => active.rows[index].offsetTop + active.rows[index].offsetHeight / 2);
    if (to !== active.index) {
      const ids = active.rows.map((row) => row.dataset.taskReorderRow!);
      latest.current.onReorder(moveId(ids, active.index, to));
    }
    return to;
  }

  function agendaAt(x: number, y: number) {
    return latest.current.scheduleInTodayAgenda && document.documentElement.dataset.todayAgendaOpen === 'true'
      ? document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-today-agenda-drop]') ?? null : null;
  }

  function showAgendaDrag(active: Drag, target: HTMLElement | null) {
    if (active.agenda && active.agenda !== target) {
      delete active.agenda.dataset.taskReorderScrolling;
      sendTodayAgendaDrag(active.agenda, { kind: 'leave' });
    }
    active.agenda = target;
    if (!target) {
      active.ghost?.remove();
      active.ghost = null;
      delete active.row.dataset.taskReorderScheduling;
      return;
    }
    target.dataset.taskReorderScrolling = '';
    active.row.dataset.taskReorderScheduling = '';
    if (!active.ghost) {
      const ghost = document.createElement('div');
      ghost.className = 'task-reorder-agenda-ghost';
      ghost.textContent = active.row.dataset.reorderLabel ?? active.row.querySelector(OPEN)?.textContent ?? 'Task';
      ghost.setAttribute('aria-hidden', 'true');
      document.body.appendChild(ghost);
      active.ghost = ghost;
    }
    active.ghost.style.transform = `translate(${Math.max(4, Math.min(active.x + 12, innerWidth - active.ghost.offsetWidth - 8))}px, ${Math.max(4, active.y - 38)}px)`;
  }

  function overAgendaSide(active: Drag) {
    if (!latest.current.scheduleInTodayAgenda || document.documentElement.dataset.todayAgendaOpen !== 'true') return false;
    const panel = document.getElementById('today-agenda');
    return Boolean(panel && crossedIntoTodayAgenda(active.startX, active.x, panel.getBoundingClientRect().left));
  }

  function schedule(active: Drag) {
    if (active.frame) return;
    active.frame = window.requestAnimationFrame((now) => {
      active.frame = 0;
      const elapsed = Math.min(34, now - active.time || 16);
      active.time = now;
      const across = overAgendaSide(active);
      const target = across ? agendaAt(active.x, active.y) : null;
      showAgendaDrag(active, target);
      const scroll = target ?? active.scroll;
      if (scroll) {
        const viewport = scroll.getBoundingClientRect();
        const bottomNav = target ? undefined : active.bottomNav?.getBoundingClientRect();
        const bottom = bottomNav?.height ? Math.min(viewport.bottom, bottomNav.top) : viewport.bottom;
        const speed = taskReorderEdgeSpeed(active.y, viewport.top, bottom);
        if (speed && (target || !across)) {
          const list = active.list.getBoundingClientRect();
          const available = target ? Infinity : speed < 0 ? viewport.top - list.top : list.bottom - bottom;
          if (available > 0) {
            const previous = scroll.scrollTop;
            scroll.scrollTop += Math.sign(speed) * Math.min(available, Math.max(1, Math.abs(speed) * elapsed / 1000));
            if (scroll.scrollTop !== previous) schedule(active);
          }
        }
      }
      if (target) sendTodayAgendaDrag(target, { kind: 'preview', taskId: active.id, y: active.y });
      else if (!across) position(active, true);
    });
  }

  function stopDrag(keepOrder: boolean, index?: number) {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    window.cancelAnimationFrame(active.frame);
    showAgendaDrag(active, null);
    active.content.style.removeProperty('translate');
    delete active.row.dataset.taskReorderActive;
    if (active.scroll) delete active.scroll.dataset.taskReorderScrolling;
    setActiveId(undefined);
    if (keepOrder) {
      if (index !== undefined && index >= 0 && index !== active.initialIndex) announce(active.row, index, active.rows.length);
      latest.current.onCommit();
    } else {
      latest.current.onCancel();
    }
  }

  function announce(row: HTMLElement, index: number, length: number) {
    setAnnouncement(`${row.dataset.reorderLabel ?? row.querySelector(OPEN)?.textContent ?? 'Task'}, position ${index + 1} of ${length}`);
  }

  useLayoutEffect(() => {
    const active = drag.current;
    if (!active) return;
    syncRows(active);
    if (active.index < 0 || options.busy) {
      press.current?.stop();
      stopDrag(false);
    } else if (!active.agenda && !overAgendaSide(active)) {
      position(active, false);
    }
  });

  useLayoutEffect(() => {
    if (options.scheduleInTodayAgenda) window.addEventListener(TODAY_AGENDA_CLOSED, resetGesture);
    return () => {
      window.removeEventListener(TODAY_AGENDA_CLOSED, resetGesture);
      resetGesture();
    };
  }, [options.scope, options.scheduleInTodayAgenda]);

  function onPointerDownCapture(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    // A fresh primary press can recover from a release intercepted by a popup
    // or by the browser before we received it.
    if (press.current) resetGesture();
    suppressClick.current = false;
    const list = event.currentTarget;
    const selected = rowFor(event.target, list);
    const taskId = selected?.dataset.taskReorderRow;
    const canSchedule = options.scheduleInTodayAgenda && document.documentElement.dataset.todayAgendaOpen === 'true';
    if (!selected || !taskId || options.busy || (options.ids.length < 2 && !canSchedule)) {
      clearTap();
      return;
    }
    const row = selected;
    const id = taskId;
    const title = event.target instanceof Element ? event.target.closest<HTMLElement>(OPEN) : null;
    const pressInfo = { id, pointerType: event.pointerType, x: event.clientX, y: event.clientY, time: event.timeStamp };
    const second = Boolean(tap.current && isTaskRowDoublePress(tap.current.press, pressInfo));
    // A primed touch row needs touch-action set before the second pointerdown.
    // Stay primed until the browser has finished dispatching that event.
    if (second) {
      window.clearTimeout(tap.current!.timer);
      event.preventDefault();
    } else {
      clearTap();
    }

    const pointerId = event.pointerId;
    const cleanup = new AbortController();
    const { signal } = cleanup;
    let moved = false;
    const stop = () => {
      cleanup.abort();
      if (press.current?.id === pointerId) press.current = null;
    };
    press.current = { id: pointerId, stop };

    function finish(next: globalThis.PointerEvent) {
      if (next.pointerId !== pointerId) return;
      const active = drag.current;
      stop();
      if (next.type !== 'pointerup') {
        clearTap();
        stopDrag(false);
        return;
      }
      suppressClick.current = true;
      if (active) {
        clearTap();
        active.x = next.clientX;
        active.y = next.clientY;
        const across = overAgendaSide(active);
        const target = across ? agendaAt(active.x, active.y) : null;
        if (target) sendTodayAgendaDrag(target, { kind: 'drop', taskId: active.id, y: active.y });
        if (across) stopDrag(false);
        else stopDrag(true, position(active, true));
        return;
      }
      if (moved || rowFor(document.elementFromPoint(next.clientX, next.clientY), list) !== row) {
        clearTap();
        return;
      }
      const releasedOnTitle = Boolean(title && title.contains(document.elementFromPoint(next.clientX, next.clientY)));
      if (second) {
        clearTap();
        if (releasedOnTitle) openRow(row);
        return;
      }
      row.dataset.taskReorderPrimed = pressInfo.pointerType;
      tap.current = {
        press: { ...pressInfo, x: next.clientX, y: next.clientY, time: next.timeStamp }, row,
        timer: window.setTimeout(() => { clearTap(); if (releasedOnTitle) openRow(row); }, TASK_REORDER_DOUBLE_PRESS_MS),
      };
    }

    function move(next: globalThis.PointerEvent) {
      if (next.pointerId !== pointerId) return;
      if (next.pointerType === 'mouse' && !(next.buttons & 1)) {
        cancel();
        return;
      }
      const distance = Math.hypot(next.clientX - pressInfo.x, next.clientY - pressInfo.y);
      moved ||= distance >= TASK_REORDER_DRAG_DISTANCE;
      if (!drag.current && !canStartTaskRowDrag(pressInfo.pointerType, second, distance)) return;
      if (!drag.current) {
        const content = row.querySelector<HTMLElement>(CONTENT);
        if (!content || latest.current.busy || !latest.current.ids.includes(id)) return;
        const scroll = list.closest<HTMLElement>(latest.current.scrollContainer ?? '#workspace-main');
        const active: Drag = {
          id, startX: pressInfo.x, x: next.clientX, agenda: null, ghost: null,
          list, row, content, rows: [], index: -1, initialIndex: latest.current.ids.indexOf(id), scroll,
          bottomNav: latest.current.scrollContainer ? null : document.querySelector<HTMLElement>('[data-workspace-bottom-nav]'),
          offset: pressInfo.y - row.getBoundingClientRect().top,
          y: next.clientY, frame: 0, time: next.timeStamp,
        };
        latest.current.onStart?.();
        drag.current = active;
        row.dataset.taskReorderActive = '';
        if (scroll) scroll.dataset.taskReorderScrolling = '';
        syncRows(active);
        setActiveId(id);
        window.addEventListener('selectstart', (selection) => selection.preventDefault(), { signal });
        scroll?.addEventListener('scroll', () => schedule(active), { signal, passive: true });
      }
      drag.current.x = next.clientX;
      drag.current.y = next.clientY;
      schedule(drag.current);
    }

    function cancel() {
      stop();
      clearTap();
      stopDrag(false);
    }

    window.addEventListener('pointerup', finish, { signal, capture: true });
    window.addEventListener('pointercancel', finish, { signal, capture: true });
    window.addEventListener('pointermove', move, { signal, capture: true, passive: true });
    window.addEventListener('lostpointercapture', (next) => {
      if (next.pointerId === pointerId) cancel();
    }, { signal, capture: true });
    window.addEventListener('blur', cancel, { signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); }, { signal });
    window.addEventListener('keydown', (key) => {
      if (key.key !== 'Escape' || !drag.current) return;
      if (latest.current.onStart) { key.preventDefault(); key.stopImmediatePropagation(); }
      cancel();
    }, { signal, capture: true });
  }

  function onClickCapture(event: MouseEvent<HTMLElement>) {
    if (event.detail && suppressClick.current) {
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!settings.enableShortcuts || event.defaultPrevented || event.nativeEvent.isComposing || options.busy || press.current) return;
    const matches = (id: string) => {
      const binding = shortcutBinding(settings.keyboardBindings, id);
      return shortcutPermitted(binding, settings.enableCharacterShortcuts) && shortcutMatches(event.nativeEvent, binding);
    };
    const up = matches('list:moveUp');
    if (!up && !matches('list:moveDown')) return;
    const row = rowFor(event.target, event.currentTarget);
    const from = row ? options.ids.indexOf(row.dataset.taskReorderRow ?? '') : -1;
    const to = from + (up ? -1 : 1);
    if (!row || from < 0) return;
    if (to < 0 || to >= options.ids.length) { event.preventDefault(); return; }
    event.preventDefault();
    clearTap();
    options.onReorder(moveId(options.ids, from, to));
    options.onCommit();
    announce(row, to, options.ids.length);
  }

  return { activeId, announcement, handlers: { onPointerDownCapture, onClickCapture, onKeyDown } };
}
