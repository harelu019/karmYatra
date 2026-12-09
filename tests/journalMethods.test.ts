import { SETTINGS_REGISTRY, sanitizeSettings } from '../src/lib/settingsRegistry';
import {
  analyzeJournalMigration,
  areJournalMethodsEqual,
  journalPresets,
  legacyJournalMethod,
} from '../src/utils/journalMethods';
import assert from 'node:assert/strict';
import test from 'node:test';
import { journalForEntry, journalPatch, journalRatingOutOfFive, journalRatingScale, normalizeJournalMethod } from '../src/utils/journalMethods';
import { journalForReview, reviewJournalSource, restoreReviewDraft } from '../src/lib/dayClosureDraft';

test('a saved journal retains its prompts, colors, and rating scale after the default changes', () => {
  const custom = normalizeJournalMethod({ name: 'Study review', stars: 3, prompts: [
    { heading: 'What did I learn?', color: '#123456' },
    { heading: 'One next step', color: '#ffffff' },
  ] });
  const saved = journalPatch({ method: custom, answers: ['  Vectors  ', 'Try two problems'] }, 3);
  assert.equal(journalRatingScale(saved), 3);
  assert.equal(journalRatingOutOfFive(saved), 5);
  assert.deepEqual(journalForEntry(saved), { method: custom, answers: ['Vectors', 'Try two problems'] });
});

test('legacy journal records and explicit End Day draft changes survive hydration', () => {
  const legacy = { good: 'One win', wrong: 'Friction', improve: 'Plan', rating: 4 };
  assert.deepEqual(journalForEntry(legacy).answers, ['One win', 'Friction', 'Plan']);
  const draft = { ...legacy, triage: {}, journal: '{"draft":true}', dirty: { journal: true } };
  assert.equal(restoreReviewDraft(draft, legacy).values.journal, draft.journal);
});

test('Journal settings expose the original default and round-trip presets and custom methods', () => {
  const definition = SETTINGS_REGISTRY.find(setting => setting.id === 'journalMethod');
  assert.equal(definition?.category, 'dayRhythm');
  assert.equal(definition?.type, 'journal-method');
  assert.deepEqual(definition?.defaultValue, legacyJournalMethod);
  assert.deepEqual(sanitizeSettings({}).journalMethod, legacyJournalMethod);
  for (const method of [...journalPresets, { name: 'Study log', stars: 3 as const, prompts: [
    { heading: 'What should I revise tomorrow?', color: '#eab308' },
  ] }]) {
    assert.deepEqual(sanitizeSettings({ journalMethod: method }).journalMethod, method);
  }
});

test('Day Closure restores Today’s unsaved prompts, answers, and rating even with a stale empty closure draft', () => {
  for (const method of [...journalPresets, { name: 'Custom study log', stars: 3 as const, prompts: [
    { heading: 'What did I learn?', color: '#123456' },
  ] }]) {
    const answers = method.prompts.map((_, index) => `Draft answer ${index + 1}`);
    const autosave = JSON.stringify(journalPatch({ method, answers }, 3));
    const stale = { ...journalPatch(journalForEntry(undefined, journalPresets[0]), 0), dirty: {}, triage: {} };
    const source = reviewJournalSource(autosave);
    const restored = restoreReviewDraft(stale, source);
    assert.deepEqual(journalForReview(restored.values, journalPresets[0]), { method, answers });
    assert.equal(restored.values.rating, method.stars ? 3 : 0);
  }
});

test('Day Closure uses the configured method on a blank day and preserves legacy entries and queued reviews', () => {
  assert.equal(journalForReview(reviewJournalSource(''), journalPresets[1]).method.name, 'If–Then Plan');
  assert.equal(journalForReview(reviewJournalSource(''), journalPresets[0]).method.name, 'Three Good Things');
  const saved = { good: 'Completed revision', wrong: 'Distraction', improve: 'Practice PYQs', rating: 4 };
  assert.deepEqual(journalForReview(reviewJournalSource('', saved), journalPresets[0]).answers, [
    'Completed revision', 'Distraction', 'Practice PYQs',
  ]);
  const draft = JSON.stringify(journalPatch(journalForEntry(undefined, journalPresets[0]), 0));
  assert.deepEqual(journalForReview(reviewJournalSource(draft, saved, { good: 'Queued answer' }), journalPresets[0]).answers, [
    'Queued answer', 'Distraction', 'Practice PYQs',
  ]);
});

