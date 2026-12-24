import * as React from 'react';
import { parseShortcutChord, shortcutPermitted } from '@/utils/keyboardPolicy';
export { shortcutPermitted } from '@/utils/keyboardPolicy';

/**
 * Sequential "go to" navigation shortcuts, Gmail/Linear/Superhuman-style:
 * press "g" then the letter below to jump straight to that tab.
 * This is the single source of truth — both the global listener and the
 * shortcuts help modal read from this list.
 */
export interface NavShortcut {
  key: string;
  href: string;
  chord?: string;
  label: string;
}

export const NAV_SHORTCUTS: NavShortcut[] = [
  { key: 't', href: '/', label: 'Today' },
  { key: 'k', href: '/tasks', label: 'Tasks' },
  { key: 'calendar', chord: 'S', href: '/schedule', label: 'Schedule' },
  { key: 'blocks', chord: 'B', href: '/daily-blocks', label: 'Daily Blocks' },
  { key: 'o', chord: 'F', href: '/focus', label: 'Focus' },
  { key: 'g', href: '/goals', label: 'Goals' },
  { key: 'l', chord: 'O', href: '/goals?tab=calendar', label: 'Goals calendar' },
  { key: 'p', href: '/promises', label: 'Promises' },
  { key: 'h', href: '/habit-tracker', label: 'Habit Tracker' },
  { key: 'n', chord: 'A', href: '/analysis', label: 'Analysis' },
  { key: 'c', chord: 'R', href: '/accomplishments', label: 'Archive' },
  { key: 'f', chord: 'V', href: '/flashback', label: 'Flashback' },
  { key: 'y', href: '/trophies', label: 'Trophies' },
  { key: 'b', chord: 'M', href: '/boards', label: 'Task Matrix' },
  { key: 'goal-calendar', chord: 'W', href: '/goal-calendar', label: 'Goal Calendar' },
  { key: ',', href: '/settings', label: 'Settings' },
];

export function openKeyboardHelp(opener?: HTMLElement) {
  window.dispatchEvent(new CustomEvent(OPEN_SHORTCUTS_EVENT, { detail: opener }));
}

export function openKeyboardOverlay(): Element | null {
  return Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], [data-keyboard-overlay]'))
    .reverse()
    .find((element) => {
      if (element.hasAttribute('data-hover-preview')) return false;
      if (element.getAttribute('data-state') === 'closed') return false;
      if (element.closest('[data-state="closed"], [hidden], [inert], [aria-hidden="true"]')) return false;
      if (element.getClientRects().length === 0) return false;
      const style = window.getComputedStyle(element);
      return style.visibility !== 'hidden' && style.display !== 'none' && style.pointerEvents !== 'none';
    }) ?? null;
}


/** Sequence prefix key and how long (ms) it stays "armed" waiting for the next key. */
export const SEQUENCE_KEY = 'g';
export const SEQUENCE_TIMEOUT_MS = 900;

/** True if the event target is a place where typing should never be hijacked. */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    el.isContentEditable === true ||
    el.closest?.('[contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"], [role="combobox"]') != null
  );
}

export function canHandleFocusShortcut(event: Pick<KeyboardEvent, 'target' | 'code' | 'defaultPrevented' | 'repeat' | 'isComposing'> & { getModifierState?: (key: string) => boolean }, immersive: boolean): boolean {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.getModifierState?.('AltGraph') || isTypingTarget(event.target) ||
      (event.target as HTMLElement | null)?.closest?.('[data-keyboard-recorder]')) return false;
  const target = event.target as HTMLElement | null;
  const owner = target?.closest?.('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]');
  if (immersive ? !owner?.hasAttribute('data-break-immersive-overlay') : Boolean(owner)) return false;
  if (event.code !== 'Space') return true;
  if (target?.closest?.('[data-focus-view-tabs] button[aria-pressed="true"]')) return true;
  return !target?.closest?.('button, a, select, summary, [role="button"], [role="checkbox"], [role="switch"], [role="radio"], [role="tab"]');
}

/**
 * Best-effort "does this device have a real keyboard" heuristic, used only to
 * decide whether to *surface* shortcut affordances (hints, the help button).
 * The shortcuts themselves always work — a touch-only device simply never
 * fires the keydown events that drive them, so no gating is needed there.
 */
