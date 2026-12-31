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
import {
  buildOrderedIdsForGap,
  resolvePowerballHover,
  type PowerballActionIslandZone,
  type PowerballDropResolution,
  type PowerballRowBox,
} from '@/utils/taskPowerballDrag';
import { hitTestPowerballIsland } from '@/components/tasks/PowerballActionIsland';
import { crossedIntoTodayAgenda, sendTodayAgendaDrag, TODAY_AGENDA_CLOSED } from '@/utils/todayAgendaDrop';

const ROW = '[data-task-reorder-row]';
const CONTENT = '[data-task-reorder-content]';
const OPEN = '[data-task-open]';
const SUBTASK_DRAG = '[data-subtask-drag-id]';
const CHECKLIST_DRAG = '[data-checklist-drag-id]';
const SUBTASK_REORDER_HANDLE = '[data-subtask-reorder-handle]';
const SUBTASK_OPEN = '[data-subtask-open]';
const IMMEDIATE_DRAG = '[data-task-drag-immediate]';
const CONTROL = 'button, a, input, select, textarea, label, [draggable="true"], [contenteditable="true"], [data-task-notes], [data-task-subtasks]';

export interface ReorderOptions {
  ids: string[];
  busy: boolean;
  scope?: string;
  mode?: 'reorder' | 'powerball';
  allowGapReorder?: boolean;
  allowNesting?: boolean;
  disabledNestIds?: ReadonlySet<string>;
  scheduleInTodayAgenda?: boolean;
  scrollContainer?: string;
  onStart?: () => void;
  onReorder: (ids: string[]) => void;
  onReorderSubtasks?: (parentId: string, orderedChildIds: string[]) => void | Promise<unknown>;
  onReorderChecklistItems?: (parentId: string, orderedItemIds: string[]) => void | Promise<unknown>;
  onCommit: () => void;
  onCancel: () => void;
  onNestAsSubtask?: (childId: string, parentId: string) => void | Promise<unknown>;
  onUnnestToGap?: (taskId: string, orderedRootIds: string[]) => void | Promise<unknown>;
  onIslandAction?: (taskId: string, action: PowerballActionIslandZone) => void | Promise<unknown>;
}

interface Tap {
  press: TaskRowPress;
  row: HTMLElement;
  timer: number;
}

interface SubtaskSiblingSnapshot {
  el: HTMLElement;
  id: string;
  top: number;
  height: number;
  center: number;
}

interface Drag {
  mode: 'reorder' | 'powerball';
  list: HTMLElement;
  row: HTMLElement;
  subtaskEl: HTMLElement | null;
  subtaskList: HTMLElement | null;
  subtaskSiblings: SubtaskSiblingSnapshot[];
  subtaskTargetIndex: number;
  subtaskStep: number;
  subtaskMinDelta: number;
  subtaskMaxDelta: number;
  isSubtaskReorder: boolean;
  subtaskKind?: 'linked' | 'checklist';
  content: HTMLElement;
  rows: HTMLElement[];
  scroll: HTMLElement | null;
  bottomNav: HTMLElement | null;
  offset: number;
  id: string;
  label: string;
  isSubtask: boolean;
  parentId?: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  agenda: HTMLElement | null;
  ghost: HTMLElement | null;
  powerball: HTMLElement | null;
  ballCaption: HTMLElement | null;
  frame: number;
  time: number;
  index: number;
  initialIndex: number;
  lastResolution: PowerballDropResolution;
}

interface Press {
  id: number;
  stop: () => void;
}

interface DragTargetMatch {
  id: string;
  row: HTMLElement;
  subtaskEl: HTMLElement | null;
  isSubtask: boolean;
  isSubtaskReorder: boolean;
  subtaskKind?: 'linked' | 'checklist';
  parentId?: string;
  immediateTouchDrag: boolean;
  openTarget: HTMLElement | null;
  label: string;
}