test('smart migration keeps writing automatically on safe edits, reorders, additions, and empty removals', () => {
  const current = {
    method: legacyJournalMethod,
    answers: ['Finished deep work', '', 'Start earlier tomorrow'],
  };
  const editedMethod = normalizeJournalMethod({
    name: 'Evening Wins & Next Step',
    stars: 5,
    prompts: [
      { heading: 'Tomorrow action', color: '#14b8a6' },
      { heading: 'Top wins today', color: '#6366f1' },
      { heading: 'Bonus gratitude', color: '#f97316' },
    ],
  });

  // Reorder prompt 2 -> 0, edit prompt 0 -> 1, remove empty prompt 1, add new prompt at 2
  const analysis = analyzeJournalMigration(current, 4, editedMethod, [2, 0, null]);
  assert.equal(analysis.hasContentLoss, false);
  assert.equal(analysis.droppedPrompts.length, 0);
  assert.equal(analysis.nextRating, 4);
  assert.equal(analysis.ratingMigration.kind, 'kept');
  assert.deepEqual(analysis.nextContent.answers, ['Start earlier tomorrow', 'Finished deep work', '']);
  assert.equal(analysis.keptCount, 2);
  assert.equal(areJournalMethodsEqual(editedMethod, normalizeJournalMethod(editedMethod)), true);
});

test('smart migration flags only removed non-empty prompts and preserves remaining answers', () => {
  const current = {
    method: legacyJournalMethod,
    answers: ['Shipped release', 'Context switching', 'Batch notifications'],
  };
  const shortened = normalizeJournalMethod({
    name: 'Compact Review',
    stars: 5,
    prompts: [
      legacyJournalMethod.prompts[0],
      legacyJournalMethod.prompts[2],
    ],
  });

  const analysis = analyzeJournalMigration(current, 4, shortened, [0, 2]);
  assert.equal(analysis.hasContentLoss, true);
  assert.equal(analysis.keptCount, 2);
  assert.deepEqual(analysis.nextContent.answers, ['Shipped release', 'Batch notifications']);
  assert.deepEqual(analysis.droppedPrompts, [
    { index: 1, heading: 'What felt difficult?', answer: 'Context switching' },
  ]);
});

test('smart migration handles star scale reductions and disabled ratings accurately', () => {
  const current = { method: legacyJournalMethod, answers: ['Good day', '', ''] };

  // 5 stars -> 3 stars when rating is 2 keeps rating without loss
  const downToThreeSafe = analyzeJournalMigration(current, 2, { ...legacyJournalMethod, stars: 3 });
  assert.equal(downToThreeSafe.hasContentLoss, false);
  assert.equal(downToThreeSafe.nextRating, 2);
  assert.equal(downToThreeSafe.ratingMigration.kind, 'kept');

  // 5 stars -> 3 stars when rating is 5 clamps to 3 with loss warning
  const downToThreeClamp = analyzeJournalMigration(current, 5, { ...legacyJournalMethod, stars: 3 });
  assert.equal(downToThreeClamp.hasContentLoss, true);
  assert.equal(downToThreeClamp.nextRating, 3);
  assert.equal(downToThreeClamp.ratingMigration.kind, 'clamped');

  // Turning off rating when rating === 0 is safe; when rating > 0 flags cleared
  const offEmptyRating = analyzeJournalMigration(current, 0, journalPresets[1]);
  assert.equal(offEmptyRating.hasContentLoss, false);
  assert.equal(offEmptyRating.nextRating, 0);

  const offWithRating = analyzeJournalMigration(current, 4, journalPresets[1]);
  assert.equal(offWithRating.hasContentLoss, true);
  assert.equal(offWithRating.nextRating, 0);
  assert.equal(offWithRating.ratingMigration.kind, 'cleared');
});

