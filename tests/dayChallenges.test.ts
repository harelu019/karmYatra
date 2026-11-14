import test from 'node:test';
import assert from 'node:assert/strict';
import { activityDateId } from '../src/utils/activityDay';
import {
  CHALLENGE_STATUS_LABELS, CHALLENGE_TITLE_LIMIT, createDayChallenge, editChallengeText, readDayChallenge, rescheduleChallenge,
} from '../src/utils/dayChallenges';

const now = '2026-11-14T10:00:00.000Z';
const text = { title: 'Phone-free study block', notes: 'Keep the phone outside.' };

test('today uses the configured activity day across midnight', () => {
  const today = activityDateId(new Date(2026, 10, 15, 2, 30), 4);
  const challenge = createDayChallenge(today, { title: ` ${text.title} `, notes: ` ${text.notes}\n` }, now);
  assert.deepEqual(challenge, { ...text, dateId: '2026-11-14', status: 'open', pinned: false, createdAt: now, updatedAt: now });
  assert.deepEqual(readDayChallenge('a', challenge), { id: 'a', ...challenge });
});

test('editing notes leaves separate title and outcome changes alone', () => {
  assert.deepEqual(editChallengeText(text, { ...text, notes: 'Put it on silent.' }), { notes: 'Put it on silent.' });
  assert.deepEqual(editChallengeText(text, { ...text, title: ` ${text.title} ` }), {});
  assert.throws(() => createDayChallenge('2026-11-14', { ...text, title: ' ' }, now), /Enter a challenge/);
  assert.throws(() => createDayChallenge('2026-11-14', { ...text, title: 'a'.repeat(CHALLENGE_TITLE_LIMIT + 1) }, now), /characters or fewer/);
});

test('an open challenge moves and a resolved challenge keeps its historic outcome when repeated', () => {
  const open = { id: 'a', ...createDayChallenge('2026-11-14', text, now), pinned: true };
  const won = { ...open, status: 'met' as const };
  const lost = { ...open, status: 'unmet' as const };
  const nextDate = '2026-11-15';
  assert.deepEqual(rescheduleChallenge(open, nextDate, now), { kind: 'move', fields: { dateId: nextDate, pinned: false } });
  for (const challenge of [won, lost]) {
    assert.deepEqual(rescheduleChallenge(challenge, nextDate, now), { kind: 'repeat', fields: createDayChallenge(nextDate, text, now) });
    assert.notEqual(challenge.status, 'open');
    assert.equal(challenge.dateId, '2026-11-14');
  }
  assert.throws(() => rescheduleChallenge(open, open.dateId, now), /after the current challenge date/);
  assert.equal(CHALLENGE_STATUS_LABELS[won.status], 'Won');
  assert.equal(CHALLENGE_STATUS_LABELS[lost.status], 'Lost');
});
