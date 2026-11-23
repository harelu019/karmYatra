import assert from 'node:assert/strict';
import test from 'node:test';
import { REMAPPABLE_SHORTCUTS } from '../src/hooks/useKeyboardShortcuts';
import {
  PRACTICE_SHORTCUT_CATALOG,
  PRACTICE_TRACKS,
  evaluatePracticeKeystroke,
  getGuidedStepsForTrack,
  getPracticeMeta,
} from '../src/utils/shortcutPractice';
import {
  findShortcutConflict,
  isShortcutModified,
  resetSingleShortcutBinding,
} from '../src/utils/shortcutCapture';

const defaults = Object.fromEntries(REMAPPABLE_SHORTCUTS.map(item => [item.id, item.key]));

test('every remappable shortcut has explicit practice metadata and guided tracks are non-empty', () => {
  for (const item of REMAPPABLE_SHORTCUTS) {
    const entry = PRACTICE_SHORTCUT_CATALOG[item.id];
    assert.ok(entry, `Missing PRACTICE_SHORTCUT_CATALOG entry for ${item.id}`);
    assert.ok(entry.prompt.length > 0, `Empty prompt for ${item.id}`);
    assert.ok(entry.outcome.length > 0, `Empty outcome for ${item.id}`);
  }

  for (const track of PRACTICE_TRACKS) {
    const steps = getGuidedStepsForTrack(track.id);
    assert.ok(steps.length >= 6, `Expected at least 6 guided steps for ${track.id}`);
  }

  assert.equal(getPracticeMeta('unknown:custom').track, 'navigation');
});

test('practice keystroke evaluator handles single keys, modifier combos, chords, and character-shortcut toggle', () => {
  const spaceEvent = { key: ' ', code: 'Space', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false } as KeyboardEvent;
  assert.equal(evaluatePracticeKeystroke(spaceEvent, 'Space', '', true).status, 'matched');

  const altUpEvent = { key: 'ArrowUp', code: 'ArrowUp', ctrlKey: false, altKey: true, metaKey: false, shiftKey: false } as KeyboardEvent;
  assert.equal(evaluatePracticeKeystroke(altUpEvent, 'Alt+ArrowUp', '', true).status, 'matched');
  assert.equal(evaluatePracticeKeystroke(altUpEvent, 'Alt+ArrowUp', '', false).status, 'matched');

  const ctrlKEvent = { key: 'k', code: 'KeyK', ctrlKey: true, altKey: false, metaKey: false, shiftKey: false } as KeyboardEvent;
  assert.equal(evaluatePracticeKeystroke(ctrlKEvent, 'Mod+K', '', false).status, 'matched');

  // Chord sequence: G then T
  const gEvent = { key: 'g', code: 'KeyG', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false } as KeyboardEvent;
  const tEvent = { key: 't', code: 'KeyT', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false } as KeyboardEvent;
  const xEvent = { key: 'x', code: 'KeyX', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false } as KeyboardEvent;

  assert.deepEqual(evaluatePracticeKeystroke(gEvent, 'G then t', '', true), { status: 'armed', armedKey: 'G' });
  assert.equal(evaluatePracticeKeystroke(tEvent, 'G then t', 'G', true).status, 'matched');
  assert.equal(evaluatePracticeKeystroke(xEvent, 'G then t', 'G', true).status, 'wrong-second-key');
  assert.deepEqual(evaluatePracticeKeystroke(gEvent, 'G then t', 'G', true), { status: 'armed', armedKey: 'G' });

  // Single-character shortcuts blocked when character shortcuts are disabled
  assert.equal(evaluatePracticeKeystroke(gEvent, 'G then t', '', false).status, 'ignored');
});

test('single-binding reset detects scope conflicts and restores non-conflicting defaults', () => {
  const custom = { ...defaults, quickAdd: 'Ctrl+Alt+N' };
  assert.equal(isShortcutModified('quickAdd', custom), true);
  assert.equal(isShortcutModified('focus', custom), false);

  const okReset = resetSingleShortcutBinding('quickAdd', custom);
  assert.equal(okReset.ok, true);
  if (okReset.ok) {
    assert.equal(okReset.value, 'Alt+Q');
    assert.equal(okReset.nextBindings.quickAdd, 'Alt+Q');
  }

  // Simulate another global action claiming Alt+Q
  const blocked = { ...defaults, quickAdd: 'Alt+Shift+Q', focus: 'Alt+Q' };
  const conflict = findShortcutConflict('quickAdd', 'Alt+Q', blocked);
  assert.equal(conflict?.id, 'focus');

  const blockedReset = resetSingleShortcutBinding('quickAdd', blocked);
  assert.equal(blockedReset.ok, false);
  if (!blockedReset.ok) {
    assert.equal(blockedReset.conflict.id, 'focus');
  }
});
