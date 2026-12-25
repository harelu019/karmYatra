import { openKeyboardOverlay } from '@/hooks/useKeyboardShortcuts';

const item = '[data-keyboard-item]';
type Position = { key: string; index: number };
const positions = new Map<string, Position>();

export const FOCUS_TODAY_TASKS_EVENT = 'karmyatra:focus-tasks-today';
export type FocusTasksRequestScope = 'current' | 'today-tasks';

let keyboardModalityActive = false;
let modalityListenersInstalled = false;
let pendingFocusScope: FocusTasksRequestScope | null = null;
const KEYBOARD_FOCUSED_ATTR = 'data-keyboard-focused';

function clearKeyboardFocusedMarks() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll<HTMLElement>(`[${KEYBOARD_FOCUSED_ATTR}]`).forEach((el) => {
    el.removeAttribute(KEYBOARD_FOCUSED_ATTR);
  });
}

export function installKeyboardModalityTracker() {
  if (modalityListenersInstalled || typeof window === 'undefined') return;
  modalityListenersInstalled = true;
  window.addEventListener('pointerdown', () => {
    keyboardModalityActive = false;
    clearKeyboardFocusedMarks();
  }, true);
  window.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'Tab' || event.key.startsWith('Arrow') || event.key === 'W' || event.key === 'w') {
      keyboardModalityActive = true;
    }
  }, true);
}

export function markKeyboardNavigation() {
  keyboardModalityActive = true;
}

export function isKeyboardNavigation() {
  return keyboardModalityActive;
}

/**
 * Pure route planner for global W: stay in place on Today or any Tasks view/day,
 * and navigate to Today's Tasks view only when invoked from another workspace route.
 */
export function resolveFocusTasksTarget(currentPath: string): {
  scope: FocusTasksRequestScope;
  navigateTo: string | null;
} {
  const pathname = currentPath.split('?')[0] || '/';
  if (pathname === '/' || pathname === '/tasks' || pathname.startsWith('/tasks/')) {
    return { scope: 'current', navigateTo: null };
  }
  return { scope: 'today-tasks', navigateTo: '/tasks?view=today' };
}

export function requestFocusTodayTasks(scope: FocusTasksRequestScope = 'today-tasks') {
  pendingFocusScope = scope;
}

export function hasPendingFocusTodayTasks() {
  return pendingFocusScope !== null;
}

export function peekPendingFocusTasksScope(): FocusTasksRequestScope | null {
  return pendingFocusScope;
}

export function consumePendingFocusTodayTasks() {
  const active = pendingFocusScope !== null;
  pendingFocusScope = null;
  return active;
}

export function workspaceFocusRoute() {
  return window.location.pathname;
}

export function visibleKeyboardElements(root: ParentNode, selector: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(element =>
    !element.closest('[inert], [hidden], [aria-hidden="true"], :disabled, [data-task-exiting]') && element.getClientRects().length > 0);
}

export function focusKeyboardElement(
  element: HTMLElement | undefined | null,
  options?: { preventScroll?: boolean },
) {
  if (!element) return false;
  markKeyboardNavigation();
  clearKeyboardFocusedMarks();
  if (!element.matches('button, a[href], input, select, textarea, [tabindex]')) element.tabIndex = -1;
  // Transient attribute guarantees the focus ring shows reliably on Chromium and Tauri WebKitGTK after programmatic focus.
  element.setAttribute(KEYBOARD_FOCUSED_ATTR, 'true');
  element.addEventListener('blur', () => {
    element.removeAttribute(KEYBOARD_FOCUSED_ATTR);
  }, { once: true });
  if (options?.preventScroll) {
    element.focus({ preventScroll: true });
  } else {
    element.focus();
    element.scrollIntoView?.({ block: 'nearest' });
  }
  const focused = document.activeElement === element;
  if (!focused) {
    element.removeAttribute(KEYBOARD_FOCUSED_ATTR);
  }
  return focused;
}

