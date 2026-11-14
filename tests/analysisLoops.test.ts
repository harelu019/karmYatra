import assert from 'node:assert/strict';
import test from 'node:test';
import type { Category } from '../src/types/categories';
import type { ChillSession } from '../src/types/chill';
import type { FocusSession } from '../src/types/focus';
import type { Goal } from '../src/types/goals';
import type { HabitDefinition, HabitHistory } from '../src/types/habits';
import type { SavedAiCoachingResponse, SavedAnalysisReport } from '../src/types/reports';
import type { SegmentTask } from '../src/types/tasks';
import type { ReflectionEntry } from '../src/hooks/useReflections';
import type { WeeklyReview } from '../src/hooks/useWeeklyReview';
import { computeAnalysisTelemetry, resolveAnalysisWindow } from '../src/utils/analysisTelemetry';
import { computeCoachingFollowUpOutcome, shouldShowWeeklyReviewNudge } from '../src/utils/coachingFollowUp';
import { extractCoachingCommitments, generateMemorySnapshot } from '../src/utils/generateAnalysisPrompt';
import { computeHistoricalPlanningInsights } from '../src/utils/planningFeedback';

function localIso(dateId: string, hour: number, minute = 0): string {
  const [y, m, d] = dateId.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0).toISOString();
}

const CATEGORIES: Category[] = [
  { id: 'cat-core', name: 'Deep Work', color: '#7c3aed', icon: 'Flame', order: 0, isSubject: true, createdAt: '2026-01-01T00:00:00Z' },
];

const HABITS: HabitDefinition[] = [
  { id: 'h-walk', name: 'Morning Sunlight', type: 'checkmark', schedule: { type: 'daily' }, createdAt: '2026-10-01' },
  { id: 'h-read', name: 'Night Reading', type: 'checkmark', schedule: { type: 'daily' }, createdAt: '2026-10-01' },
];

const GOALS: Goal[] = [
  {
    id: 'g-1',
    userId: 'u1',
    horizon: 'quarterly',
    term: 'short',
    title: 'Ship Core Product Release',
    description: 'Zero-bug deployment',
    type: 'committed',
    status: 'active',
    health: 'at-risk',
    currentValue: 4,
    targetValue: 10,
    progressUnit: 'milestones',
    order: 0,
    createdAt: localIso('2026-10-01', 9, 0),
    updatedAt: localIso('2026-11-12', 9, 0),
  },
];

test('generateMemorySnapshot formats Core Why, Goals, Keystone Habits, and Weaknesses compactly', () => {
  const windowSpec = resolveAnalysisWindow({ preset: '7d', todayId: '2026-11-12', weekStartsOn: 'monday' });
  const habitHistory: HabitHistory = {
    'h-walk': {
      '2026-11-06': { status: 'finished' },
      '2026-11-07': { status: 'finished' },
      '2026-11-08': { status: 'finished' },
      '2026-11-09': { status: 'finished' },
      '2026-11-10': { status: 'finished' },
      '2026-11-11': { status: 'finished' },
      '2026-11-12': { status: 'finished' },
    },
    'h-read': {
      '2026-11-12': { status: 'finished' },
    },
  };
  const focusSessions: FocusSession[] = [
    {
      id: 'fs-1',
      schemaVersion: 1, uid: 'u1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', targetDurationSeconds: 3600,
      mode: 'pomodoro',
      phase: 'focus',
      durationSeconds: 3600,
      startedAt: localIso('2026-11-12', 9, 0),
      endedAt: localIso('2026-11-12', 10, 0),
      subject: 'cat-core',
      taskId: 't-over',
      taskTitle: 'API Migration',
      completed: true,
      distractions: ['Slack notification', 'Slack notification'],
    },
  ];
  const tasks: SegmentTask[] = [
    {
      id: 't-over',
      segmentId: 's1',
      segmentName: 'Morning',
      dateId: '2026-11-12',
      title: 'API Migration',
      status: 'finished',
      estimatedMinutes: 30,
      actualMinutes: 60,
      createdAt: localIso('2026-11-12', 8, 0),
    },
    {
      id: 't-late',
      segmentId: 's1',
      segmentName: 'Morning',
      dateId: '2026-11-09',
      title: 'Overdue Cleanup',
      status: 'pending',
      createdAt: localIso('2026-11-09', 8, 0),
    },
  ];

  const telemetry = computeAnalysisTelemetry({
    window: windowSpec,
    todayId: '2026-11-12',
    dayBoundaryHour: 0,
    weekStartsOn: 'monday',
    focusSessions,
    chillSessions: [],
    tasks,
    habits: HABITS,
    habitHistory,
    goals: GOALS,
    reflections: [],
    categories: CATEGORIES,
  });

  const withWhy = generateMemorySnapshot({
    telemetry,
    goals: GOALS,
    coreWhyNote: 'Build financial independence without burning health.',
  });
  assert.match(withWhy, /Personal Context Card/);
  assert.match(withWhy, /Build financial independence without burning health/);
  assert.match(withWhy, /Ship Core Product Release/);
  assert.match(withWhy, /Morning Sunlight/);
  assert.match(withWhy, /Night Reading/);
  assert.match(withWhy, /Slack notification/);
  assert.match(withWhy, /At-Risk Goals:/);

  const withoutWhy = generateMemorySnapshot({ telemetry, goals: GOALS, coreWhyNote: '' });
  assert.match(withoutWhy, /ask me what I am truly fighting for/i);
});