let observedKeyboard = false;
const keyboardSubscribers = new Set<() => void>();
const desktopPointer = () => window.matchMedia('(hover: hover) and (pointer: fine)');
function observeKeyboard(event: KeyboardEvent) {
  if (observedKeyboard || !event.isTrusted || event.isComposing ||
      (isTypingTarget(event.target) && !event.ctrlKey && !event.metaKey && event.key !== 'Tab')) return;
  if (!['Tab', 'Escape', 'Enter'].includes(event.key) && !event.key.startsWith('Arrow') &&
      !event.ctrlKey && !event.metaKey && !event.altKey && event.key.length !== 1) return;
  observedKeyboard = true;
  keyboardSubscribers.forEach(update => update());
}
function subscribeKeyboard(update: () => void) {
  const media = desktopPointer();
  keyboardSubscribers.add(update);
  window.addEventListener('keydown', observeKeyboard, true);
  media.addEventListener('change', update);
  return () => {
    keyboardSubscribers.delete(update);
    if (!keyboardSubscribers.size) window.removeEventListener('keydown', observeKeyboard, true);
    media.removeEventListener('change', update);
  };
}
export function useHasKeyboard(): boolean {
  return React.useSyncExternalStore(subscribeKeyboard, () => observedKeyboard || desktopPointer().matches, () => false);
}
export function useShortcutHints(settings: { enableShortcuts: boolean; showKeyboardHints: boolean }) {
  const hasKeyboard = useHasKeyboard();
  return settings.enableShortcuts && settings.showKeyboardHints && hasKeyboard;
}

export const OPEN_SHORTCUTS_EVENT = 'lumina:open-shortcuts';

/** Action catalog shared by the settings remapper and global dispatcher. */
export const REMAPPABLE_SHORTCUTS = [
  { id: 'focus', label: 'Open Focus workspace', key: 'Shift+F' },
  { id: 'inspiration', label: 'Open Break inspiration or toggle its Zen panel', key: '\\' },
  { id: 'quickAdd', label: 'Add a task', key: 'Alt+Q' },
  { id: 'pomodoro', label: 'Select Pomodoro', key: 'Alt+1' },
  { id: 'ultradian', label: 'Select Ultradian', key: 'Alt+2' },
  { id: 'flow', label: 'Select Flow', key: 'Alt+3' },
  { id: 'quickSchedule', label: 'Toggle Today’s quick schedule', key: 'Alt+J' },
  { id: 'tab:previous', label: 'Previous workspace or focused tab', key: '<' },
  { id: 'tab:next', label: 'Next workspace or focused tab', key: '>' },
  { id: 'task:undo', label: 'Undo task action', key: 'Mod+Z' },
  { id: 'task:redo', label: 'Redo task action', key: 'Mod+Shift+Z' },
  { id: 'help', label: 'Show keyboard shortcuts', key: '?' },
  { id: 'commandPalette', label: 'Open command palette', key: 'Mod+K' },
  ...NAV_SHORTCUTS.map((s) => ({ id: `nav:${s.key}`, label: `Go to ${s.label}`, key: `G then ${s.chord ?? s.key}` })),
  { id: 'nav:list', label: 'Go to & focus Today tasks list', key: 'W' },
  { id: 'nav:challenges', label: 'Open Today’s Challenges', key: 'G then C' },
  { id: 'nav:start-day', label: 'Open Start Day', key: 'G then D' },
  { id: 'nav:close-day', label: 'Open Day Closure', key: 'G then E' },
  { id: 'focus:toggle', label: 'Start or pause timer', key: 'Space' },
  { id: 'focus:skip', label: 'Skip timer phase', key: 'S' },
  { id: 'focus:end', label: 'End focus early', key: 'E' },
  { id: 'focus:mode', label: 'Cycle focus mode', key: 'M' },
  { id: 'focus:zen', label: 'Toggle Zen display', key: 'Z' },
  { id: 'focus:queue', label: 'Open focus tasks queue', key: 'Q' },
  { id: 'focus:saveQueue', label: 'Save focus tasks queue', key: 'Alt+S' },
  { id: 'focus:prevTask', label: 'Previous queue task', key: '[' },
  { id: 'focus:nextTask', label: 'Next queue task', key: ']' },
  { id: 'focus:markDone', label: 'Mark focus task done', key: 'D' },
  { id: 'focus:ambient', label: 'Open ambient sound options', key: 'A' },
  { id: 'focus:notes', label: 'Write session notes', key: 'Shift+N' },
  { id: 'focus:distraction', label: 'Park a distraction', key: 'Shift+D' },
  { id: 'list:previous', label: 'Move to previous item', key: 'ArrowUp' },
  { id: 'list:next', label: 'Move to next item', key: 'ArrowDown' },
  { id: 'list:complete', label: 'Toggle focused task', key: 'Space' },
  { id: 'list:selectPrevious', label: 'Select through previous task', key: 'Shift+ArrowUp' },
  { id: 'list:selectNext', label: 'Select through next task', key: 'Shift+ArrowDown' },
  { id: 'list:delete', label: 'Delete focused task, block or event', key: 'Backspace' },
  { id: 'list:actions', label: 'Open focused item actions', key: 'Shift+F10' },
  { id: 'list:startFocus', label: 'Start Focus on selected task', key: 'Alt+Enter' },
  { id: 'list:assignUntracked', label: 'Allocate untracked time to selected task', key: 'Alt+S' },
  { id: 'list:moveUp', label: 'Move item up', key: 'Alt+ArrowUp' },
  { id: 'list:moveDown', label: 'Move item down', key: 'Alt+ArrowDown' },
  { id: 'schedule:earlier', label: 'Move calendar item earlier', key: 'Alt+ArrowUp' },
  { id: 'schedule:later', label: 'Move calendar item later', key: 'Alt+ArrowDown' },
  { id: 'schedule:shorter', label: 'Shorten calendar item', key: 'Alt+Shift+ArrowUp' },
  { id: 'schedule:longer', label: 'Lengthen calendar item', key: 'Alt+Shift+ArrowDown' },
  { id: 'schedule:dayEarlier', label: 'Move calendar item one day earlier', key: 'Alt+ArrowLeft' },
  { id: 'schedule:dayLater', label: 'Move calendar item one day later', key: 'Alt+ArrowRight' },
  { id: 'analysis:digest', label: 'Save Analysis digest', key: 'Shift+E' },
  { id: 'archive:search', label: 'Focus Archive search', key: '/' },
  { id: 'tasks:search', label: 'Focus Tasks search', key: '/' },
  { id: 'view:search', label: 'Focus search on current tab', key: '/' },
  { id: 'tasks:filter', label: 'Open or focus tab filters', key: 'F' },
  { id: 'tasks:bulkEdit', label: 'Toggle bulk edit mode', key: 'B' },
  { id: 'view:clearFilters', label: 'Clear active tab filters', key: 'Alt+Backspace' },
  { id: 'view:new', label: 'Create new item on current tab', key: 'N' },
  { id: 'schedule:previous', label: 'Schedule previous range', key: 'P' },
  { id: 'schedule:next', label: 'Schedule next range', key: 'N' },
  { id: 'day:previous', label: 'Previous day (Schedule and Daily blocks)', key: 'ArrowLeft' },
  { id: 'day:next', label: 'Next day (Schedule and Daily blocks)', key: 'ArrowRight' },
  { id: 'day:today', label: 'Today (Schedule and Daily blocks)', key: 'T' },
  { id: 'schedule:now', label: 'Schedule scroll to now', key: 'J' },
  { id: 'schedule:add', label: 'Open Schedule Add menu', key: 'A' },
  { id: 'schedule:tasks', label: 'Toggle Day’s Tasks', key: 'Shift+T' },
  { id: 'schedule:plans', label: 'Toggle Reusable Plans', key: 'Shift+P' },
  { id: 'schedule:dock', label: 'Switch task / plan panel between row and column', key: 'Shift+L' },
  { id: 'schedule:newEvent', label: 'Schedule new event', key: 'C' },
  { id: 'schedule:day', label: 'Schedule day view', key: 'D' },
  { id: 'schedule:week', label: 'Schedule week view', key: 'Shift+W' },
  { id: 'schedule:month', label: 'Schedule month view', key: 'M' },
  { id: 'sidebar:collapse', label: 'Collapse sidebar', key: 'Alt+[' },
  { id: 'sidebar:expand', label: 'Expand sidebar', key: 'Alt+]' },
] as const;