export function focusFirstTaskInContainer(
  root: ParentNode | null,
  options?: { preferPriority?: boolean },
): boolean {
  if (!root) return false;
  if (options?.preferPriority) {
    const priorityList = visibleKeyboardElements(root, '[data-keyboard-priority-list]')[0];
    const priorityTask = priorityList
      ? visibleKeyboardElements(priorityList, '[data-keyboard-item][data-task-open]')[0]
      : undefined;
    if (priorityTask) return focusKeyboardElement(priorityTask);
  }
  const firstTask = visibleKeyboardElements(root, '[data-keyboard-item][data-task-open]')[0];
  if (firstTask) return focusKeyboardElement(firstTask);
  return focusTopmostWorkspaceItem(root);
}

/**
 * Retry focusing the first visible task across a bounded number of animation frames
 * so lazy route mounts and exiting `inert` flags settle without hijacking later clicks.
 */
export function scheduleBoundedTaskFocus(
  getRoot: () => HTMLElement | null,
  options?: { preferPriority?: boolean; maxFrames?: number; shouldStop?: () => boolean },
): () => void {
  const maxFrames = options?.maxFrames ?? 14;
  let cancelled = false;
  let rafId = 0;
  let attempts = 0;

  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener('pointerdown', cancel, true);
  };

  window.addEventListener('pointerdown', cancel, true);

  const tick = () => {
    if (cancelled || options?.shouldStop?.()) {
      cancel();
      return;
    }
    const root = getRoot();
    if (root && !root.closest('[inert], [data-route-inactive]')) {
      const taskItem = options?.preferPriority
        ? (visibleKeyboardElements(root, '[data-keyboard-priority-list] [data-keyboard-item][data-task-open]')[0]
            ?? visibleKeyboardElements(root, '[data-keyboard-item][data-task-open]')[0])
        : visibleKeyboardElements(root, '[data-keyboard-item][data-task-open]')[0];
      if (taskItem) {
        focusKeyboardElement(taskItem);
        cancel();
        return;
      }
      if (attempts >= maxFrames) {
        focusTopmostWorkspaceItem(root);
        cancel();
        return;
      }
    }
    attempts += 1;
    if (attempts <= maxFrames) {
      rafId = requestAnimationFrame(tick);
    } else {
      cancel();
    }
  };

  rafId = requestAnimationFrame(tick);
  return cancel;
}

