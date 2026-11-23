import { openKeyboardOverlay } from '@/hooks/useKeyboardShortcuts';

const item = '[data-keyboard-item]';
type Position = { key: string; index: number };
const positions = new Map<string, Position>();

export function workspaceFocusRoute() {
  return window.location.pathname;
}

export function visibleKeyboardElements(root: ParentNode, selector: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(element =>
    !element.closest('[inert], [hidden], [aria-hidden="true"], :disabled') && element.getClientRects().length > 0);
}

export function focusKeyboardElement(element: HTMLElement | undefined | null) {
  if (!element) return false;
  if (!element.matches('button, a[href], input, select, textarea, [tabindex]')) element.tabIndex = -1;
  element.focus();
  return document.activeElement === element;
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
