import { strict as assert } from 'node:assert';
import { restoreReviewDraft, reviewConflicts, resolveReviewConflicts, type ReviewDraft } from '../src/lib/dayClosureDraft';

const empty = { good: '', wrong: '', improve: '', rating: 4 };
const saved = { good: 'A win', wrong: 'Hard', improve: 'Practice', rating: 3 };
const legacyEmpty: ReviewDraft = { ...empty, triage: {} };
assert.deepEqual(restoreReviewDraft(legacyEmpty, saved).values, saved, 'old automatic empty draft must not hide a saved journal');
const legacy = restoreReviewDraft({ ...legacyEmpty, good: 'My unfinished review' }, saved);
assert.equal(legacy.values.good, 'My unfinished review');
assert.equal(legacy.values.wrong, 'Hard');
assert.deepEqual(reviewConflicts(legacy.values, legacy.dirty, legacy.base, saved), ['good']);
const explicit: ReviewDraft = { ...empty, good: '', dirty: { good: true }, base: { ...empty, good: 'Old' }, triage: {} };
const restored = restoreReviewDraft(explicit, saved);
assert.equal(restored.values.good, '', 'explicitly cleared field survives reopening');
assert.equal(restored.values.wrong, 'Hard');
assert.deepEqual(reviewConflicts(restored.values, restored.dirty, restored.base, saved), ['good']);
assert.deepEqual(reviewConflicts(restored.values, restored.dirty, restored.base, { ...saved, good: '' }), []);
assert.deepEqual(restoreReviewDraft({ ...saved, dirty: {}, base: saved, triage: {} }, empty).values, empty, 'automatic modern draft follows later source changes');

const useSaved = resolveReviewConflicts(['good'], 'saved', restored.dirty, restored.base, saved);
assert.equal(useSaved.dirty.good, false);
assert.equal(restoreReviewDraft({ ...explicit, ...useSaved }, saved).values.good, 'A win');
const keepReview = resolveReviewConflicts(['good'], 'review', restored.dirty, restored.base, saved);
assert.equal(keepReview.dirty.good, true);
assert.deepEqual(reviewConflicts(restored.values, keepReview.dirty, keepReview.base, saved), []);
assert.deepEqual(reviewConflicts(restored.values, keepReview.dirty, keepReview.base, { ...saved, good: 'Newer' }), ['good']);
