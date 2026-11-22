import assert from 'node:assert/strict';
import test from 'node:test';
import { journalForEntry, journalPatch, journalRatingOutOfFive, journalRatingScale, normalizeJournalMethod } from '../src/utils/journalMethods';
import { restoreReviewDraft } from '../src/lib/dayClosureDraft';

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