function matchDragTarget(target: EventTarget | null, list: HTMLElement, mode: 'reorder' | 'powerball'): DragTargetMatch | null {
  if (!(target instanceof Element)) return null;
  const row = target.closest<HTMLElement>(ROW);
  if (!row || row.parentElement !== list) return null;

  if (mode === 'powerball') {
    const reorderHandle = target.closest(SUBTASK_REORDER_HANDLE);
    const checklistEl = target.closest<HTMLElement>(CHECKLIST_DRAG);
    if (checklistEl && row.contains(checklistEl)) {
      const checklistId = checklistEl.dataset.checklistDragId;
      if (checklistId && reorderHandle) {
        return {
          id: checklistId,
          row,
          subtaskEl: checklistEl,
          isSubtask: true,
          isSubtaskReorder: true,
          subtaskKind: 'checklist',
          parentId: checklistEl.dataset.subtaskParentId || row.dataset.taskReorderRow,
          immediateTouchDrag: true,
          openTarget: null,
          label: checklistEl.dataset.reorderLabel || 'Checklist item',
        };
      }
      return null;
    }

    const subtaskEl = target.closest<HTMLElement>(SUBTASK_DRAG);
    if (subtaskEl && row.contains(subtaskEl)) {
      const subtaskId = subtaskEl.dataset.subtaskDragId;
      if (subtaskId && reorderHandle) {
        return {
          id: subtaskId,
          row,
          subtaskEl,
          isSubtask: true,
          isSubtaskReorder: true,
          subtaskKind: 'linked',
          parentId: subtaskEl.dataset.subtaskParentId || row.dataset.taskReorderRow,
          immediateTouchDrag: true,
          openTarget: null,
          label: subtaskEl.dataset.reorderLabel || subtaskEl.querySelector(SUBTASK_OPEN)?.textContent || 'Subtask',
        };
      }
      const immediate = Boolean(target.closest(IMMEDIATE_DRAG));
      const control = target.closest('button, a, input, select, textarea, label, [contenteditable="true"]');
      if (subtaskId && (!control || control.matches(SUBTASK_OPEN) || immediate)) {
        return {
          id: subtaskId,
          row,
          subtaskEl,
          isSubtask: true,
          isSubtaskReorder: false,
          subtaskKind: 'linked',
          parentId: subtaskEl.dataset.subtaskParentId || row.dataset.taskReorderRow,
          immediateTouchDrag: immediate,
          openTarget: control?.matches(SUBTASK_OPEN) ? (control as HTMLElement) : null,
          label: subtaskEl.dataset.reorderLabel || subtaskEl.querySelector(SUBTASK_OPEN)?.textContent || 'Subtask',
        };
      }
      return null;
    }
  }

  const taskId = row.dataset.taskReorderRow;
  if (!taskId) return null;
  const control = target.closest(CONTROL);
  if (control && !control.matches(OPEN)) return null;

  return {
    id: taskId,
    row,
    subtaskEl: null,
    isSubtask: false,
    isSubtaskReorder: false,
    immediateTouchDrag: Boolean(target.closest(IMMEDIATE_DRAG)),
    openTarget: control?.matches(OPEN) ? (control as HTMLElement) : target.closest<HTMLElement>(OPEN),
    label: row.dataset.reorderLabel ?? row.querySelector(OPEN)?.textContent ?? 'Task',
  };
}

function moveId(ids: string[], from: number, to: number): string[] {
  const order = [...ids];
  order.splice(to, 0, order.splice(from, 1)[0]);
  return order;
}

function islandActionEquals(a: PowerballActionIslandZone | null, b: PowerballActionIslandZone | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.zone !== b.zone) return false;
  if (a.zone === 'priority' && b.zone === 'priority') return a.level === b.level;
  if (a.zone === 'category' && b.zone === 'category') {
    return a.categoryId === b.categoryId && Boolean(a.createNew) === Boolean(b.createNew);
  }
  return true;
}

/**
 * Unifies pointer task drag gestures across simple Y-reorder lists (Focus Queue)
 * and XY Powerball drag/gap-split/subtask-nest/action-island lists (Today & Tasks).
 */
