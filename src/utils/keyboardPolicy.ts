export const KEYBOARD_LAYOUT_VERSION = '5';
export const splitBinding = (binding: string) => binding.trim().split(/\s+then\s+/i);
export const WORKSPACE_ACTION_EVENT = 'karmyatra:workspace-keyboard-action';
export type WorkspaceAction = 'start-day' | 'close-day' | 'challenges';

const v1LegacyDefaults: Record<string, string> = {
  quickAdd: 'Q', 'focus:queue': 'T', 'sidebar:collapse': '[', 'sidebar:expand': ']',
  'nav:b': 'G then b', 'nav:g': 'G then g', 'nav:c': 'G then c', 'nav:n': 'G then n',
  'nav:o': 'G then o', 'nav:f': 'G then f', 'nav:l': 'G then l',
};
const v2LegacyDefaults: Record<string, string> = {
  inspiration: 'Shift+I',
  'tab:previous': 'Alt+PageUp',
  'tab:next': 'Alt+PageDown',
};
const v3LegacyDefaults: Record<string, string> = {
  'schedule:week': 'W',
};
// Before v5, Schedule and Daily blocks had separate day-navigation shortcuts.
const v4LegacyDefaults: Record<string, string> = {
  'day:today': 'ArrowLeft',
  'day:tomorrow': 'ArrowRight',
  'schedule:previousDay': 'ArrowLeft',
  'schedule:nextDay': 'ArrowRight',
};
const renamedInV5: Record<string, string> = {
  'schedule:previousDay': 'day:previous',
  'schedule:nextDay': 'day:next',
  'day:tomorrow': 'day:next',
  'schedule:today': 'day:today',
};
export function migrateKeyboardBindings(defaults: Record<string, string>, saved: Record<string, unknown>) {
  const next: Record<string, string> = { ...defaults, __version: KEYBOARD_LAYOUT_VERSION };
  const fromV1 = !saved.__version || saved.__version === '1';
  const fromOlderVersion = saved.__version !== KEYBOARD_LAYOUT_VERSION;
  for (const [id, binding] of Object.entries(saved)) {
    if (id === '__version' || typeof binding !== 'string' || binding.length > 80) continue;
    const target = renamedInV5[id] ?? id;
    if (!Object.prototype.hasOwnProperty.call(defaults, target)) continue;
    const lower = binding.toLowerCase();
    if (fromV1 && v1LegacyDefaults[id]?.toLowerCase() === lower) continue;
    if (fromOlderVersion && v2LegacyDefaults[id]?.toLowerCase() === lower) continue;
    if (fromOlderVersion && v3LegacyDefaults[id]?.toLowerCase() === lower) continue;
    if (fromOlderVersion && v4LegacyDefaults[id]?.toLowerCase() === lower) continue;
    // The old Schedule and Daily blocks actions could both have custom Today keys.
    // Prefer Daily blocks' explicit `day:today` binding when both were saved.
    if (id === 'schedule:today' && typeof saved['day:today'] === 'string' &&
        saved['day:today'].toLowerCase() !== v4LegacyDefaults['day:today'].toLowerCase()) continue;
    next[target] = binding;
  }
  if (fromOlderVersion && next['nav:,'] === defaults['nav:,'] &&
      typeof saved['nav:s'] === 'string' && saved['nav:s'].length <= 80 && saved['nav:s'].toLowerCase() !== 'g then s') {
    next['nav:,'] = saved['nav:s'];
  }
  if (typeof saved['nav:list'] === 'string' && saved['nav:list'].trim().toLowerCase() === 'g then l' && defaults['nav:list']) {
    next['nav:list'] = defaults['nav:list'];
  }
  const overrides = Object.keys(defaults).filter(id => id !== '__version' && next[id] !== defaults[id] && next[id]);
  for (const [id, binding] of Object.entries(defaults)) {
    if (id === '__version' || next[id] !== binding) continue;
    if (overrides.some(other => shortcutScopesOverlap(id, other) && bindingsConflict(binding, next[other]))) next[id] = '';
  }
  return next;
}

export function shortcutPermitted(binding: string, characterShortcuts: boolean) {
  if (!binding) return false;
  const first = splitBinding(binding)[0];
  return characterShortcuts || first.length !== 1;
}

export function parseShortcutChord(chord: string) {
  const normalized = chord.trim().toLowerCase();
  const parts = (normalized.endsWith('+') ? normalized.slice(0, -1) : normalized)
    .split('+').map(part => part.trim()).filter(Boolean);
  const key = normalized.endsWith('+') ? '+' : parts.pop() ?? '';
  return { key, modifiers: parts };
}

function variants(chord: string): string[] {
  const { key, modifiers } = parseShortcutChord(chord);
  const shared = modifiers.filter(mod => mod !== 'mod' && (mod !== 'shift' || !/[?!@#$%^&*()_+{}|:"<>~]/.test(key)));
  const expanded = modifiers.includes('mod') ? [[...shared, 'ctrl'], [...shared, 'meta']] : [shared];
  return expanded.map(value => [...value.sort(), key].join('+'));
}

export function shortcutScope(id: string): string {
  if (id === 'nav:list') return 'workspace';
  if (id === 'tasks:filter') return 'workspace';
  if (id === 'view:new') return 'create';
  if (id === 'view:search') return 'view-search';
  const scope = id.split(':')[0];
  return ['focus', 'tasks', 'schedule', 'day', 'archive', 'analysis', 'list'].includes(scope) && id.includes(':') ? scope : 'workspace';
}

export function shortcutScopesOverlap(a: string, b: string) {
  const first = shortcutScope(a), second = shortcutScope(b);
  if (first === second || first === 'workspace' || second === 'workspace') return true;
  if ((a === 'list:delete' && second === 'schedule') || (b === 'list:delete' && first === 'schedule')) return true;
  if (first === 'create' || second === 'create') {
    const other = first === 'create' ? second : first;
    return other !== 'schedule';
  }
  if (first === 'view-search' || second === 'view-search') {
    const other = first === 'view-search' ? second : first;
    return other !== 'tasks' && other !== 'archive';
  }
  return (first === 'list' && !['schedule', 'focus'].includes(second)) || (second === 'list' && !['schedule', 'focus'].includes(first));
}
export function bindingsConflict(first: string, second: string) {
  if (!first || !second) return false;
  const a = splitBinding(first);
  const b = splitBinding(second);
  const matches = (i: number) => variants(a[i]).some(key => variants(b[i]).includes(key));
  return matches(0) && (a.length === 1 || b.length === 1 || matches(1));
}

export function nextWorkspaceTab(count: number, focused: number, selected: number, direction: number): number | undefined {
  if (count < 1 || !direction) return undefined;
  const origin = focused >= 0 ? focused : selected;
  if (origin < 0) return direction < 0 ? count - 1 : 0;
  return (origin + (direction < 0 ? -1 : 1) + count) % count;
}
