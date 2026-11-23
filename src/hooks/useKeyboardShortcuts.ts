import * as React from 'react';

/**
 * Sequential "go to" navigation shortcuts, Gmail/Linear/Superhuman-style:
 * press "g" then the letter below to jump straight to that tab.
 * This is the single source of truth — both the global listener and the
 * shortcuts help modal read from this list.
 */
export interface NavShortcut {
  key: string;
  href: string;
  label: string;
}

export const NAV_SHORTCUTS: NavShortcut[] = [
  { key: 't', href: '/', label: 'Today' },
  { key: 'b', href: '/boards', label: 'Matrix' },
  { key: ',', href: '/settings', label: 'Settings' },
  { key: 'h', href: '/habit-tracker', label: 'Habits' },
  { key: 'k', href: '/tasks', label: 'Tasks' },
  { key: 'g', href: '/goals', label: 'Goals' },
  { key: 'l', href: '/goals?tab=calendar', label: 'Goals · Calendar' },
  { key: 'p', href: '/promises', label: 'Promises' },
  { key: 'r', href: '/habit-tracker', label: 'Tracker' },
  { key: 'n', href: '/analysis', label: 'Analysis' },
  { key: 'c', href: '/accomplishments', label: 'Archive' },
  { key: 'f', href: '/flashback', label: 'Flashback' },
  { key: 'y', href: '/trophies', label: 'Trophies' },
  { key: 's', href: '/settings', label: 'Settings' },
  { key: 'o', href: '/focus', label: 'Focus' },
];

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
    el.closest?.('[contenteditable="true"]') != null
  );
}

export function canHandleFocusShortcut(event: Pick<KeyboardEvent, 'target' | 'code' | 'defaultPrevented' | 'repeat' | 'isComposing'>, immersive: boolean): boolean {
  if (event.defaultPrevented || event.repeat || event.isComposing || isTypingTarget(event.target)) return false;
  const target = event.target as HTMLElement | null;
  const owner = target?.closest?.('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]');
  if (immersive ? !owner?.hasAttribute('data-break-immersive-overlay') : Boolean(owner)) return false;
  return event.code !== 'Space' || !target?.closest?.('button, a, select, summary, [role="button"], [role="checkbox"], [role="switch"], [role="radio"], [role="tab"]');
}

/**
 * Best-effort "does this device have a real keyboard" heuristic, used only to
 * decide whether to *surface* shortcut affordances (hints, the help button).
 * The shortcuts themselves always work — a touch-only device simply never
 * fires the keydown events that drive them, so no gating is needed there.
 */
export function useHasKeyboard(): boolean {
  const [hasKeyboard, setHasKeyboard] = React.useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  });

  React.useEffect(() => {
    const mql = window.matchMedia('(hover: hover) and (pointer: fine)');
    const onChange = () => setHasKeyboard(mql.matches);
    mql.addEventListener('change', onChange);

    // Covers tablets with a paired Bluetooth keyboard: confirm as soon as a
    // real keystroke is seen, even if the pointer heuristic says otherwise.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.length === 1 || e.key === '?') setHasKeyboard(true);
    };
    window.addEventListener('keydown', onKeyDown, { once: true });

    return () => {
      mql.removeEventListener('change', onChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return hasKeyboard;
}

export const OPEN_SHORTCUTS_EVENT = 'lumina:open-shortcuts';

/** Action catalog shared by the settings remapper and global dispatcher. */
export const REMAPPABLE_SHORTCUTS = [
  { id: 'focus', label: 'Open Focus workspace', key: 'Shift+F' },
  { id: 'quickAdd', label: 'Add a task', key: 'Q' },
  { id: 'pomodoro', label: 'Start Pomodoro focus', key: 'Alt+1' },
  { id: 'flow', label: 'Start Flow focus', key: 'Alt+3' },
  { id: 'task:undo', label: 'Undo task action', key: 'Mod+Z' },
  { id: 'task:redo', label: 'Redo task action', key: 'Mod+Shift+Z' },
  { id: 'help', label: 'Show keyboard shortcuts', key: '?' },
  { id: 'commandPalette', label: 'Open command palette', key: 'Mod+K' },
  ...NAV_SHORTCUTS.map((s) => ({ id: `nav:${s.key}`, label: `Go to ${s.label}`, key: `G then ${s.key}` })),
  { id: 'focus:toggle', label: 'Start or pause timer', key: 'Space' },
  { id: 'focus:skip', label: 'Skip timer phase', key: 'S' },
  { id: 'focus:end', label: 'End focus early', key: 'E' },
  { id: 'focus:mode', label: 'Cycle focus mode', key: 'M' },
  { id: 'focus:zen', label: 'Toggle focus display', key: 'Z' },
  { id: 'focus:queue', label: 'Open focus tasks queue', key: 'T' },
  { id: 'focus:prevTask', label: 'Previous queue task', key: '[' },
  { id: 'focus:nextTask', label: 'Next queue task', key: ']' },
  { id: 'focus:markDone', label: 'Mark focus task done', key: 'D' },
  { id: 'tasks:search', label: 'Focus Tasks search', key: '/' },
  { id: 'tasks:filter', label: 'Toggle Tasks filters', key: 'F' },
  { id: 'schedule:previous', label: 'Schedule previous range', key: 'P' },
  { id: 'schedule:next', label: 'Schedule next range', key: 'N' },
  { id: 'schedule:previousDay', label: 'Schedule previous day', key: 'ArrowLeft' },
  { id: 'schedule:nextDay', label: 'Schedule next day', key: 'ArrowRight' },
  { id: 'schedule:today', label: 'Schedule today', key: 'T' },
  { id: 'schedule:now', label: 'Schedule scroll to now', key: 'J' },
  { id: 'schedule:newEvent', label: 'Schedule new event', key: 'C' },
  { id: 'schedule:day', label: 'Schedule day view', key: 'D' },
  { id: 'schedule:week', label: 'Schedule week view', key: 'W' },
  { id: 'schedule:month', label: 'Schedule month view', key: 'M' },
  { id: 'day:today', label: 'Daily blocks: Today', key: 'ArrowLeft' },
  { id: 'day:tomorrow', label: 'Daily blocks: Tomorrow', key: 'ArrowRight' },
  { id: 'sidebar:collapse', label: 'Collapse sidebar', key: '[' },
  { id: 'sidebar:expand', label: 'Expand sidebar', key: ']' },
] as const;

export function shortcutMatches(event: KeyboardEvent, binding: string): boolean {
  const parts = binding.toLowerCase().split('+').map((part) => part.trim());
  const key = parts.pop() || '';
  const eventKey = event.code === 'Space' ? 'space' : event.key.toLowerCase();
  const mod = parts.includes('mod');
  const shiftedSymbol = ['?', '!', '@', '#', '$', '%', '^', '&', '*', '(', ')', '_', '+', '{', '}', '|', ':', '"', '<', '>', '~'].includes(key);
  return key === eventKey &&
    (mod ? (event.ctrlKey || event.metaKey) : parts.includes('ctrl') === event.ctrlKey && parts.includes('meta') === event.metaKey) &&
    parts.includes('alt') === event.altKey && (shiftedSymbol && !parts.includes('shift') ? true : parts.includes('shift') === event.shiftKey);
}

export function shortcutBinding(bindings: Record<string, string>, id: string): string {
  return bindings[id] || REMAPPABLE_SHORTCUTS.find((item) => item.id === id)?.key || '';
}
