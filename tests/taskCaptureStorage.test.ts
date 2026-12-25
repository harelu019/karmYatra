import assert from 'node:assert/strict';
import test from 'node:test';
import {
  captureDefaultsKey,
  captureDraftKey,
  captureDraftSignature,
  readCaptureDefaults,
  readCaptureDraft,
  reusableCaptureFields,
} from '../src/lib/taskCaptureStorage';

function installLocalStorage() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
    clear: () => { data.clear(); },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  return storage;
}

test('captureDraftSignature validates fields and preserves expected shape', () => {
  const sig = captureDraftSignature('Review roadmap', {
    dateId: '2026-12-24',
    scheduledTime: '09:30',
    estimatedMinutes: 45,
    priority: 1,
    recurrence: { type: 'specific_days', daysOfWeek: [1, 3, 5], endsOnDate: '2027-01-31' },
  });
  assert.deepEqual(JSON.parse(sig), {
    rawText: 'Review roadmap',
    fields: {
      dateId: '2026-12-24',
      scheduledTime: '09:30',
      estimatedMinutes: 45,
      priority: 1,
      recurrence: { type: 'specific_days', daysOfWeek: [1, 3, 5], endsOnDate: '2027-01-31' },
    },
  });

  assert.throws(() => captureDraftSignature('Bad', { scheduledTime: '25:99' }));
  assert.throws(() => captureDraftSignature('Bad', { estimatedMinutes: -5 }));
});

test('readCaptureDraft rejects expired or malformed drafts and accepts valid ones', () => {
  const storage = installLocalStorage();
  const key = captureDraftKey('u1', 'today');
  const fresh = {
    rawText: 'Draft task',
    fields: { dateId: 'inbox', priority: 2 },
    showDetails: true,
    savedAt: Date.now(),
  };
  storage.setItem(key, JSON.stringify(fresh));
  assert.deepEqual(readCaptureDraft(key), fresh);

  storage.setItem(key, JSON.stringify({ ...fresh, savedAt: Date.now() - 8 * 86400000 }));
  assert.equal(readCaptureDraft(key), null);

  storage.setItem(key, JSON.stringify({ ...fresh, fields: { priority: 4 } }));
  assert.equal(readCaptureDraft(key), null);
});

test('readCaptureDefaults and reusableCaptureFields strip notes, recurrence, and non-date dateIds', () => {
  const storage = installLocalStorage();
  storage.setItem(captureDefaultsKey('u1'), JSON.stringify({
    priority: 3,
    estimatedMinutes: 25,
    recurrence: { type: 'daily' },
  }));
  assert.deepEqual(readCaptureDefaults('u1'), { priority: 3, estimatedMinutes: 25 });

  storage.setItem(captureDefaultsKey('u1'), '{bad json');
  assert.deepEqual(readCaptureDefaults('u1'), {});

  assert.deepEqual(
    reusableCaptureFields({ dateId: 'inbox', notes: 'one-off', priority: 1, categoryId: 'work' }),
    { priority: 1, categoryId: 'work' },
  );
  assert.deepEqual(
    reusableCaptureFields({ dateId: '2026-12-24', notes: 'ignored', recurrence: { type: 'weekdays' } }),
    { dateId: '2026-12-24' },
  );
  assert.deepEqual(
    reusableCaptureFields({ recurrence: { type: 'interval', intervalDays: 0 } }),
    {},
  );
});