function escapeAttrValue(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value);
  return value.replace(/["\\]/g, '\\$&');
}

/**
 * Pure selector resolver for restoring focus to the task row that opened
 * Task Details: prefers the live opener button, then looks up by task ID
 * (matching both `data-task-id` and `data-keyboard-item` across Today/Tasks),
 * then falls back to the caller-provided fallback element.
 */
export function resolveTaskFocusReturnTarget(options: {
  opener: HTMLElement | null | undefined;
  root: ParentNode | null | undefined;
  taskId: string;
  adjacentIds?: readonly string[];
  fallback?: HTMLElement | null;
  allowFallback?: boolean;
}): HTMLElement | null {
  const { opener, root, taskId, adjacentIds = [], fallback = null, allowFallback = true } = options;
  const isFocusable = (el: HTMLElement | null | undefined): el is HTMLElement =>
    Boolean(
      el &&
      el.isConnected &&
      !el.closest('[inert], [hidden], [aria-hidden="true"], :disabled, [data-task-exiting]') &&
      el.getClientRects().length > 0,
    );

  if (isFocusable(opener)) return opener;

  if (root && taskId) {
    const escaped = escapeAttrValue(taskId);
    const byTaskId = visibleKeyboardElements(root, `[data-task-open][data-task-id="${escaped}"]`)[0];
    if (isFocusable(byTaskId)) return byTaskId;
    const byKeyboardItem = visibleKeyboardElements(root, `[data-task-open][data-keyboard-item="${escaped}"]`)[0];
    if (isFocusable(byKeyboardItem)) return byKeyboardItem;
  }

  if (root && adjacentIds.length > 0) {
    for (const candidateId of adjacentIds) {
      if (!candidateId) continue;
      const escaped = escapeAttrValue(candidateId);
      const byTaskId = visibleKeyboardElements(root, `[data-task-open][data-task-id="${escaped}"]`)[0];
      if (isFocusable(byTaskId)) return byTaskId;
      const byKeyboardItem = visibleKeyboardElements(root, `[data-task-open][data-keyboard-item="${escaped}"]`)[0];
      if (isFocusable(byKeyboardItem)) return byKeyboardItem;
    }
  }

  if (allowFallback) {
    if (isFocusable(fallback)) return fallback;
    if (root) {
      const firstVisible = visibleKeyboardElements(root, '[data-keyboard-item][data-task-open]')[0];
      if (isFocusable(firstVisible)) return firstVisible;
    }
  }
  return null;
}

/**
 * Restore both DOM focus and the persistent `data-keyboard-focused` highlight
 * to the task row that opened Task Details after a sheet/panel closes.
 * Retries for a bounded number of animation frames while exit animations or
 * `inert` attributes clear, and cancels immediately if the user clicks elsewhere.
 */
export function scheduleTaskFocusRestore(options: {
  getOpener: () => HTMLElement | null;
  getRoot: () => HTMLElement | null;
  taskId: string;
  getAdjacentIds?: () => readonly string[];
  fallback?: () => HTMLElement | null;
  preventScroll?: boolean;
  maxFrames?: number;
  onSettled?: () => void;
}): () => void {
  const maxFrames = options.maxFrames ?? 16;
  let cancelled = false;
  let rafId = 0;
  let attempts = 0;

  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener('pointerdown', cancel, true);
  };

  window.addEventListener('pointerdown', cancel, true);

  const tick = () => {
    if (cancelled) return;
    const root = options.getRoot();
    const rootBlocked = Boolean(root?.closest?.('[inert], [data-route-inactive]'));
    if (!rootBlocked) {
      const adjacentIds = options.getAdjacentIds?.() ?? [];
      const allowFallback = attempts >= maxFrames;
      const target = resolveTaskFocusReturnTarget({
        opener: options.getOpener(),
        root,
        taskId: options.taskId,
        adjacentIds,
        fallback: allowFallback ? (options.fallback?.() ?? null) : null,
        allowFallback,
      });
      if (target && focusKeyboardElement(target, { preventScroll: options.preventScroll })) {
        options.onSettled?.();
        cancel();
        return;
      }
      if (allowFallback) {
        options.onSettled?.();
        cancel();
        return;
      }
    }
    attempts += 1;
    if (attempts <= maxFrames) {
      rafId = requestAnimationFrame(tick);
    } else {
      options.onSettled?.();
      cancel();
    }
  };

  rafId = requestAnimationFrame(tick);
  return cancel;
}

export function focusTopmostWorkspaceItem(root: ParentNode | null): boolean {
  if (!root) return false;
  const primary = visibleKeyboardElements(root, '[data-keyboard-primary]')[0] ?? root;
  const firstItem = activeKeyboardItems(primary)[0] ?? activeKeyboardItems(root)[0];
  if (firstItem) return focusKeyboardElement(firstItem);
  const fallback = visibleKeyboardElements(primary, '[data-keyboard-fallback]')[0]
    ?? visibleKeyboardElements(primary, 'h1, h2, button, a[href]')[0]
    ?? (primary instanceof HTMLElement ? primary : null);
  return focusKeyboardElement(fallback);
}

export function activeKeyboardItems(root: ParentNode) {
  return visibleKeyboardElements(root, item);
}

export function rememberKeyboardFocus(route: string, root: ParentNode, element: HTMLElement) {
  const items = activeKeyboardItems(root);
  const index = items.indexOf(element);
  if (index !== -1) positions.set(route, { index, key: element.dataset.keyboardItem ?? '' });
}

