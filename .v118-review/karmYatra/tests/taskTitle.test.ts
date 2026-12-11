import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTaskTitle } from '../src/utils/taskTitle';

test('optional sentence capitalization preserves title content and acronyms', () => {
  assert.equal(normalizeTaskTitle('  revise JEE notes  ', true), 'Revise JEE notes');
  assert.equal(normalizeTaskTitle('read NASA paper', false), 'read NASA paper');
  assert.equal(normalizeTaskTitle('“étudier” chapter 2', true), '“Étudier” chapter 2');
  assert.equal(normalizeTaskTitle('123 physics', true), '123 Physics');
  assert.equal(normalizeTaskTitle('अध्ययन', true), 'अध्ययन');
  assert.equal(normalizeTaskTitle('', true), '');
});
