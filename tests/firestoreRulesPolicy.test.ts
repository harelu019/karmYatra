import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const REQUIRED_COLLECTIONS = [
  'segmentTasks',
  'taskTemplates',
  'focusSessions',
  'focusActive',
  'chillSessions',
  'chillActive',
  'goals',
  'promises',
  'reflections',
  'dayRecords',
  'dailyHabits',
  'habitTemplates',
  'categories',
  'calendarEvents',
  'calendarConnections',
  'userSettings',
  'analysisReports',
  'analysisHistory',
  'weeklyReviews',
  'checkIns',
  'dayChallenges',
];

test('firestore.rules enforces default-deny, owner isolation, and document size limits across all collections', () => {
  const rules = readFileSync('firestore.rules', 'utf8');
  assert.match(rules, /rules_version\s*=\s*'2'/);
  assert.match(rules, /allow read, write:\s*if false;/);
  assert.match(rules, /function isOwner\(uid\)/);
  assert.match(rules, /request\.auth != null && request\.auth\.uid == uid/);
  assert.match(rules, /request\.resource\.data\.keys\(\)\.size\(\) <= 120/);

  for (const collection of REQUIRED_COLLECTIONS) {
    assert.match(
      rules,
      new RegExp(`'${collection}'`),
      `firestore.rules must explicitly allowlist collection '${collection}'`,
    );
  }
});
