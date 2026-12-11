import type * as React from 'react';
import { REMAPPABLE_SHORTCUTS, shortcutBinding } from '@/hooks/useKeyboardShortcuts';
import { bindingsConflict, shortcutScopesOverlap } from '@/utils/keyboardPolicy';

export interface ShortcutConflict {
  id: string;
  label: string;
}

export function captureKeyCombo(event: React.KeyboardEvent | KeyboardEvent): string | null {
  const isComposing = 'nativeEvent' in event ? event.nativeEvent.isComposing : event.isComposing;
  if (
    isComposing ||
    event.repeat ||
    event.getModifierState('AltGraph') ||
    event.key === 'Tab' ||
    event.key === 'Escape' ||
    ['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)
  ) {
    return null;
  }
  const key = event.code === 'Space' ? 'Space' : event.key.length === 1 ? event.key.toUpperCase() : event.key;
  return [
    event.ctrlKey && 'Ctrl',
    event.altKey && 'Alt',
    event.metaKey && 'Meta',
    event.shiftKey && 'Shift',
    key,
  ]
    .filter(Boolean)
    .join('+');
}

export function getDefaultShortcutBinding(id: string): string {
  return REMAPPABLE_SHORTCUTS.find(item => item.id === id)?.key ?? '';
}

export function isShortcutModified(id: string, bindings: Record<string, string>): boolean {
  return shortcutBinding(bindings, id) !== getDefaultShortcutBinding(id);
}

export function hasCustomShortcuts(bindings: Record<string, string>): boolean {
  return REMAPPABLE_SHORTCUTS.some(item => isShortcutModified(item.id, bindings));
}

export function findShortcutConflict(
  id: string,
  candidateBinding: string,
  bindings: Record<string, string>,
): ShortcutConflict | null {
  if (!candidateBinding) return null;
  const match = REMAPPABLE_SHORTCUTS.find(
    item =>
      item.id !== id &&
      shortcutScopesOverlap(item.id, id) &&
      bindingsConflict(candidateBinding, shortcutBinding(bindings, item.id)),
  );
  return match ? { id: match.id, label: match.label } : null;
}

export function resetSingleShortcutBinding(
  id: string,
  bindings: Record<string, string>,
): { ok: true; nextBindings: Record<string, string>; value: string } | { ok: false; conflict: ShortcutConflict; defaultValue: string } {
  const defaultValue = getDefaultShortcutBinding(id);
  const conflict = findShortcutConflict(id, defaultValue, bindings);
  if (conflict) {
    return { ok: false, conflict, defaultValue };
  }
  return {
    ok: true,
    value: defaultValue,
    nextBindings: {
      ...bindings,
      [id]: defaultValue,
    },
  };
}
