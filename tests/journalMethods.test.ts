import { SETTINGS_REGISTRY, sanitizeSettings } from '../src/lib/settingsRegistry';
import { journalPresets, legacyJournalMethod } from '../src/utils/journalMethods';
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
  assert.equal(definition?.category, 'journal');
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
  const saved = { good: 'Completed revision', wrong: 'Distraction', improve: 'Practice PYQs', rating: 4 };
  assert.deepEqual(journalForReview(reviewJournalSource('', saved), journalPresets[0]).answers, [
    'Completed revision', 'Distraction', 'Practice PYQs',
  ]);
  const draft = JSON.stringify(journalPatch(journalForEntry(undefined, journalPresets[0]), 0));
  assert.deepEqual(journalForReview(reviewJournalSource(draft, saved, { good: 'Queued answer' }), journalPresets[0]).answers, [
    'Queued answer', 'Distraction', 'Practice PYQs',
  ]);
});