export function useTaskReorderGesture(options: ReorderOptions) {
  const { settings } = useSettings();
  const mode = options.mode ?? 'reorder';
  const latest = useRef(options);
  latest.current = options;
  const press = useRef<Press | null>(null);
  const tap = useRef<Tap | null>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const lastIslandZone = useRef<PowerballActionIslandZone | null>(null);
  const [activeId, setActiveId] = useState<string>();
  const [hoveredIslandAction, setHoveredIslandAction] = useState<PowerballActionIslandZone | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const pendingKeyboardScroll = useRef<{
    list: HTMLElement;
    id: string;
    expectedIndex: number;
    refocusOpen: boolean;
  } | null>(null);
  const pendingSubtaskScroll = useRef<{
    list: HTMLElement;
    id: string;
    expectedIndex: number;
    refocusOpen: boolean;
  } | null>(null);

  function updateIslandHover(next: PowerballActionIslandZone | null) {
    if (!islandActionEquals(lastIslandZone.current, next)) {
      lastIslandZone.current = next;
      setHoveredIslandAction(next);
    }
  }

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
      child instanceof HTMLElement && ids.has(child.dataset.taskReorderRow ?? ''),
    );
    active.index = active.isSubtask ? -1 : active.rows.indexOf(active.row);
  }

  function clearSubtaskReorderVisuals(active: Drag) {
    for (const sibling of active.subtaskSiblings) {
      sibling.el.style.removeProperty('transform');
      delete sibling.el.dataset.subtaskReordering;
    }
    if (active.subtaskList) {
      delete active.subtaskList.dataset.subtaskReorderList;
    }
  }

  function updateSubtaskReorderState(active: Drag) {
    const { subtaskSiblings, initialIndex, subtaskStep, subtaskMinDelta, subtaskMaxDelta } = active;
    if (!subtaskSiblings.length || initialIndex < 0) return;
    const rawDelta = active.y - active.startY;
    const delta = Math.max(subtaskMinDelta, Math.min(subtaskMaxDelta, rawDelta));
    const draggedCenter = subtaskSiblings[initialIndex].center + delta;
    const targetIndex = taskReorderTargetIndex(
      subtaskSiblings.length,
      initialIndex,
      draggedCenter,
      (index) => subtaskSiblings[index].center,
    );
    active.subtaskTargetIndex = targetIndex;

    subtaskSiblings.forEach((sibling, index) => {
      if (index === initialIndex) {
        sibling.el.style.transform = `translate3d(0, ${Math.round(delta)}px, 0)`;
      } else if (targetIndex > initialIndex && index > initialIndex && index <= targetIndex) {
        sibling.el.style.transform = `translate3d(0, ${-subtaskStep}px, 0)`;
      } else if (targetIndex < initialIndex && index >= targetIndex && index < initialIndex) {
        sibling.el.style.transform = `translate3d(0, ${subtaskStep}px, 0)`;
      } else {
        sibling.el.style.removeProperty('transform');
      }
    });
  }

  function clearPowerballVisuals(active: Drag) {
    for (const row of active.rows) {
      row.style.removeProperty('transform');
      delete row.dataset.powerballNestTarget;
      delete row.dataset.powerballSource;
      delete row.dataset.powerballGap;
    }
    if (active.subtaskEl) {
      delete active.subtaskEl.dataset.taskSubtaskDragging;
    }
    delete active.list.dataset.taskPowerballDragging;
    active.powerball?.remove();
    active.powerball = null;
    active.ballCaption = null;
    updateIslandHover(null);
  }

  function positionPowerballClone(active: Drag) {
    const ball = active.powerball;
    if (!ball) return;
    const width = ball.offsetWidth || 52;
    const height = ball.offsetHeight || 52;
    const tx = Math.round(active.x - width / 2);
    const ty = Math.round(active.y - height / 2);
    ball.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
  }

  function updatePowerballState(active: Drag): PowerballDropResolution {
    positionPowerballClone(active);
    const across = overAgendaSide(active);
    const agendaTarget = across ? agendaAt(active.x, active.y) : null;
    showAgendaDrag(active, agendaTarget);

    // Measure un-transformed layout coords (`offsetTop` / `offsetHeight`) so gap transforms never cause feedback jitter.
    const listRect = active.list.getBoundingClientRect();
    const listContentTop = listRect.top + active.list.clientTop;
    const disabledNest = latest.current.disabledNestIds;
    const boxes: PowerballRowBox[] = active.rows.map((row, index) => {
      const top = listContentTop + row.offsetTop;
      const height = row.offsetHeight;
      const rowId = row.dataset.taskReorderRow ?? '';
      return {
        id: rowId,
        index,
        top,
        bottom: top + height,
        height,
        nestAllowed: !disabledNest?.has(rowId),
      };
    });

    const islandZone = agendaTarget ? null : hitTestPowerballIsland(active.x, active.y);
    const allowGap = latest.current.allowGapReorder ?? true;
    const allowNest = latest.current.allowNesting ?? true;

    const hover = resolvePowerballHover({
      x: active.x,
      y: active.y,
      listLeft: listRect.left,
      listRight: listRect.right,
      rows: boxes,
      draggedId: active.id,
      draggedIndex: active.initialIndex,
      isSubtaskDrag: active.isSubtask,
      draggedParentId: active.parentId,
      allowGapReorder: allowGap,
      allowNesting: allowNest,
      agendaTargetActive: Boolean(agendaTarget),
      islandZone,
    });

    const topRowIndex =
      hover.gapIndex !== null && hover.gapIndex < active.rows.length ? hover.gapIndex : -1;
    const bottomRowIndex =
      hover.gapIndex !== null && hover.gapIndex === active.rows.length && active.rows.length > 0
        ? active.rows.length - 1
        : -1;

    active.rows.forEach((row, index) => {
      row.style.removeProperty('transform');

      if (index === topRowIndex) {
        row.dataset.powerballGap = 'top';
      } else if (index === bottomRowIndex) {
        row.dataset.powerballGap = 'bottom';
      } else {
        delete row.dataset.powerballGap;
      }

      const rowId = row.dataset.taskReorderRow ?? '';
      if (hover.nestParentId && rowId === hover.nestParentId) {
        row.dataset.powerballNestTarget = 'true';
      } else {
        delete row.dataset.powerballNestTarget;
      }
    });

    updateIslandHover(hover.resolution.kind === 'island' ? hover.resolution.action : null);

    if (active.powerball) {
      if (hover.resolution.kind === 'nest') active.powerball.dataset.tone = 'nest';
      else if (hover.resolution.kind === 'gap') active.powerball.dataset.tone = 'gap';
      else if (hover.resolution.kind === 'island') {
        active.powerball.dataset.tone = hover.resolution.action.zone === 'drop' ? 'drop' : 'action';
      } else {
        active.powerball.dataset.tone = 'neutral';
      }
    }

    active.lastResolution = hover.resolution;
    return hover.resolution;
  }

  function positionSimpleReorder(active: Drag, reorder: boolean) {
    const top = active.list.getBoundingClientRect().top + active.list.clientTop;
    const dragTop = active.y - active.offset;
    const translate = dragTop - top - active.row.offsetTop;
    active.content.style.translate = `0 ${translate}px`;
    if (!reorder || active.index < 0) return active.index;
    const to = taskReorderTargetIndex(
      active.rows.length,
      active.index,
      dragTop - top + active.row.offsetHeight / 2,
      (index) => active.rows[index].offsetTop + active.rows[index].offsetHeight / 2,
    );
    if (to !== active.index) {
      const ids = active.rows.map((row) => row.dataset.taskReorderRow!);
      latest.current.onReorder(moveId(ids, active.index, to));
    }
    return to;
  }

  function agendaAt(x: number, y: number) {
    return latest.current.scheduleInTodayAgenda && document.documentElement.dataset.todayAgendaOpen === 'true'
      ? document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-today-agenda-drop]') ?? null
      : null;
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
      if (active.powerball) active.powerball.style.opacity = '';
      return;
    }
    target.dataset.taskReorderScrolling = '';
    active.row.dataset.taskReorderScheduling = '';
    if (active.powerball) active.powerball.style.opacity = '0';
    if (!active.ghost) {
      const ghost = document.createElement('div');
      ghost.className = 'task-reorder-agenda-ghost';
      ghost.textContent = active.label;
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

      if (active.isSubtaskReorder) {
        updateSubtaskReorderState(active);
        return;
      }

      if (active.mode === 'powerball') {
        const res = updatePowerballState(active);
        const scroll = active.agenda ?? (res.kind === 'island' ? null : active.scroll);
        if (scroll) {
          const viewport = scroll.getBoundingClientRect();
          const islandEl = document.querySelector<HTMLElement>('[data-powerball-island] .powerball-action-island');
          const bottomObstacle = active.agenda
            ? undefined
            : (islandEl?.getBoundingClientRect() ?? active.bottomNav?.getBoundingClientRect());
          const bottom = bottomObstacle?.height ? Math.min(viewport.bottom, bottomObstacle.top - 8) : viewport.bottom;
          const speed = taskReorderEdgeSpeed(active.y, viewport.top, bottom);
          if (speed && (active.agenda || !overAgendaSide(active))) {
            const list = active.list.getBoundingClientRect();
            const available = active.agenda ? Infinity : speed < 0 ? viewport.top - list.top : list.bottom - bottom;
            if (available > 0) {
              const previous = scroll.scrollTop;
              scroll.scrollTop += Math.sign(speed) * Math.min(available, Math.max(1, Math.abs(speed) * elapsed / 1000));
              if (scroll.scrollTop !== previous) schedule(active);
            }
          }
        }
        if (active.agenda) {
          sendTodayAgendaDrag(active.agenda, { kind: 'preview', taskId: active.id, y: active.y });
        }
        return;
      }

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
      else if (!across) positionSimpleReorder(active, true);
    });
  }

  function stopDrag(keepOrder: boolean, index?: number) {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    window.cancelAnimationFrame(active.frame);
    showAgendaDrag(active, null);
    if (active.isSubtaskReorder) {
      clearSubtaskReorderVisuals(active);
    } else if (active.mode === 'powerball') {
      clearPowerballVisuals(active);
    } else {
      active.content.style.removeProperty('translate');
    }
    delete active.row.dataset.taskReorderActive;
    if (active.scroll) delete active.scroll.dataset.taskReorderScrolling;
    setActiveId(undefined);

    if (active.isSubtaskReorder) {
      return;
    }

    if (active.mode === 'powerball') {
      if (!keepOrder) {
        latest.current.onCancel();
      }
      return;
    }

    if (keepOrder) {
      if (index !== undefined && index >= 0 && index !== active.initialIndex) announce(active.label, index, active.rows.length);
      latest.current.onCommit();
    } else {
      latest.current.onCancel();
    }
  }

  function announce(label: string, index: number, length: number) {
    setAnnouncement(`${label}, position ${index + 1} of ${length}`);
  }

  function scrollMovedElementIntoView(
    movedEl: HTMLElement,
    refocusSelector: string | null,
  ) {
    if (refocusSelector) {
      const focusTarget = movedEl.querySelector<HTMLElement>(refocusSelector);
      if (focusTarget && document.activeElement !== focusTarget) {
        focusTarget.focus({ preventScroll: true });
      }
    }
    const scroll = movedEl.closest<HTMLElement>(options.scrollContainer ?? '#workspace-main');
    if (scroll && scroll.scrollHeight > scroll.clientHeight + 1) {
      const viewport = scroll.getBoundingClientRect();
      const bottomObstacle = options.scrollContainer
        ? null
        : document.querySelector<HTMLElement>('[data-workspace-bottom-nav]')?.getBoundingClientRect();
      const visibleTop = viewport.top + 12;
      const visibleBottom = (bottomObstacle?.height ? Math.min(viewport.bottom, bottomObstacle.top) : viewport.bottom) - 12;
      const rowRect = movedEl.getBoundingClientRect();
      const rowHeight = rowRect.bottom - rowRect.top;
      const viewHeight = visibleBottom - visibleTop;
      if (rowRect.top < visibleTop || rowHeight > viewHeight) {
        scroll.scrollTop += rowRect.top - visibleTop;
      } else if (rowRect.bottom > visibleBottom) {
        scroll.scrollTop += rowRect.bottom - visibleBottom;
      }
    } else {
      movedEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  useLayoutEffect(() => {
    const pendingScroll = pendingKeyboardScroll.current;
    if (pendingScroll && options.ids.indexOf(pendingScroll.id) === pendingScroll.expectedIndex) {
      pendingKeyboardScroll.current = null;
      const movedRow = Array.from(pendingScroll.list.children).find(
        (child): child is HTMLElement =>
          child instanceof HTMLElement && child.dataset.taskReorderRow === pendingScroll.id,
      );
      if (movedRow) {
        scrollMovedElementIntoView(movedRow, pendingScroll.refocusOpen ? OPEN : null);
      }
    }

    const pendingSubtask = pendingSubtaskScroll.current;
    if (pendingSubtask) {
      const siblings = Array.from(pendingSubtask.list.children).filter(
        (child): child is HTMLElement =>
          child instanceof HTMLElement && Boolean(child.dataset.subtaskDragId),
      );
      const currentIdx = siblings.findIndex((child) => child.dataset.subtaskDragId === pendingSubtask.id);
      if (currentIdx === pendingSubtask.expectedIndex) {
        pendingSubtaskScroll.current = null;
        scrollMovedElementIntoView(siblings[currentIdx], pendingSubtask.refocusOpen ? SUBTASK_OPEN : null);
      }
    }

    const active = drag.current;
    if (!active) return;
    syncRows(active);
    const invalidRoot = !active.isSubtask && active.index < 0;
    const invalidSubtask = active.isSubtask && !active.row.isConnected;
    if (invalidRoot || invalidSubtask || options.busy) {
      press.current?.stop();
      stopDrag(false);
    } else if (active.isSubtaskReorder) {
      updateSubtaskReorderState(active);
    } else if (active.mode === 'powerball') {
      updatePowerballState(active);
    } else if (!active.agenda && !overAgendaSide(active)) {
      positionSimpleReorder(active, false);
    }
  });

  const resetGestureRef = useRef(resetGesture);
  resetGestureRef.current = resetGesture;

  useLayoutEffect(() => {
    const onAgendaClosed = () => resetGestureRef.current();
    if (options.scheduleInTodayAgenda) window.addEventListener(TODAY_AGENDA_CLOSED, onAgendaClosed);
    return () => {
      window.removeEventListener(TODAY_AGENDA_CLOSED, onAgendaClosed);
      resetGestureRef.current();
    };
  }, [options.scope, options.scheduleInTodayAgenda]);

  function onPointerDownCapture(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    if (press.current) resetGesture();
    suppressClick.current = false;
    const list = event.currentTarget;
    const match = matchDragTarget(event.target, list, mode);
    const canSchedule = options.scheduleInTodayAgenda && document.documentElement.dataset.todayAgendaOpen === 'true';
    const minItems = mode === 'powerball' ? 1 : 2;
    if (!match || options.busy || (options.ids.length < minItems && !canSchedule && !match.isSubtask)) {
      clearTap();
      return;
    }

    const { row, id, subtaskEl, isSubtask, isSubtaskReorder, subtaskKind, parentId, immediateTouchDrag, openTarget, label } = match;
    const pressInfo = { id, pointerType: event.pointerType, x: event.clientX, y: event.clientY, time: event.timeStamp };
    const second = Boolean(tap.current && isTaskRowDoublePress(tap.current.press, pressInfo));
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
        if (active.isSubtaskReorder) {
          updateSubtaskReorderState(active);
          const { initialIndex, subtaskTargetIndex, subtaskSiblings, parentId: activeParentId, subtaskKind: activeKind, label: activeLabel } = active;
          stopDrag(false);
          if (activeParentId && initialIndex >= 0 && subtaskTargetIndex >= 0 && subtaskTargetIndex !== initialIndex) {
            const orderedIds = moveId(subtaskSiblings.map((s) => s.id), initialIndex, subtaskTargetIndex);
            if (activeKind === 'checklist') {
              void latest.current.onReorderChecklistItems?.(activeParentId, orderedIds);
            } else {
              void latest.current.onReorderSubtasks?.(activeParentId, orderedIds);
            }
            announce(activeLabel, subtaskTargetIndex, orderedIds.length);
          }
          return;
        }
        if (active.mode === 'powerball') {
          const resolution = updatePowerballState(active);
          if (resolution.kind === 'agenda' && active.agenda) {
            sendTodayAgendaDrag(active.agenda, { kind: 'drop', taskId: active.id, y: active.y });
            stopDrag(false);
            return;
          }
          const currentRootIds = active.rows.map((item) => item.dataset.taskReorderRow!);
          stopDrag(false);
          if (resolution.kind === 'island') {
            void latest.current.onIslandAction?.(active.id, resolution.action);
            return;
          }
          if (resolution.kind === 'nest') {
            void latest.current.onNestAsSubtask?.(active.id, resolution.parentId);
            setAnnouncement(`Added ${active.label} as subtask`);
            return;
          }
          if (resolution.kind === 'gap') {
            const orderedIds = buildOrderedIdsForGap(
              currentRootIds,
              active.id,
              active.initialIndex,
              resolution.gapIndex,
            );
            if (active.isSubtask) {
              void latest.current.onUnnestToGap?.(active.id, orderedIds);
              setAnnouncement(`Moved ${active.label} to main list`);
            } else {
              const targetIdx = orderedIds.indexOf(active.id);
              latest.current.onReorder(orderedIds);
              latest.current.onCommit();
              if (targetIdx >= 0 && targetIdx !== active.initialIndex) {
                announce(active.label, targetIdx, orderedIds.length);
              }
            }
            return;
          }
          latest.current.onCancel();
          return;
        }

        const across = overAgendaSide(active);
        const target = across ? agendaAt(active.x, active.y) : null;
        if (target) sendTodayAgendaDrag(target, { kind: 'drop', taskId: active.id, y: active.y });
        if (across) stopDrag(false);
        else stopDrag(true, positionSimpleReorder(active, true));
        return;
      }

      const targetMatch = matchDragTarget(document.elementFromPoint(next.clientX, next.clientY), list, mode);
      if (moved || !targetMatch || targetMatch.id !== id) {
        clearTap();
        return;
      }
      const releasedOnTitle = Boolean(openTarget && openTarget.contains(document.elementFromPoint(next.clientX, next.clientY)));
      const triggerOpen = () => {
        if (!releasedOnTitle || !openTarget?.isConnected) return;
        openTarget.focus({ preventScroll: true });
        openTarget.click();
      };

      if (second || immediateTouchDrag || pressInfo.pointerType !== 'touch') {
        clearTap();
        triggerOpen();
        return;
      }
      row.dataset.taskReorderPrimed = pressInfo.pointerType;
      tap.current = {
        press: { ...pressInfo, x: next.clientX, y: next.clientY, time: next.timeStamp },
        row,
        timer: window.setTimeout(() => {
          clearTap();
          triggerOpen();
        }, TASK_REORDER_DOUBLE_PRESS_MS),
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
      const canDrag = immediateTouchDrag
        ? distance >= TASK_REORDER_DRAG_DISTANCE
        : canStartTaskRowDrag(pressInfo.pointerType, second, distance);
      if (!drag.current && !canDrag) return;

      if (!drag.current) {
        const content = row.querySelector<HTMLElement>(CONTENT);
        if (!content || latest.current.busy || (!isSubtask && !latest.current.ids.includes(id))) return;
        const scroll = list.closest<HTMLElement>(latest.current.scrollContainer ?? '#workspace-main');

        let subtaskList: HTMLElement | null = null;
        let subtaskSiblings: SubtaskSiblingSnapshot[] = [];
        let subtaskInitialIndex = -1;
        let subtaskStep = 0;
        let subtaskMinDelta = 0;
        let subtaskMaxDelta = 0;

        if (isSubtaskReorder && subtaskEl?.parentElement) {
          subtaskList = subtaskEl.parentElement;
          const attr = subtaskKind === 'checklist' ? 'checklistDragId' : 'subtaskDragId';
          const selector = subtaskKind === 'checklist' ? CHECKLIST_DRAG : SUBTASK_DRAG;
          const siblingEls = Array.from(subtaskList.children).filter(
            (child): child is HTMLElement => child instanceof HTMLElement && child.matches(selector),
          );
          if (siblingEls.length < 2) return;
          subtaskSiblings = siblingEls.map((el) => ({
            el,
            id: el.dataset[attr] ?? '',
            top: el.offsetTop,
            height: el.offsetHeight,
            center: el.offsetTop + el.offsetHeight / 2,
          }));
          subtaskInitialIndex = subtaskSiblings.findIndex((s) => s.id === id);
          if (subtaskInitialIndex < 0) return;
          const draggedSnap = subtaskSiblings[subtaskInitialIndex];
          const nextSnap = subtaskSiblings[subtaskInitialIndex + 1];
          const prevSnap = subtaskSiblings[subtaskInitialIndex - 1];
          subtaskStep = nextSnap
            ? nextSnap.top - draggedSnap.top
            : prevSnap
              ? draggedSnap.top - prevSnap.top
              : draggedSnap.height;
          const firstTop = subtaskSiblings[0].top;
          const lastBottom = subtaskSiblings[subtaskSiblings.length - 1].top + subtaskSiblings[subtaskSiblings.length - 1].height;
          subtaskMinDelta = firstTop - draggedSnap.top;
          subtaskMaxDelta = lastBottom - (draggedSnap.top + draggedSnap.height);
        }

        let powerball: HTMLElement | null = null;
        let ballCaption: HTMLElement | null = null;
        if (mode === 'powerball' && !isSubtaskReorder) {
          const portalTarget = document.querySelector('.lumina-app-frame') ?? document.body;
          powerball = document.createElement('div');
          powerball.className = 'task-powerball';
          powerball.setAttribute('aria-hidden', 'true');
          powerball.dataset.tone = 'neutral';

          const core = document.createElement('span');
          core.className = 'task-powerball-core';
          const initial = (label.trim().slice(0, 2) || '•').toUpperCase();
          core.textContent = initial;

          ballCaption = document.createElement('span');
          ballCaption.className = 'task-powerball-caption';
          ballCaption.textContent = label;

          powerball.appendChild(core);
          powerball.appendChild(ballCaption);
          const tx = Math.round(next.clientX - 26);
          const ty = Math.round(next.clientY - 26);
          powerball.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
          portalTarget.appendChild(powerball);
          requestAnimationFrame(() => {
            if (powerball?.isConnected) powerball.dataset.morphed = 'true';
          });
        }

        const active: Drag = {
          mode,
          id,
          label,
          isSubtask,
          isSubtaskReorder,
          subtaskKind,
          parentId,
          startX: pressInfo.x,
          startY: pressInfo.y,
          x: next.clientX,
          agenda: null,
          ghost: null,
          powerball,
          ballCaption,
          list,
          row,
          subtaskEl,
          subtaskList,
          subtaskSiblings,
          subtaskTargetIndex: subtaskInitialIndex,
          subtaskStep,
          subtaskMinDelta,
          subtaskMaxDelta,
          content,
          rows: [],
          index: -1,
          initialIndex: isSubtaskReorder ? subtaskInitialIndex : isSubtask ? -1 : latest.current.ids.indexOf(id),
          scroll,
          bottomNav: latest.current.scrollContainer ? null : document.querySelector<HTMLElement>('[data-workspace-bottom-nav]'),
          offset: pressInfo.y - row.getBoundingClientRect().top,
          y: next.clientY,
          frame: 0,
          time: next.timeStamp,
          lastResolution: { kind: 'cancel' },
        };

        latest.current.onStart?.();
        drag.current = active;
        if (isSubtaskReorder && subtaskList && subtaskEl) {
          subtaskList.dataset.subtaskReorderList = 'true';
          subtaskEl.dataset.subtaskReordering = 'true';
        } else if (mode === 'powerball') {
          list.dataset.taskPowerballDragging = 'true';
          if (subtaskEl) subtaskEl.dataset.taskSubtaskDragging = 'true';
          else row.dataset.powerballSource = 'true';
        }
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
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) cancel();
    }, { signal });
    window.addEventListener('keydown', (key) => {
      if (key.key !== 'Escape' || !drag.current) return;
      if (latest.current.onStart || drag.current.mode === 'powerball') {
        key.preventDefault();
        key.stopImmediatePropagation();
      }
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
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>(ROW) : null;
    if (!row || row.parentElement !== event.currentTarget) return;

    const subtaskEl = event.target instanceof Element ? event.target.closest<HTMLElement>(SUBTASK_DRAG) : null;
    if (subtaskEl && row.contains(subtaskEl)) {
      const subtaskId = subtaskEl.dataset.subtaskDragId;
      const parentId = subtaskEl.dataset.subtaskParentId || row.dataset.taskReorderRow;
      const siblingList = subtaskEl.parentElement;
      if (!subtaskId || !parentId || !siblingList || !options.onReorderSubtasks) return;
      const siblings = Array.from(siblingList.children).filter(
        (child): child is HTMLElement => child instanceof HTMLElement && Boolean(child.dataset.subtaskDragId),
      );
      const siblingIds = siblings.map((el) => el.dataset.subtaskDragId!);
      const fromSub = siblingIds.indexOf(subtaskId);
      const toSub = fromSub + (up ? -1 : 1);
      if (fromSub < 0) return;
      if (toSub < 0 || toSub >= siblingIds.length) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      clearTap();
      pendingSubtaskScroll.current = {
        list: siblingList,
        id: subtaskId,
        expectedIndex: toSub,
        refocusOpen: event.target instanceof HTMLElement && event.target.matches(SUBTASK_OPEN),
      };
      void options.onReorderSubtasks(parentId, moveId(siblingIds, fromSub, toSub));
      announce(
        subtaskEl.dataset.reorderLabel || subtaskEl.querySelector(SUBTASK_OPEN)?.textContent || 'Subtask',
        toSub,
        siblingIds.length,
      );
      return;
    }

    const from = options.ids.indexOf(row.dataset.taskReorderRow ?? '');
    const to = from + (up ? -1 : 1);
    if (from < 0) return;
    if (to < 0 || to >= options.ids.length) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    clearTap();
    const movedId = options.ids[from];
    pendingKeyboardScroll.current = {
      list: event.currentTarget,
      id: movedId,
      expectedIndex: to,
      refocusOpen: event.target instanceof HTMLElement && event.target.matches(OPEN),
    };
    options.onReorder(moveId(options.ids, from, to));
    options.onCommit();
    announce(row.dataset.reorderLabel ?? row.querySelector(OPEN)?.textContent ?? 'Task', to, options.ids.length);
  }

  return {
    activeId,
    hoveredIslandAction,
    announcement,
    handlers: { onPointerDownCapture, onClickCapture, onKeyDown },
  };
}
