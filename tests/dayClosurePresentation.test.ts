import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatCalendarSectionPreview,
  formatChallengesSectionPreview,
  formatCommitmentsSectionPreview,
  formatDayRatingPreview,
  formatHabitsSectionPreview,
  formatReflectionPreview,
  formatSummarySectionPreview,
  formatTomorrowPrioritiesPreview,
  formatTomorrowTasksPreview,
  formatUnfinishedTasksPreview,
  resolveTaskTriageVisualTone,
} from '../src/utils/dayClosurePresentation';

test('resolveTaskTriageVisualTone maps actions to carry (Sky), keep (Amber), and drop (Rose)', () => {
  assert.equal(resolveTaskTriageVisualTone(undefined), 'carry');
  assert.equal(resolveTaskTriageVisualTone('carry'), 'carry');
  assert.equal(resolveTaskTriageVisualTone('carry-both'), 'carry');
  assert.equal(resolveTaskTriageVisualTone('keep'), 'keep');
  assert.equal(resolveTaskTriageVisualTone('drop'), 'drop');
});

test('header preview formatters emit concise live summaries across all Day Closure sections', () => {
  assert.equal(
    formatSummarySectionPreview({
      sessionsLoading: false,
      focusLabel: '2h 15m',
      tasksLoading: false,
      tasksCompleted: 4,
      tasksPlanned: 6,
      untrackedLabel: '45m',
    }),
    '2h 15m focus · 4/6 tasks · 45m untracked',
  );

  assert.equal(
    formatUnfinishedTasksPreview({
      loading: false,
      pendingCount: 3,
      completedCount: 2,
      triageCounts: { carry: 2, keep: 1, drop: 0 },
    }),
    '3 pending (2 Tomorrow · 1 Today) · 2 done',
  );
  assert.equal(
    formatUnfinishedTasksPreview({
      loading: false,
      pendingCount: 0,
      completedCount: 0,
      triageCounts: { carry: 0, keep: 0, drop: 0 },
    }),
    '0 tasks',
  );

  assert.equal(formatDayRatingPreview({ rating: 0, maxStars: 5 }), 'Not rated yet');
  assert.equal(formatDayRatingPreview({ rating: 4, maxStars: 5, label: 'Good' }), '4/5 · Good');
  assert.equal(formatDayRatingPreview({ rating: 0, maxStars: 0 }), 'Rating hidden for this method');

  assert.equal(
    formatReflectionPreview({ answeredPrompts: 2, totalPrompts: 3, words: 42 }),
    '2/3 prompts · 42 words',
  );
  assert.equal(
    formatReflectionPreview({ answeredPrompts: 0, totalPrompts: 3, words: 0, protectedClear: true }),
    'Previous writing protected · Open to restore or confirm',
  );

  assert.equal(formatTomorrowTasksPreview({ total: 4, carriedCount: 2 }), '4 tasks (2 carried)');
  assert.equal(formatTomorrowTasksPreview({ total: 0, carriedCount: 0 }), 'None planned');

  assert.equal(formatTomorrowPrioritiesPreview({ selectedCount: 2, limit: 3, candidateCount: 5 }), '2/3 chosen');
  assert.equal(
    formatTomorrowPrioritiesPreview({ selectedCount: 4, limit: 3, candidateCount: 5 }),
    '4/3 chosen · Over limit',
  );

  assert.equal(
    formatCalendarSectionPreview({
      isClosedWithCross: false,
      isClosedWithoutCross: false,
      isPreparedToday: true,
      hasPending: false,
    }),
    'Cross prepared for close',
  );

  assert.equal(
    formatHabitsSectionPreview({ loading: false, total: 5, completed: 3, skipped: 1 }),
    '3/5 done · 1 skipped',
  );
  assert.equal(
    formatChallengesSectionPreview({ loading: false, total: 3, met: 2, open: 1 }),
    '2/3 met · 1 open',
  );
  assert.equal(
    formatCommitmentsSectionPreview({ kind: 'promises', locked: true, active: 0, onTrack: 0, atRisk: 0 }),
    'Locked · Enter PIN to review',
  );
  assert.equal(
    formatCommitmentsSectionPreview({ kind: 'goals', active: 4, onTrack: 3, atRisk: 1 }),
    '4 active · 3 on track · 1 at risk',
  );
});
