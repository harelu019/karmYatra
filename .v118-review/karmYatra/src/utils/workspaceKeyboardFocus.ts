import { openKeyboardOverlay } from '@/hooks/useKeyboardShortcuts';

const item = '[data-keyboard-item]';
type Position = { key: string; index: number };
const positions = new Map<string, Position>();

export const FOCUS_TODAY_TASKS_EVENT = 'karmyatra:focus-tasks-today';

let keyboardModalityActive = false;
let modalityListenersInstalled = false;
let pendingFocusTodayTasks = false;

export function installKeyboardModalityTracker() {
  if (modalityListenersInstalled || typeof window === 'undefined') return;
  modalityListenersInstalled = true;
  window.addEventListener('pointerdown', () => { keyboardModalityActive = false; }, true);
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

export function requestFocusTodayTasks() {
  pendingFocusTodayTasks = true;
}

export function hasPendingFocusTodayTasks() {
  return pendingFocusTodayTasks;
}

export function consumePendingFocusTodayTasks() {
  const active = pendingFocusTodayTasks;
  pendingFocusTodayTasks = false;
  return active;
}

export function workspaceFocusRoute() {
  return window.location.pathname;
}

export function visibleKeyboardElements(root: ParentNode, selector: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(element =>
    !element.closest('[inert], [hidden], [aria-hidden="true"], :disabled') && element.getClientRects().length > 0);
}

export function focusKeyboardElement(element: HTMLElement | undefined | null) {
  if (!element) return false;
  markKeyboardNavigation();
  if (!element.matches('button, a[href], input, select, textarea, [tabindex]')) element.tabIndex = -1;
  element.focus();
  return document.activeElement === element;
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