test('extractCoachingCommitments isolates actionable bullets, strips markdown, and ignores stray questions', () => {
  const markdown = [
    '## Reality Check',
    '- You skipped 4 workouts this week.',
    '- Why are you avoiding difficult blocks after 4pm?',
    '',
    '## Non-Negotiable Action Steps',
    '1. **Lock phone in hallway** before starting your 09:00 `deep sprint` block.',
    '- **Schedule 45m buffer** after complex coding tasks.',
    '- **Lock phone in hallway** before starting your 09:00 `deep sprint` block.',
  ].join('\n');

  const extracted = extractCoachingCommitments(markdown, 8);
  assert.equal(extracted.length, 2);
  assert.equal(extracted[0], 'Lock phone in hallway before starting your 09:00 deep sprint block.');
  assert.equal(extracted[1], 'Schedule 45m buffer after complex coding tasks.');
  assert.ok(!extracted.some((item) => item.includes('Why are you avoiding')));
});

test('computeCoachingFollowUpOutcome computes post-coaching deltas against coached 7-day baseline', () => {
  const entry: SavedAiCoachingResponse = {
    id: 'ai-1',
    weekId: '7w-2026-11-05',
    weekRange: 'Oct 30 – Nov 5',
    providerLabel: 'Claude',
    entryCount: 5,
    generatedPrompt: 'prompt',
    aiResponse: '## Next Steps\n- Focus harder',
    createdAt: localIso('2026-11-05', 20, 0),
  };

  const focusSessions: FocusSession[] = [
    // During coached week (Oct 30 - Nov 5) -> 30m
    {
      id: 'fs-before',
      schemaVersion: 1, uid: 'u1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', targetDurationSeconds: 1800,
      mode: 'pomodoro',
      phase: 'focus',
      durationSeconds: 1800,
      startedAt: localIso('2026-11-03', 9, 0),
      endedAt: localIso('2026-11-03', 9, 30),
      completed: true,
    },
    // During follow-up week (Nov 6 - Nov 12) -> 90m
    {
      id: 'fs-after',
      schemaVersion: 1, uid: 'u1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', targetDurationSeconds: 5400,
      mode: 'ultradian',
      phase: 'focus',
      durationSeconds: 5400,
      startedAt: localIso('2026-11-08', 9, 0),
      endedAt: localIso('2026-11-08', 10, 30),
      completed: true,
    },
  ];
  const reflections: ReflectionEntry[] = [
    { createdAt: localIso('2026-11-03', 20), date: '2026-11-03', wrong: '', good: 'Okay', improve: '', rating: 3 },
    { createdAt: localIso('2026-11-08', 20), date: '2026-11-08', wrong: '', good: 'Great', improve: '', rating: 5 },
  ];

  const outcome = computeCoachingFollowUpOutcome({
    entry,
    todayId: '2026-11-12',
    dayBoundaryHour: 0,
    weekStartsOn: 'monday',
    focusSessions,
    chillSessions: [] as ChillSession[],
    tasks: [],
    habits: [],
    habitHistory: {},
    goals: [],
    reflections,
    categories: CATEGORIES,
  });

  assert.equal(outcome.hasFollowUpData, true);
  assert.equal(outcome.followUpDays, 7);
  assert.equal(outcome.focusSecondsAfter, 5400);
  assert.equal(outcome.focusSecondsDelta, 3600);
  assert.equal(outcome.avgDayRatingAfter, 5);
  assert.equal(outcome.avgDayRatingDelta, 2);

  // Same-day entry has follow-up starting tomorrow
  const sameDayOutcome = computeCoachingFollowUpOutcome({
    ...{
      entry: { ...entry, createdAt: localIso('2026-11-12', 18, 0) },
      todayId: '2026-11-12',
      dayBoundaryHour: 0,
      weekStartsOn: 'monday',
      focusSessions: [],
      chillSessions: [],
      tasks: [],
      habits: [],
      habitHistory: {},
      goals: [],
      reflections: [],
      categories: CATEGORIES,
    },
  });
  assert.equal(sameDayOutcome.hasFollowUpData, false);
});

