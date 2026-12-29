import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDefaultCaptureSeed, parseSmartCapture } from '../src/utils/captureParser';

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

test('closed // note // delimiters preserve trailing title text, URLs inside notes, and following tokens', () => {
  const raw = 'Write report //see https://docs.example.com/a/b for Q3 numbers // @today ~45m !1';
  const res = parseSmartCapture(raw, { referenceDate: new Date(2026, 10, 11, 12) });
  assert.equal(res.title, 'Write report');
  assert.equal(res.notes, 'see https://docs.example.com/a/b for Q3 numbers');
  assert.equal(res.dateId, '2026-11-11');
  assert.equal(res.estimatedMinutes, 45);
  assert.equal(res.priority, 1);
  assert.deepEqual(
    res.tokens.map((t) => [t.type, raw.slice(t.start, t.end)]),
    [
      ['note', '//see https://docs.example.com/a/b for Q3 numbers //'],
      ['date', '@today'],
      ['duration', '~45m'],
      ['priority', '!1'],
    ],
  );

  // Closing // tightly attached before next token or mid-title still isolates note cleanly
  const inline = parseSmartCapture('Read //chapter 4//and summarize ~30m');
  assert.equal(inline.title, 'Read and summarize');
  assert.equal(inline.notes, 'chapter 4');
  assert.equal(inline.estimatedMinutes, 30);

  // Standalone URL in title without // note remains in title
  const withUrl = parseSmartCapture('Bookmark https://example.com/path @today ~15m', { referenceDate: new Date(2026, 10, 11, 12) });
  assert.equal(withUrl.title, 'Bookmark https://example.com/path');
  assert.equal(withUrl.notes, undefined);
  assert.equal(withUrl.estimatedMinutes, 15);
});

test('buildDefaultCaptureSeed formats visible editable @today and ~duration defaults', () => {
  assert.equal(
    buildDefaultCaptureSeed({ activityTodayId: '2026-11-11', defaultTaskDuration: 35 }),
    ' @today ~35m',
  );
  assert.equal(
    buildDefaultCaptureSeed({ defaultDateId: '2026-11-12', activityTodayId: '2026-11-11', defaultTaskDuration: 30 }),
    ' @tomorrow ~30m',
  );
  assert.equal(
    buildDefaultCaptureSeed({ defaultDateId: 'inbox', activityTodayId: '2026-11-11', defaultTaskDuration: 30 }),
    ' ~30m',
  );
  assert.equal(
    buildDefaultCaptureSeed({ initialValue: 'Call Sam @tomorrow', activityTodayId: '2026-11-11', defaultTaskDuration: 30 }),
    'Call Sam @tomorrow ~30m',
  );
  assert.equal(
    buildDefaultCaptureSeed({ initialValue: 'Call Sam ~20m', activityTodayId: '2026-11-11', defaultTaskDuration: 30 }),
    'Call Sam ~20m @today',
  );
});

test('bare ^1 does not create a repeat rule, explicit ^2d works, and subtask ^repeat tokens are ignored', () => {
  const bareNumber = parseSmartCapture('Review chapter ^1 @today', { referenceDate: new Date(2026, 10, 11, 12) });
  assert.equal(bareNumber.recurrence, undefined);

  const explicitDays = parseSmartCapture('Review chapter ^2d @today', { referenceDate: new Date(2026, 10, 11, 12) });
  assert.deepEqual(explicitDays.recurrence, { type: 'interval', intervalDays: 2 });

  const withSubtask = parseSmartCapture('Morning routine ^daily [Stretch ^daily] [Hydrate]', {
    referenceDate: new Date(2026, 10, 11, 12),
  });
  assert.deepEqual(withSubtask.recurrence, { type: 'daily' });
  assert.equal(withSubtask.subtasks?.length, 2);
  assert.equal(withSubtask.subtasks?.[0]?.recurrence, undefined);
  assert.ok(withSubtask.subtasks?.[0]?.warnings.some((warning) => warning.toLowerCase().includes('repeat')));
});
