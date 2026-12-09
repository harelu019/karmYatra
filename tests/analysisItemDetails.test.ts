import assert from 'node:assert/strict';
import test from 'node:test';
import type { Goal } from '../src/types/goals';
import type { DayRecord } from '../src/types/dayCycle';
import type { FocusSession } from '../src/types/focus';
import type { HabitDefinition, HabitHistory } from '../src/types/habits';
import type { SegmentTask } from '../src/types/tasks';
import { buildAnalysisChallengeDetails, buildAnalysisItemDetails } from '../src/utils/analysisItemDetails';
import { computeAnalysisTelemetry, resolveAnalysisWindow } from '../src/utils/analysisTelemetry';
import { generateCoachingPrompt } from '../src/utils/generateAnalysisPrompt';
import { createDayChallenge } from '../src/utils/dayChallenges';

const todayId = '2026-11-12';
const dayBoundaryHour = 4;
const window = resolveAnalysisWindow({ preset: 'custom', todayId, customStart: '2026-11-10', customEnd: '2026-11-13' });
const task: SegmentTask = {
  id: 't1', segmentId: '', segmentName: '', dateId: '2026-11-11',
  title: 'Specific pending task', status: 'pending', createdAt: '2026-11-10', goalId: 'g1',
  notes: 'private task text\n## New heading',
};
const habits: HabitDefinition[] = [
  { id: 'daily', name: 'Daily walk', type: 'numerical', unit: 'steps', targetAtLeast: 100, createdOnDate: '2026-11-11' },
  { id: 'weekly', name: 'Weekly lift', type: 'checkmark', schedule: { type: 'weekly_frequency', targetCount: 2 } },
  { id: 'max', name: 'Social media limit', type: 'time_based', targetOperator: 'at_most', targetFocusMinutes: 20, createdOnDate: '2026-11-11' },
];
const habitHistory: HabitHistory = {
  daily: { '2026-11-11': { status: 'pending', value: 50 }, '2026-11-12': { status: 'skipped', value: 100 } },
  weekly: { '2026-11-12': { status: 'finished' } },
  max: { '2026-11-11': { status: 'pending', value: 15 }, '2026-11-12': { status: 'pending', value: 30 } },
};
const goal: Goal = {
  id: 'g1', userId: 'u1', horizon: 'weekly', term: 'short', title: 'Specific goal',
  type: 'committed', status: 'completed', health: 'completed', order: 0,
  createdAt: '2026-11-02', updatedAt: '2026-11-12', completedAt: '2026-11-12',
  description: 'private goal description',
  checkInNotes: [
    { id: 'c1', date: '2026-11-11', createdAt: '2026-11-11', health: 'at-risk', note: 'private check-in text' },
    { id: 'c0', date: '2026-11-04', createdAt: '2026-11-04', health: 'on-track', note: 'older check-in text' },
  ],
};

test('item details honor the selected window, habit availability, outcomes, and notes consent', () => {
  const input = {
    window, todayId, dayBoundaryHour, habits, habitHistory, includeGoalLinks: true, categories: [],
    tasks: [task, { ...task, id: 'outside', dateId: '2026-11-09', title: 'Outside range' }],
    goals: [goal, { ...goal, id: 'old', title: 'Closed before range', completedAt: '2026-11-08', checkInNotes: [] }],
  };
  const detail = buildAnalysisItemDetails({ ...input, includeNotes: false });
  const lines = [...detail.tasks, ...detail.habits, ...detail.goals].join('\n');
  assert.match(lines, /2026-11-11 · "Specific pending task" · pending, past planned day · goal "Specific goal"/);
  assert.match(lines, /"Daily walk".*2026-11-11 logged, target unmet \(50 steps\).*2026-11-12 skipped/);
  assert.match(lines, /"Weekly lift" · target 2 per week · 2026-11-12 met\n/);
  assert.match(lines, /"Social media limit" · At most 20 min · 2026-11-11 met \(15 min\).*2026-11-12 logged, target unmet \(30 min\)/);
  assert.match(lines, /"Specific goal" · current status completed.*completed 2026-11-12/);
  assert.match(lines, /2026-11-11 check-in · at-risk/);
  assert.doesNotMatch(lines, /private|Outside range|Closed before range|2026-11-04|2026-11-13/);
  const verbatim = buildAnalysisItemDetails({ ...input, includeGoalLinks: false, includeNotes: true });
  assert.match(verbatim.tasks[0], /notes "private task text\\n## New heading"/);
  assert.doesNotMatch(verbatim.tasks[0], /Specific goal/);
  assert.match(verbatim.goals.join('\n'), /private goal description[\s\S]*private check-in text/);
  assert.doesNotMatch(verbatim.goals.join('\n'), /older check-in text/);
});