test('shouldShowWeeklyReviewNudge respects weekStartsOn and suppresses when already reviewed or dismissed', () => {
  // 2026-11-15 is a Sunday; 2026-11-14 is Saturday; 2026-11-12 is Thursday.
  const emptyArgs = {
    reports: [] as SavedAnalysisReport[],
    aiResponses: [] as SavedAiCoachingResponse[],
    weeklyReviews: [] as WeeklyReview[],
  };

  assert.equal(
    shouldShowWeeklyReviewNudge({ ...emptyArgs, todayId: '2026-11-12', weekStartsOn: 'monday' }).show,
    false,
  );
  const sundayNudge = shouldShowWeeklyReviewNudge({ ...emptyArgs, todayId: '2026-11-15', weekStartsOn: 'monday' });
  assert.equal(sundayNudge.show, true);
  assert.equal(sundayNudge.weekStartId, '2026-11-09');

  // Dismissed suppresses it for that week only
  assert.equal(
    shouldShowWeeklyReviewNudge({
      ...emptyArgs,
      todayId: '2026-11-15',
      weekStartsOn: 'monday',
      dismissedWeekStartId: '2026-11-09',
    }).show,
    false,
  );

  // Existing AI response this week suppresses it
  assert.equal(
    shouldShowWeeklyReviewNudge({
      ...emptyArgs,
      todayId: '2026-11-15',
      weekStartsOn: 'monday',
      aiResponses: [
        {
          id: 'ai-w',
          weekId: '7d-2026-11-15',
          weekRange: 'Nov 9 – Nov 15',
          entryCount: 4,
          generatedPrompt: 'p',
          aiResponse: 'r',
          createdAt: localIso('2026-11-13', 10, 0),
        },
      ],
    }).show,
    false,
  );

  // Sunday week-start -> Saturday is final day of week
  assert.equal(
    shouldShowWeeklyReviewNudge({ ...emptyArgs, todayId: '2026-11-14', weekStartsOn: 'sunday' }).show,
    true,
  );
});

test('computeHistoricalPlanningInsights calculates overrun bias, peak 4h window, and late-evening caution', () => {
  const settings = {
    dailyFocusGoalMinutes: 240,
    dayBoundaryHour: 0,
    sleepBlockEnabled: true,
    sleepBlockStart: '22:30',
    sleepBlockEnd: '06:30',
  };

  const allTasks: SegmentTask[] = [
    {
      id: 'c1',
      segmentId: '',
      segmentName: '',
      dateId: '2026-11-10',
      title: 'Done 1',
      status: 'finished',
      estimatedMinutes: 30,
      actualMinutes: 45,
      createdAt: localIso('2026-11-10', 9, 0),
    },
    {
      id: 'c2',
      segmentId: '',
      segmentName: '',
      dateId: '2026-11-11',
      title: 'Done 2',
      status: 'finished',
      estimatedMinutes: 60,
      actualMinutes: 90,
      createdAt: localIso('2026-11-11', 9, 0),
    },
    {
      id: 'c3',
      segmentId: '',
      segmentName: '',
      dateId: '2026-11-11',
      title: 'Done 3',
      status: 'finished',
      estimatedMinutes: 30,
      actualMinutes: 45,
      createdAt: localIso('2026-11-11', 10, 0),
    },
    {
      id: 'ov1',
      segmentId: '',
      segmentName: '',
      dateId: '2026-11-09',
      title: 'Overdue Task',
      status: 'pending',
      estimatedMinutes: 40,
      createdAt: localIso('2026-11-09', 10, 0),
    },
    {
      id: 'today-1',
      segmentId: '',
      segmentName: '',
      dateId: '2026-11-12',
      title: 'Big Evening Spec',
      status: 'pending',
      estimatedMinutes: 90,
      createdAt: localIso('2026-11-12', 10, 0),
    },
  ];

  const sessions: FocusSession[] = [
    {
      id: 's1',
      schemaVersion: 1, uid: 'u1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', targetDurationSeconds: 5400,
      mode: 'ultradian',
      phase: 'focus',
      durationSeconds: 5400,
      startedAt: localIso('2026-11-11', 9, 0),
      endedAt: localIso('2026-11-11', 10, 30),
      completed: true,
    },
  ];

  // 21:00 -> 90m before 22:30 bedtime, while adjusted remaining work is 135m (90 * 1.5)
  const lateNow = new Date(2026, 10, 12, 21, 0, 0, 0).getTime();
  const insights = computeHistoricalPlanningInsights({
    allTasks,
    dayTasks: allTasks.filter((t) => t.dateId === '2026-11-12'),
    sessions,
    todayId: '2026-11-12',
    settings,
    now: lateNow,
  });

  assert.equal(insights.calibratedCount, 3);
  assert.equal(insights.overrunPercent, 50);
  assert.equal(insights.projectedMultiplier, 1.5);
  assert.equal(insights.adjustedRemainingMinutes, 135);
  assert.equal(insights.overdueCount, 1);
  assert.equal(insights.overdueMinutes, 40);
  assert.equal(insights.peakWindowLabel, '08:00–12:00');
  assert.equal(insights.lateEveningCaution, true);
});
