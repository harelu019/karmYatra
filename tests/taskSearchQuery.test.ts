import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesSmartTaskSearch, parseTaskSearchQuery } from '../src/utils/taskSearchQuery';
import { indexTaskSearch } from '../src/utils/taskLists';
import type { SegmentTask } from '../src/types/tasks';

const today = '2026-11-11';
const tomorrow = '2026-11-12';

const makeTask = (id: string, fields: Partial<SegmentTask> = {}): SegmentTask => ({
  id,
  title: id,
  dateId: today,
  segmentId: '',
  segmentName: '',
  status: 'pending',
  createdAt: '2026-11-11T08:00:00Z',
  ...fields,
});

test('smart search filters by priority keywords, codes, and day top priorities', () => {
  const high = makeTask('high-task', { title: 'Submit tax form', priority: 1 });
  const med = makeTask('med-task', { title: 'Review budget', priority: 2 });
  const low = makeTask('low-task', { title: 'Clean desk', priority: 3 });
  const dayTop = makeTask('top-task', { title: 'Finish pitch deck' });
  const regular = makeTask('regular-task', { title: 'Browse articles' });
  const all = [high, med, low, dayTop, regular];
  const index = indexTaskSearch(all);
  const topPrioritiesByDate = new Map<string, readonly string[]>([[today, ['top-task']]]);

  const filter = (query: string) => {
    const parsed = parseTaskSearchQuery(query);
    return all
      .filter((item) => matchesSmartTaskSearch(item, parsed, index, { todayId: today, topPrioritiesByDate }))
      .map((item) => item.id);
  };

  assert.deepEqual(filter('high'), ['high-task']);
  assert.deepEqual(filter('!2'), ['med-task']);
  assert.deepEqual(filter('low'), ['low-task']);
  assert.deepEqual(filter('priority'), ['high-task', 'med-task', 'low-task', 'top-task']);
  assert.deepEqual(filter('top'), ['high-task', 'med-task', 'low-task', 'top-task']);
  assert.deepEqual(filter('!0'), ['regular-task']);
  assert.deepEqual(filter('-high'), ['med-task', 'low-task', 'top-task', 'regular-task']);
});

test('smart search distinguishes combined duration (~50m>), estimate-only (~50m~>), focus-only (~50m.>), and ranges', () => {
  const estOnly60 = makeTask('est-60', { estimatedMinutes: 60 });
  const focusOnly70 = makeTask('focus-70', { estimatedMinutes: 25 });
  const bothSmall = makeTask('small-15', { estimatedMinutes: 15, actualMinutes: 10 });
  const exact45 = makeTask('exact-45', { estimatedMinutes: 45 });
  const unestimatedZeroFocus = makeTask('none', {});
  const all = [estOnly60, focusOnly70, bothSmall, exact45, unestimatedZeroFocus];
  const index = indexTaskSearch(all);
  const recordedMinutesByTaskId = new Map<string, number>([
    ['focus-70', 70],
    ['small-15', 12],
  ]);

  const filter = (query: string) => {
    const parsed = parseTaskSearchQuery(query);
    return all
      .filter((item) =>
        matchesSmartTaskSearch(item, parsed, index, {
          todayId: today,
          recordedMinutesByTaskId,
        }),
      )
      .map((item) => item.id);
  };

  assert.deepEqual(filter('~50m>'), ['est-60', 'focus-70']);
  assert.deepEqual(filter('~50m~>'), ['est-60']);
  assert.deepEqual(filter('~50m.>'), ['focus-70']);
  assert.deepEqual(filter('~50m<'), ['focus-70', 'small-15', 'exact-45']);
  assert.deepEqual(filter('~50m.<'), ['small-15']);
  assert.deepEqual(filter('~20-50m'), ['focus-70', 'exact-45']);
  assert.deepEqual(filter('~45m'), ['exact-45']);
  assert.deepEqual(filter('~1h.>'), ['focus-70']);
  assert.deepEqual(filter('~1h10m.>='), ['focus-70']);
});

test('smart search composes categories, dates, repeat flags, exact phrases, negations, and subtask text', () => {
  const deepWork = makeTask('deep', {
    title: 'Write compiler parser',
    categoryId: 'eng',
    dateId: today,
    scheduledTime: '09:30',
    tags: ['Backend'],
    notes: 'Follow RFC 8259 strictly',
    recurrence: { type: 'daily' },
  });
  const backlog = makeTask('backlog', {
    title: 'Plan off-site',
    dateId: 'inbox',
    isInbox: true,
    categoryId: 'ops',
  });
  const overdue = makeTask('overdue', {
    title: 'Renew SSL certificate',
    dateId: '2026-11-09',
  });
  const tmr = makeTask('tmr', {
    title: 'Client demo',
    dateId: tomorrow,
  });
  const all = [deepWork, backlog, overdue, tmr];
  const index = indexTaskSearch(all);
  const categoryNameById = new Map<string, string>([
    ['eng', 'Engineering'],
    ['ops', 'Operations'],
  ]);
  const childSearchTextByParentId = new Map<string, string>([
    ['backlog', 'book flight hotel catering'],
  ]);

  const filter = (query: string) => {
    const parsed = parseTaskSearchQuery(query);
    return all
      .filter((item) =>
        matchesSmartTaskSearch(item, parsed, index, {
          todayId: today,
          categoryNameById,
          childSearchTextByParentId,
        }),
      )
      .map((item) => item.id);
  };

  assert.deepEqual(filter('#engineering ^repeat @today'), ['deep']);
  assert.deepEqual(filter('#backend "compiler parser"'), ['deep']);
  assert.deepEqual(filter('@unscheduled catering'), ['backlog']);
  assert.deepEqual(filter('@overdue'), ['overdue']);
  assert.deepEqual(filter('@tomorrow'), ['tmr']);
  assert.deepEqual(filter('@tmrw'), ['tmr']);
  assert.deepEqual(filter('@someday'), ['backlog']);
  assert.deepEqual(filter('@backlog'), ['backlog']);
  assert.deepEqual(filter('@12-11-26'), ['tmr']);
  assert.deepEqual(filter('@09-11-2026'), ['overdue']);
  assert.deepEqual(filter('@thu'), ['tmr']);
  assert.deepEqual(filter('@12nov'), ['tmr']);
  assert.deepEqual(filter('-@unscheduled -@overdue'), ['deep', 'tmr']);
  assert.deepEqual(filter('-@12-11-26 -@later'), ['deep', 'overdue']);
});
