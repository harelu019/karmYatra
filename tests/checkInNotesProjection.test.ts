import test from 'node:test';
import assert from 'node:assert/strict';
import { projectCheckInNotes } from '../src/utils/checkInNotesProjection';
import type { OfflineIntentRecord } from '../src/lib/offlineIntentQueue';

const date = '2026-11-25';
const intent: OfflineIntentRecord = { id: 'notes', uid: 'account', kind: 'checkInNotes', label: 'Notes', createdAt: '2026-11-24T10:00:00Z', updatedAt: '2026-11-24T10:00:00Z', state: 'pending', attempts: 0, payload: { tomorrowDate: date, noteBlock: 'Daily checkup notes:\n- Practice: Continue' } };
const base = { date, wrong: 'Journal', good: 'Win', improve: 'Existing intention', createdAt: 'earlier', favorite: true };

test('queued notes survive older snapshots, reloads, and confirmation without duplication', () => {
  const projected = projectCheckInNotes([base], [intent]);
  assert.equal(projected[0].improve, `${base.improve}\n\n${intent.payload.noteBlock}`);
  assert.equal(projected[0].wrong, base.wrong);
  assert.equal(projected[0].favorite, true);
  assert.deepEqual(projectCheckInNotes(projected, [intent]), projected);
  assert.equal(projectCheckInNotes<typeof base>([], [intent])[0].improve, intent.payload.noteBlock);
  assert.equal(projectCheckInNotes([base], [{ ...intent, state: 'failed' }])[0].improve, projected[0].improve, 'unsynced notes stay available for review');
});
