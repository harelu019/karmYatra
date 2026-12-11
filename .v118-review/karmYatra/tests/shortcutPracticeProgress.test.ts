import assert from 'node:assert/strict';
import test from 'node:test';
import {
  loadPracticeProgress,
  normalizePracticeProgress,
  practiceProgressStorageKey,
  savePracticeProgress,
} from '../src/utils/shortcutPracticeProgress';

class MemoryStorage {
  private store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

test('practice progress persists across reloads and isolates per user id', () => {
  const storage = new MemoryStorage();

  const initial = loadPracticeProgress(storage, 'user-a', 'tasks');
  assert.deepEqual(initial, {
    completedIds: [],
    lastTrack: 'tasks',
    stepByTrack: {},
  });

  savePracticeProgress(storage, 'user-a', {
    completedIds: ['list:next', 'list:previous', 'commandPalette'],
    lastTrack: 'focus',
    stepByTrack: { tasks: 2, focus: 4 },
  });

  const restoredA = loadPracticeProgress(storage, 'user-a', 'navigation');
  assert.deepEqual(restoredA, {
    completedIds: ['list:next', 'list:previous', 'commandPalette'],
    lastTrack: 'focus',
    stepByTrack: { tasks: 2, focus: 4 },
  });

  // Other user and anonymous device workspace remain independent
  const restoredB = loadPracticeProgress(storage, 'user-b', 'navigation');
  assert.deepEqual(restoredB, {
    completedIds: [],
    lastTrack: 'navigation',
    stepByTrack: {},
  });

  assert.equal(practiceProgressStorageKey(undefined), 'karmyatra:shortcut-practice:v1:device');
  assert.equal(practiceProgressStorageKey('user-a'), 'karmyatra:shortcut-practice:v1:user-a');
});

test('practice progress tolerates malformed storage entries and deduplicates ids', () => {
  const storage = new MemoryStorage();
  storage.setItem(practiceProgressStorageKey('broken'), '{not-valid-json');

  assert.deepEqual(loadPracticeProgress(storage, 'broken', 'schedule'), {
    completedIds: [],
    lastTrack: 'schedule',
    stepByTrack: {},
  });

  const normalized = normalizePracticeProgress(
    {
      completedIds: ['list:next', 'list:next', '', 42, 'focus:toggle'],
      lastTrack: 'nonexistent',
      stepByTrack: { tasks: 3, schedule: -1, bogus: 5, focus: 2.5 },
    },
    'focus',
  );

  assert.deepEqual(normalized, {
    completedIds: ['list:next', 'focus:toggle'],
    lastTrack: 'focus',
    stepByTrack: { tasks: 3 },
  });
});