export function focusPrimaryWorkspace(
  route = workspaceFocusRoute(),
  fromWithinDialog = false,
  preferPrioritySection = false,
): boolean {
  const overlay = openKeyboardOverlay();
  if (overlay && (!fromWithinDialog || !overlay.hasAttribute('data-keyboard-primary-overlay'))) return false;
  const main = document.getElementById('workspace-main');
  const currentQuickPanel = document.activeElement?.closest<HTMLElement>('#today-agenda');
  const region = overlay ?? currentQuickPanel ?? main;
  if (!region) return false;
  const primary = visibleKeyboardElements(region, '[data-keyboard-primary]')[0] ?? region;
  const primaryItems = activeKeyboardItems(primary);
  const items = primaryItems.length || primary.hasAttribute('data-keyboard-canvas') ? primaryItems : activeKeyboardItems(region);
  const prioritySection = visibleKeyboardElements(primary, '[data-keyboard-priority-list]')[0];
  const priorityItems = prioritySection ? activeKeyboardItems(prioritySection) : [];
  if (preferPrioritySection && priorityItems.length > 0) {
    if (!prioritySection.contains(document.activeElement)) {
      return focusKeyboardElement(priorityItems[0]);
    }
    const nextListItem = items.find(element => !prioritySection.contains(element));
    if (nextListItem) {
      return focusKeyboardElement(nextListItem);
    }
  }
  const position = positions.get(route);
  const last = position && items.find(element => element.dataset.keyboardItem === position.key);
  const nearest = position ? items[Math.min(position.index, items.length - 1)] : items[0];
  const fallback = visibleKeyboardElements(primary, '[data-keyboard-fallback]')[0]
    ?? visibleKeyboardElements(region, '[data-keyboard-fallback]')[0];
  return focusKeyboardElement(last || (primary.hasAttribute('data-keyboard-canvas') ? primary : nearest) || fallback ||
    visibleKeyboardElements(primary, 'h1, h2, button, a[href]')[0] || primary);
}

export function openWorkspaceAction(navigate: (href: string) => void, action: string) {
  const params = new URLSearchParams(window.location.pathname === '/' ? window.location.search : '');
  params.set('keyboardAction', action);
  navigate(`/?${params}`);
}

function isElementNode(el: unknown): el is HTMLElement {
  if (!el || typeof el !== 'object') return false;
  return typeof HTMLElement !== 'undefined' ? el instanceof HTMLElement : 'tagName' in el;
}

export function isOrphanedKeyboardFocus(active: Element | null, doc: Document = document): boolean {
  if (!active || active === doc.body || active === doc.documentElement) return true;
  if (!isElementNode(active) || !(active as any).isConnected) return true;
  if (active.matches?.(':disabled') || active.getAttribute?.('aria-disabled') === 'true') return true;
  if (active.closest?.('[inert], [hidden], [aria-hidden="true"]')) return true;
  return false;
}

export function isTrappedKeyboardFocus(
  active: Element | null,
  workspaceRoot: HTMLElement | null,
  doc: Document = (typeof document !== 'undefined' ? document : null as any),
): boolean {
  if (!active || !isElementNode(active)) return false;
  if (workspaceRoot && active === workspaceRoot) return false;
  if (doc && (active === doc.body || active === doc.documentElement)) return true;
  return Boolean(
    active.tagName === 'INPUT' ||
    active.tagName === 'TEXTAREA' ||
    active.tagName === 'SELECT' ||
    (active as any).isContentEditable ||
    active.closest?.(
      '[contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"], [role="combobox"], [role="slider"], [role="tab"], [role="tablist"], [data-keyboard-tabs], [role="radiogroup"], button, a[href], select, summary, [tabindex]',
    ),
  );
}

export function focusWorkspaceShell(): HTMLElement | null {
  const immersion = document.querySelector<HTMLElement>('[data-break-immersive-overlay]');
  const target = immersion && !immersion.closest('[data-state="closed"], [hidden], [inert], [aria-hidden="true"]')
    ? immersion
    : document.getElementById('workspace-main');
  target?.focus({ preventScroll: true });
  return target;
}
