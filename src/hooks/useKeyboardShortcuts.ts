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
  { key: 'h', href: '/habit-tracker', label: 'Habits' },
  { key: 'k', href: '/tasks', label: 'Tasks' },
  { key: 'g', href: '/goals', label: 'Goals' },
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
