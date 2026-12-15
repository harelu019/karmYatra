import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultJournalMethod } from '../src/utils/journalMethods';
import {
  appendJournalSnapshot,
  countAnsweredPrompts,
  countJournalWords,
  createJournalUndoHistory,
  evaluateClearGuard,
  hasMeaningfulJournalData,
  pushJournalUndoState,
  reflectionHasMeaningfulContent,
  stepJournalRedo,
  stepJournalUndo,
  summarizeJournalSnapshot,
  type JournalRevisionState,
} from '../src/lib/journalSafety';

const makeState = (answers: string[], rating = 0): JournalRevisionState => ({
  content: { method: defaultJournalMethod, answers },
  rating,
});

test('word and prompt counters measure real text and ignore whitespace', () => {
  assert.equal(countJournalWords({ answers: ['   ', 'Focus was   sharp today', 'Stay steady'] }), 6);
  assert.equal(countAnsweredPrompts({ answers: ['   ', 'Done', '\n'] }), 1);
  assert.equal(hasMeaningfulJournalData({ answers: ['  ', ''] }, 0), false);
  assert.equal(hasMeaningfulJournalData({ answers: ['  ', ''] }, 3), true);
  assert.equal(reflectionHasMeaningfulContent({ good: '', wrong: '', improve: '', rating: 0 }), false);
  assert.equal(reflectionHasMeaningfulContent({ good: 'Completed sprint', wrong: '', improve: '' }), true);
});

test('pushJournalUndoState coalesces rapid typing in one prompt but preserves big deletions as a discrete step', () => {
  let history = createJournalUndoHistory();
  const s0 = makeState(['H', '', '']);
  const s1 = makeState(['He', '', '']);
  const s2 = makeState(['Hello world today!', '', '']);
  const s3 = makeState(['', '', '']); // large wipe via select-all + backspace

  history = pushJournalUndoState(history, s0, s1, 1000);
  history = pushJournalUndoState(history, s1, s2, 1300); // within 1200ms in same prompt -> coalesces
  assert.equal(history.past.length, 1);

  history = pushJournalUndoState(history, s2, s3, 1500); // full wipe -> MUST record separate undo step
  assert.equal(history.past.length, 2);

  const reverted = stepJournalUndo(history, s3);
  assert.ok(reverted);
  assert.equal(reverted.state.content.answers[0], 'Hello world today!');

  const redone = stepJournalRedo(reverted.history, reverted.state);
  assert.ok(redone);
  assert.equal(redone.state.content.answers[0], '');
});

test('evaluateClearGuard holds destructive autosave wipe unless explicitly confirmed', () => {
  const held = evaluateClearGuard({
    nextContent: { method: defaultJournalMethod, answers: ['', '', ''] },
    nextRating: 0,
    hadSavedNonEmptyBaseline: true,
    clearConfirmed: false,
  });
  assert.equal(held.isClearedFromNonEmpty, true);
  assert.equal(held.shouldHoldAutoSave, true);

  const confirmed = evaluateClearGuard({
    nextContent: { method: defaultJournalMethod, answers: ['', '', ''] },
    nextRating: 0,
    hadSavedNonEmptyBaseline: true,
    clearConfirmed: true,
  });
  assert.equal(confirmed.shouldHoldAutoSave, false);

  const partial = evaluateClearGuard({
    nextContent: { method: defaultJournalMethod, answers: ['Still here', '', ''] },
    nextRating: 0,
    hadSavedNonEmptyBaseline: true,
    clearConfirmed: false,
  });
  assert.equal(partial.shouldHoldAutoSave, false);
});

test('appendJournalSnapshot deduplicates identical heads, respects capacity cap, and summarizes cleanly', () => {
  let snaps = appendJournalSnapshot([], {
    content: { method: defaultJournalMethod, answers: ['First reflection line', '', ''] },
    rating: 4,
    reason: 'autosave',
    id: 's1',
    savedAt: '2026-12-14T18:00:00.000Z',
  }, 3);
  assert.equal(snaps.length, 1);

  // Identical payload should not append duplicate head
  snaps = appendJournalSnapshot(snaps, {
    content: { method: defaultJournalMethod, answers: ['First reflection line', '', ''] },
    rating: 4,
    reason: 'autosave',
    id: 's1b',
    savedAt: '2026-12-14T18:01:00.000Z',
  }, 3);
  assert.equal(snaps.length, 1);

  for (let i = 2; i <= 5; i += 1) {
    snaps = appendJournalSnapshot(snaps, {
      content: { method: defaultJournalMethod, answers: [`Revision ${i}`, '', ''] },
      rating: 4,
      reason: 'before-clear',
      id: `s${i}`,
      savedAt: `2026-12-14T18:0${i}:00.000Z`,
    }, 3);
  }
  assert.equal(snaps.length, 3);
  assert.equal(snaps[0].id, 's5');

  const summary = summarizeJournalSnapshot(snaps[0]);
  assert.match(summary, /Revision 5/);
  assert.match(summary, /4\/5★/);
});