test('coaching export only includes item detail for enabled sources', () => {
  const telemetry = computeAnalysisTelemetry({
    window: resolveAnalysisWindow({ preset: '7w', todayId }), todayId, dayBoundaryHour, weekStartsOn: 'monday',
    tasks: [], habits, habitHistory, goals: [], categories: [], reflections: [], chillSessions: [], focusSessions: [],
  });
  const options = {
    telemetry, includeTasks: false, includeHabits: false, includeGoals: true, includeItemNotes: false,
    goals: [{ ...goal, status: 'active' as const, health: 'at-risk' as const }],
  };
  const preview = generateCoachingPrompt({
    ...options, itemDetails: { tasks: ['private exported task'], habits: ['private exported habit'], goals: ['visible goal record'] },
  });
  assert.match(preview, /## Item-level data[\s\S]*visible goal record/);
  assert.doesNotMatch(preview, /private|\| Tasks \||\| Habits % \|/);
  assert.doesNotMatch(generateCoachingPrompt(options), /## Item-level data|private/);
});

test('daily priority prompt details separate closure outcome, estimates, manual time, and Focus tracking', () => {
  const priorityTask: SegmentTask = {
    ...task, id: 'priority-task', dateId: '2026-11-11', title: 'Prepare physics notes',
    estimatedMinutes: 45, actualMinutes: 50,
  };
  const record: DayRecord = {
    id: '2026-11-11', dateId: '2026-11-11', status: 'closed', createdAt: '2026-11-11T04:00:00.000Z',
    topPriorities: ['priority-task'],
    summarySnapshot: {
      totalFocusSeconds: 1800, totalChillSeconds: 0, sessionsCount: 1, longestSessionSeconds: 1800,
      bestFocusHour: 10, focusTimePerCategory: {}, tasksPlanned: 1, tasksCompleted: 0,
      habitsCompleted: 0, habitsTotal: 0, topPrioritiesCompleted: 0, topPrioritiesTotal: 1,
    },
  };
  const focusSession = {
    phase: 'focus', durationSeconds: 1800, startedAt: '2026-11-11T06:00:00.000Z', endedAt: '2026-11-11T06:30:00.000Z',
    taskId: 'priority-task', taskAttributions: [{ taskId: 'priority-task', durationSeconds: 1800 }],
  } as FocusSession;
  const details = buildAnalysisItemDetails({
    window, todayId, dayBoundaryHour, tasks: [priorityTask], habits: [], habitHistory: {}, goals: [], categories: [],
    dayRecords: [record], focusSessions: [focusSession], includeGoalLinks: false, includeNotes: false,
  });

  assert.match(details.dailyPriorities?.join('\n') ?? '', /2026-11-11 · 1 day-start priority task · closure snapshot 0\/1 completed/);
  assert.match(details.dailyPriorities?.join('\n') ?? '', /"Prepare physics notes" · currently pending · estimate 45 min · manually recorded actual 50 min · Focus-tracked 30m/);

  const telemetry = computeAnalysisTelemetry({
    window, todayId, dayBoundaryHour, weekStartsOn: 'monday', tasks: [priorityTask], habits: [], habitHistory: {},
    goals: [], categories: [], reflections: [], chillSessions: [], focusSessions: [focusSession], dayRecords: [record],
  });
  const prompt = generateCoachingPrompt({ telemetry, includeTasks: true, itemDetails: details });
  assert.match(prompt, /### Day-start priority outcomes and time[\s\S]*closure snapshot 0\/1 completed[\s\S]*Focus-tracked 30m/);
  assert.match(prompt, /missing tracking is not zero work/);
  assert.doesNotMatch(prompt, /private task text/);
});

test('challenge export reports won, lost and open with separately controlled notes', () => {
  const base = createDayChallenge(todayId, { title: 'Limit phone use', notes: 'private challenge note' }, '2026-11-12T10:00:00Z');
  const rows = [
    { ...base, id: 'c3', title: 'Clear email', status: 'open' as const },
    { ...base, id: 'c2', dateId: '2026-11-11', title: 'Run before class', status: 'unmet' as const },
    { ...base, id: 'c1', dateId: '2026-11-10', status: 'met' as const },
  ];
  const challengeDetails = buildAnalysisChallengeDetails(rows, false);
  assert.deepEqual(challengeDetails, [
    '- 1 won · 1 lost · 1 open',
    '- 2026-11-10 · "Limit phone use" · won',
    '- 2026-11-11 · "Run before class" · lost',
    '- 2026-11-12 · "Clear email" · open',
  ]);
  assert.match(buildAnalysisChallengeDetails(rows, true).join('\n'), /private challenge note/);
  const telemetry = computeAnalysisTelemetry({
    window, todayId, dayBoundaryHour, weekStartsOn: 'monday', tasks: [], habits: [], habitHistory: {},
    goals: [], categories: [], reflections: [], chillSessions: [], focusSessions: [],
  });
  assert.match(generateCoachingPrompt({ telemetry, challengeDetails }), /## Daily challenges & outcomes[\s\S]*1 won · 1 lost · 1 open/);
  assert.doesNotMatch(generateCoachingPrompt({ telemetry }), /Run before class/);
});
