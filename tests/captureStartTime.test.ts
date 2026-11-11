import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSmartCapture } from '../src/utils/captureParser';

test('day, start time, duration and note remain independent', () => {
  const result = parseSmartCapture('Physics @today @15:30 ~2h //Review mechanics', { referenceDate: new Date(2026, 10, 11, 12) });
  assert.equal(result.title, 'Physics');
  assert.equal(result.dateId, '2026-11-11');
  assert.equal(result.scheduledTime, '15:30');
  assert.equal(result.estimatedMinutes, 120);
  assert.equal(result.notes, 'Review mechanics');
  assert.deepEqual(result.warnings, []);
});
test('one start time wins, midnight works, invalid times and escaped tokens stay in title', () => {
  assert.equal(parseSmartCapture('Physics @9:00 @00:00').scheduledTime, '00:00');
  const result = parseSmartCapture('Physics @24:00 @12:60 \\@15:30 //meet @13:30');
  assert.equal(result.scheduledTime, undefined);
  assert.equal(result.title, 'Physics @24:00 @12:60 @15:30');
  assert.equal(result.notes, 'meet @13:30');
});

test('new category intent is metadata; last category wins and existing names match case-insensitively', () => {
  const options = { availableCategories: [{ id: 'existing', name: 'Physics' }] };
  const fresh = parseSmartCapture('Revise #Mechanics', options);
  assert.equal(fresh.title, 'Revise');
  assert.equal(fresh.isNewCategory, true);
  assert.equal(fresh.categoryName, 'Mechanics');
  assert.deepEqual(fresh.warnings, []);
  const existing = parseSmartCapture('Revise #Mechanics #pHySiCs', options);
  assert.equal(existing.categoryId, 'existing');
  assert.equal(existing.isNewCategory, false);
  const lastNew = parseSmartCapture('Revise #Physics #Mechanics', options);
  assert.equal(lastNew.categoryId, undefined);
  assert.equal(lastNew.categoryName, 'Mechanics');
  assert.equal(lastNew.isNewCategory, true);
});