export function shortcutMatches(event: KeyboardEvent, binding: string): boolean {
  const { key, modifiers: parts } = parseShortcutChord(binding);
  if (!key) return false;
  const eventKey = event.code === 'Space' ? 'space' : event.key.toLowerCase();
  const mod = parts.includes('mod');
  const shiftedSymbol = ['?', '!', '@', '#', '$', '%', '^', '&', '*', '(', ')', '_', '+', '{', '}', '|', ':', '"', '<', '>', '~'].includes(key);
  return key === eventKey &&
    (mod ? Boolean(event.ctrlKey) !== Boolean(event.metaKey) : parts.includes('ctrl') === Boolean(event.ctrlKey) && parts.includes('meta') === Boolean(event.metaKey)) &&
    parts.includes('alt') === Boolean(event.altKey) && (shiftedSymbol && !parts.includes('shift') ? true : parts.includes('shift') === Boolean(event.shiftKey));
}

export function shortcutBinding(bindings: Record<string, string>, id: string): string {
  const legacyId = id === 'nav:goal-calendar' ? 'nav:kaalchakra' : null;
  if (Object.prototype.hasOwnProperty.call(bindings, id)) return bindings[id];
  if (legacyId && Object.prototype.hasOwnProperty.call(bindings, legacyId)) return bindings[legacyId];
  return REMAPPABLE_SHORTCUTS.find((item) => item.id === id)?.key ?? '';
}

export function shortcutHint(settings: { enableShortcuts: boolean; enableCharacterShortcuts: boolean; keyboardBindings: Record<string, string> }, ...ids: string[]) {
  if (!settings.enableShortcuts) return '';
  return ids.map(id => shortcutBinding(settings.keyboardBindings, id))
    .filter(binding => shortcutPermitted(binding, settings.enableCharacterShortcuts)).join(' ');
}
