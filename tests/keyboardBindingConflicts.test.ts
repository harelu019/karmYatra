import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REMAPPABLE_SHORTCUTS } from '../src/hooks/useKeyboardShortcuts';
import type { SegmentTask } from '../src/types/tasks';
import { matchesSmartTaskSearch, parseTaskSearchQuery } from '../src/utils/taskSearchQuery';

function scopeOf(id: string): string {
  if (id.startsWith('nav:') || id.startsWith('tab:') || id.startsWith('task:') || !id.includes(':')) {
    return 'global';
  }
  return id.split(':')[0];
}

test('default REMAPPABLE_SHORTCUTS have zero collisions within each scope', () => {
  const seen = new Map<string, string>();
  const conflicts: string[] = [];

  for (const shortcut of REMAPPABLE_SHORTCUTS) {
    const scope = scopeOf(shortcut.id);
    const key = `${scope}::${shortcut.key.toLowerCase()}`;
    const existing = seen.get(key);
    if (existing) {
      conflicts.push(`${scope}: "${shortcut.key}" shared by ${existing} and ${shortcut.id}`);
    } else {
      seen.set(key, shortcut.id);
    }
  }

  assert.deepEqual(conflicts, [], `Shortcut collisions detected:\n${conflicts.join('\n')}`);
});

test('smart task search filters 1,500 tasks well under 50ms budget', () => {
  const tasks: SegmentTask[] = Array.from({ length: 1500 }, (_, i) => ({
    id: `t-${i}`,
    title: `Task ${i} ${i % 5 === 0 ? 'deep focus report' : 'routine item'}`,
    segmentId: '',
    segmentName: '',
    dateId: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`,
    status: i % 4 === 0 ? 'finished' : 'pending',
    order: i,
    priority: i % 3 === 0 ? 1 : i % 3 === 1 ? 2 : 3,
    estimatedMinutes: 15 + (i % 6) * 15,
    createdAt: '2026-12-01T00:00:00.000Z',
  }));
  const searchIndex = new Map(tasks.map((task) => [task.id, task.title.toLowerCase()]));

  const parsed = parseTaskSearchQuery('report !1 ~30m>');
  const start = performance.now();
  const matched = tasks.filter((task) => matchesSmartTaskSearch(task, parsed, searchIndex, {
    todayId: '2026-12-15',
  }));
  const elapsedMs = performance.now() - start;

  assert.ok(matched.length > 0, 'expected query to match seeded tasks');
  assert.ok(elapsedMs < 50, `expected 1,500-task search < 50ms, got ${elapsedMs.toFixed(2)}ms`);
});
