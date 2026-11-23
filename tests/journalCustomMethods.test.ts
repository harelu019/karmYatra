import assert from 'node:assert/strict';
import { defaultJournalMethod, journalForEntry, journalPatch, moveJournalPrompt, normalizeSavedJournalMethods } from '../src/utils/journalMethods';

const original = { ...defaultJournalMethod, name: 'My review', prompts: [...defaultJournalMethod.prompts] };
const reordered = moveJournalPrompt(original, 0, 2);
assert.equal(reordered.prompts[2], original.prompts[0]);
assert.equal(original.prompts[0].heading, 'What went well today?');
assert.equal(moveJournalPrompt(original, 0, -1), original);
assert.equal(moveJournalPrompt(original, 0, 3), original);
const saved = [{ id: 'personal', method: reordered }];
assert.deepEqual(normalizeSavedJournalMethods(saved), saved);
assert.deepEqual(normalizeSavedJournalMethods([null, { id: 'bad', method: {} }, ...saved, ...saved]), saved);
const entry = journalPatch({ method: original, answers: ['A', 'B', 'C'] }, 4);
const serialized = JSON.stringify(entry);
// Updating or deleting a saved template must never mutate historical snapshots.
const edited = { ...reordered, name: 'Renamed', prompts: reordered.prompts.slice(0, 2) };
assert.equal(normalizeSavedJournalMethods([{ id: 'personal', method: edited }])[0].method.name, 'Renamed');
assert.deepEqual(normalizeSavedJournalMethods([]), []);
assert.equal(JSON.stringify(entry), serialized);
assert.deepEqual(journalForEntry(entry).answers, ['A', 'B', 'C']);
assert.equal(journalForEntry(entry).method.name, 'My review');
console.log('Custom journal method ordering, persistence and entry snapshot tests passed.');
