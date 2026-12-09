// Check that analysis summaries keep their expected telemetry and coaching context.

import assert from 'node:assert/strict';
import test from 'node:test';
import type { Category } from '../src/types/categories';
import type { ChillSession } from '../src/types/chill';
import type { DayRecord } from '../src/types/dayCycle';
import type { FocusSession } from '../src/types/focus';
import type { Goal } from '../src/types/goals';
import type { HabitDefinition, HabitHistory } from '../src/types/habits';
import type { Promise as UserPromise } from '../src/types/promises';
import type { SegmentTask } from '../src/types/tasks';
import type { ReflectionEntry } from '../src/hooks/useReflections';
import type { WeeklyReview } from '../src/hooks/useWeeklyReview';
import { computeAnalysisTelemetry, resolveAnalysisWindow } from '../src/utils/analysisTelemetry';
import { compileFivePillarDigest, generateCoachingPrompt, isBrutalTruthStyle } from '../src/utils/generateAnalysisPrompt';

function localIso(dateId: string, hour: number, minute = 0): string {
  const [y, m, d] = dateId.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0).toISOString();
}

const CATEGORIES: Category[] = [
  { id: 'cat-physics', name: 'Physics', color: '#7c3aed', icon: 'Atom', order: 0, isSubject: true, createdAt: '2026-01-01T00:00:00Z' },
  { id: 'cat-math', name: 'Mathematics', color: '#0d9488', icon: 'Sigma', order: 1, isSubject: true, createdAt: '2026-01-01T00:00:00Z' },
];

test('resolveAnalysisWindow aligns 7w cohorts cleanly and handles custom bounds', () => {
  const w7 = resolveAnalysisWindow({
    preset: '7w',
    todayId: '2026-11-12', // Thursday
    weekStartsOn: 'monday',
  });
  assert.equal(w7.endDateId, '2026-11-12');
  // Monday of week 2026-11-09 minus 6*7 days = 2026-09-28
  assert.equal(w7.startDateId, '2026-09-28');
  assert.equal(w7.dayCount, 46);
  assert.equal(w7.baselineDayIds.length, 46);

  const customReversed = resolveAnalysisWindow({
    preset: 'custom',
    todayId: '2026-11-12',
    customStart: '2026-11-10',
    customEnd: '2026-11-05',
  });
  assert.equal(customReversed.startDateId, '2026-11-05');
  assert.equal(customReversed.endDateId, '2026-11-10');
  assert.equal(customReversed.dayCount, 6);
});

test('computeAnalysisTelemetry aggregates all five pillars, distractions, estimates, and baseline deltas accurately', () => {
  const window = resolveAnalysisWindow({
    preset: '7w',
    todayId: '2026-11-12',
    weekStartsOn: 'monday',
  });

  const focusSessions: FocusSession[] = [
    {
      id: 'fs-1',
      schemaVersion: 1, uid: 'u1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', targetDurationSeconds: 3000,
      mode: 'pomodoro',
      phase: 'focus',
      durationSeconds: 3000,
      startedAt: localIso('2026-11-11', 9, 0),
      endedAt: localIso('2026-11-11', 9, 50),
      subject: 'cat-physics',
      taskId: 't-1',
      taskTitle: 'Electrostatics PYQs',
      rating: 4,
      completed: true,
      distractions: ['Phone notification', 'Phone notification', 'Youtube tab'],
    },
    {
      id: 'fs-2',
      schemaVersion: 1, uid: 'u1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', targetDurationSeconds: 3600,
      mode: 'ultradian',
      phase: 'focus',
      durationSeconds: 3600,
      startedAt: localIso('2026-11-12', 10, 0),
      endedAt: localIso('2026-11-12', 11, 0),
      subject: 'cat-math',
      taskId: 't-2',
      taskTitle: 'Calculus Drills',
      rating: 5,
      completed: true,
      distractions: ['Phone notification'],
    },
    // Prior baseline session (46 days earlier -> falls in baseline window)
    {
      id: 'fs-base',
      schemaVersion: 1, uid: 'u1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', targetDurationSeconds: 1800,
      mode: 'flow',
      phase: 'focus',
      durationSeconds: 1800,
      startedAt: localIso('2026-09-20', 8, 30),
      endedAt: localIso('2026-09-20', 9, 0),
      subject: 'cat-physics',
      completed: true,
      rating: 3,
    },
  ];

  const chillSessions: ChillSession[] = [
    {
      id: 'cs-1', notes: '',
      source: 'timer',
      mode: 'countdown',
      startedAt: localIso('2026-11-11', 12, 0),
      endedAt: localIso('2026-11-11', 12, 20),
      durationSeconds: 1200,
    },
  ];

  const tasks: SegmentTask[] = [
    {
      id: 't-1',
      segmentId: 'seg-am',
      segmentName: 'Morning',
      dateId: '2026-11-11',
      title: 'Electrostatics PYQs',
      status: 'finished',
      priority: 1,
      estimatedMinutes: 30,
      actualMinutes: 50,
      createdAt: localIso('2026-11-11', 8, 0),
    },
    {
      id: 't-2',
      segmentId: 'seg-am',
      segmentName: 'Morning',
      dateId: '2026-11-12',
      title: 'Calculus Drills',
      status: 'finished',
      priority: 2,
      estimatedMinutes: 60,
      actualMinutes: 55,
      createdAt: localIso('2026-11-12', 8, 0),
    },
    {
      id: 't-overdue',
      segmentId: 'seg-pm',
      segmentName: 'Evening',
      dateId: '2026-11-08',
      title: 'Revise Organic Mechanisms',
      status: 'pending',
      priority: 1,
      createdAt: localIso('2026-11-08', 17, 0),
    },
    {
      id: 't-dropped',
      segmentId: 'seg-pm',
      segmentName: 'Evening',
      dateId: '2026-11-09',
      title: 'Optional Mock Cleanup',
      status: 'dropped',
      priority: 3,
      createdAt: localIso('2026-11-09', 17, 0),
    },
  ];

  const habits: HabitDefinition[] = [
    {
      id: 'h-daily',
      name: 'Morning Walk',
      type: 'checkmark',
      schedule: { type: 'daily' },
      createdAt: '2026-09-01',
    },
    {
      id: 'h-weekly',
      name: 'Full Mock Test',
      type: 'checkmark',
      schedule: { type: 'weekly_frequency', targetCount: 2 },
      createdAt: '2026-09-01',
    },
  ];

  const habitHistory: HabitHistory = {
    '2026-11-10': { 'h-daily': { status: 'finished' }, 'h-weekly': { status: 'finished' } },
    '2026-11-11': { 'h-daily': { status: 'finished' } },
    '2026-11-12': { 'h-daily': { status: 'finished' }, 'h-weekly': { status: 'finished' } },
  };

  const goals: Goal[] = [
    {
      id: 'g-1',
      userId: 'u1',
      horizon: 'quarterly',
      term: 'short',
      title: 'Complete JEE Physics Syllabus',
      description: 'Finish PYQs + full mocks under exam timer',
      type: 'committed',
      status: 'active',
      health: 'on-track',
      currentValue: 18,
      targetValue: 25,
      progressUnit: 'chapters',
      order: 0,
      checkInNotes: [
        {
          id: 'cn-1',
          date: '2026-11-11',
          note: 'Electrostatics steady; speed improving.',
          health: 'on-track',
          createdAt: localIso('2026-11-11', 21, 0),
        },
      ],
      createdAt: localIso('2026-09-15', 10, 0),
      updatedAt: localIso('2026-11-11', 21, 0),
    },
    {
      id: 'g-2',
      userId: 'u1',
      horizon: 'yearly',
      term: 'long',
      title: 'Top Percentile Execution Habit',
      type: 'committed',
      status: 'active',
      health: 'at-risk',
      order: 1,
      createdAt: localIso('2026-08-01', 10, 0),
      updatedAt: localIso('2026-11-10', 21, 0),
    },
  ];

  const reflections: ReflectionEntry[] = [
    {
      date: '2026-11-11',
      wrong: 'Checked phone twice between Physics sets.',
      good: 'Solved 40 Electrostatics questions cleanly.',
      improve: 'Put phone in another room before 9am.',
      rating: 4,
      createdAt: localIso('2026-11-11', 22, 0),
    },
    {
      date: '2026-11-12',
      wrong: 'Started Calculus 15m late.',
      good: 'Finished 60m deep sprint rating 5.',
      improve: 'Keep exact desk setup ready tonight.',
      rating: 5,
      createdAt: localIso('2026-11-12', 20, 0),
    },
  ];

  const weeklyReviews: WeeklyReview[] = [
    {
      weekId: '2026-W46',
      weekStartDate: '2026-11-09',
      weekEndDate: '2026-11-15',
      responses: {
        bigWin: 'Held two 50+ min deep sprints cleanly',
        goalsProgress: 'Physics chapter count moved to 18/25',
        habitAdherence: 'Walk streak rebuilt',
        challenges: 'Phone notifications during midday transitions',
      },
      createdAt: localIso('2026-11-12', 19, 0),
      updatedAt: localIso('2026-11-12', 19, 0),
    },
  ];

  const dayRecords: DayRecord[] = [];

  const snapshot = computeAnalysisTelemetry({
    window,
    todayId: '2026-11-12',
    dayBoundaryHour: 4,
    weekStartsOn: 'monday',
    focusSessions,
    chillSessions,
    tasks,
    habits,
    habitHistory,
    goals,
    reflections,
    weeklyReviews,
    dayRecords,
    categories: CATEGORIES,
  });

  // Focus & Chill KPIs
  assert.equal(snapshot.kpis.focusSeconds, 6600);
  assert.equal(snapshot.kpis.chillSeconds, 1200);
  assert.equal(snapshot.deltas.focusSecondsDelta, 4800); // 6600 - 1800 baseline
  assert.equal(snapshot.focus.categories[0].name, 'Mathematics');
  assert.equal(snapshot.focus.categories[1].name, 'Physics');
  assert.equal(snapshot.focus.distractionsTotal, 4);
  assert.equal(snapshot.focus.distractions[0].label, 'Phone notification');
  assert.equal(snapshot.focus.distractions[0].count, 3);

  // Tasks & estimation
  assert.equal(snapshot.tasks.planned, 4);
  assert.equal(snapshot.tasks.finished, 2);
  assert.equal(snapshot.tasks.dropped, 1);
  assert.equal(snapshot.tasks.overduePending, 1);
  assert.equal(snapshot.tasks.estimation.calibratedCount, 2);
  assert.equal(snapshot.tasks.estimation.overrunCount, 1);

  // Goals & Reflections
  assert.equal(snapshot.goals.activeCount, 2);
  assert.equal(snapshot.goals.onTrackCount, 1);
  assert.equal(snapshot.goals.atRiskCount, 1);
  assert.equal(snapshot.reflections.daysJournaled, 2);
  assert.equal(snapshot.kpis.avgDayRating, 4.5);

  // 7 weeks cohort series
  assert.equal(snapshot.weeklySeries.length, 7);
});

test('compileFivePillarDigest and generateCoachingPrompt produce accurate zero-hallucination output across all modes including Brutal Truth', () => {
  const window = resolveAnalysisWindow({
    preset: '7d',
    todayId: '2026-11-12',
    weekStartsOn: 'monday',
  });

  const telemetry = computeAnalysisTelemetry({
    window,
    todayId: '2026-11-12',
    dayBoundaryHour: 4,
    weekStartsOn: 'monday',
    focusSessions: [
      {
        id: 'f1',
      schemaVersion: 1, uid: 'u1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', targetDurationSeconds: 1800,
        mode: 'pomodoro',
        phase: 'focus',
        durationSeconds: 1800,
        startedAt: localIso('2026-11-12', 10, 0),
        endedAt: localIso('2026-11-12', 10, 30),
        completed: true,
        distractions: ['Instagram'],
      },
    ],
    chillSessions: [],
    tasks: [],
    habits: [],
    habitHistory: {},
    goals: [
      {
        id: 'g1',
        userId: 'u1',
        horizon: 'monthly',
        term: 'short',
        title: 'Ship Deep Work Streak',
        type: 'committed',
        status: 'active',
        health: 'at-risk',
        order: 0,
        createdAt: localIso('2026-11-01', 9, 0),
        updatedAt: localIso('2026-11-12', 9, 0),
      },
    ],
    reflections: [
      {
        date: '2026-11-12',
        wrong: 'Scrolled Instagram for 20m',
        good: 'Finished 30m sprint',
        improve: 'Lock browser tabs',
        rating: 3,
        createdAt: localIso('2026-11-12', 21, 0),
      },
    ],
    weeklyReviews: [],
    categories: CATEGORIES,
  });

  const digest = compileFivePillarDigest({ telemetry, periodLabel: 'Weekly' });
  assert.match(digest.title, /^Weekly Five-Pillar Digest/);
  assert.match(digest.content, /No AI service was called/);
  assert.match(digest.content, /"Instagram" \(1×\)/);

  const promises: UserPromise[] = [
    {
      id: 'p1',
      userId: 'u1',
      title: 'Private Promise Must Stay Hidden',
      type: 'committed',
      status: 'active',
      health: 'on-track',
      order: 0,
      createdAt: localIso('2026-11-01', 9, 0),
      updatedAt: localIso('2026-11-01', 9, 0),
    },
  ];

  // Analytical default keeps promises excluded when includePromises = false
  const analytical = generateCoachingPrompt({
    telemetry,
    goals: [
      {
        id: 'g1',
        userId: 'u1',
        horizon: 'monthly',
        term: 'short',
        title: 'Ship Deep Work Streak',
        type: 'committed',
        status: 'active',
        health: 'at-risk',
        order: 0,
        createdAt: localIso('2026-11-01', 9, 0),
        updatedAt: localIso('2026-11-12', 9, 0),
      },
    ],
    promises,
    coachingStyle: 'balanced',
    includePromises: false,
  });
  assert.equal(isBrutalTruthStyle('balanced'), false);
  assert.doesNotMatch(analytical, /Private Promise Must Stay Hidden/);
  assert.match(analytical, /^# Coaching Review — Weekly direction/);
  assert.match(analytical, /Tone: Supportive\./);

  // Legacy style choices map to current analysis focus and response-tone controls.
  assert.equal(isBrutalTruthStyle('brutal_ego_check'), true);
  assert.equal(isBrutalTruthStyle('brutal_witty'), true);
  assert.equal(isBrutalTruthStyle('brutal_tough_love'), true);

  const brutalEgo = generateCoachingPrompt({
    telemetry,
    goals: [
      {
        id: 'g1',
        userId: 'u1',
        horizon: 'monthly',
        term: 'short',
        title: 'Ship Deep Work Streak',
        type: 'committed',
        status: 'active',
        health: 'at-risk',
        order: 0,
        createdAt: localIso('2026-11-01', 9, 0),
        updatedAt: localIso('2026-11-12', 9, 0),
      },
    ],
    promises,
    coachingStyle: 'brutal_ego_check',
    includePromises: true,
  });

  assert.match(brutalEgo, /^# Coaching Review — Friction/);
  assert.match(brutalEgo, /- Tone: Candid\./);
  assert.match(brutalEgo, /Then provide one Next-Step Plan/);
  assert.match(brutalEgo, /Ask one relevant follow-up question and stop/);
  assert.match(brutalEgo, /Memory is optional and provider-dependent/);
  assert.match(brutalEgo, /Private Promise Must Stay Hidden/);

  // The legacy witty choice keeps its tone and includes a supplied Core Why note.
  const brutalWitty = generateCoachingPrompt({
    telemetry,
    coachingStyle: 'brutal_witty',
    coreWhyNote: 'Proving to myself I finish what I start.',
  });
  assert.match(brutalWitty, /^# Coaching Review — Friction/);
  assert.match(brutalWitty, /- Tone: Light and witty\./);
  assert.match(brutalWitty, /Proving to myself I finish what I start\./);

  const brutalToughLove = generateCoachingPrompt({
    telemetry,
    coachingStyle: 'brutal_tough_love',
  });
  assert.match(brutalToughLove, /^# Coaching Review — Weekly direction/);
  assert.match(brutalToughLove, /- Tone: Candid\./);
});

test('computeAnalysisTelemetry groups archived categories and labels unassigned sessions Uncategorized without phantom defaults', () => {
  const window = resolveAnalysisWindow({
    preset: '7d',
    todayId: '2026-11-12',
    weekStartsOn: 'monday',
  });

  const archivedChem: Category = {
    id: 'cat-archived-chem',
    name: 'Organic Chem',
    color: '#ef4444',
    icon: 'Flame',
    order: 2,
    isSubject: true,
    createdAt: '2026-01-01T00:00:00Z',
    archivedAt: '2026-11-01T00:00:00Z',
  };

  const telemetry = computeAnalysisTelemetry({
    window,
    todayId: '2026-11-12',
    dayBoundaryHour: 4,
    weekStartsOn: 'monday',
    focusSessions: [
      {
        id: 'fs-active',
        schemaVersion: 1, uid: 'u1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', targetDurationSeconds: 1800,
        mode: 'flow', phase: 'focus', durationSeconds: 1800,
        startedAt: localIso('2026-11-12', 9, 0), endedAt: localIso('2026-11-12', 9, 30),
        categoryId: 'cat-physics', completed: true,
      },
      {
        id: 'fs-legacy-other',
        schemaVersion: 1, uid: 'u1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', targetDurationSeconds: 900,
        mode: 'flow', phase: 'focus', durationSeconds: 900,
        startedAt: localIso('2026-11-12', 10, 0), endedAt: localIso('2026-11-12', 10, 15),
        subject: 'other', completed: true,
      },
      {
        id: 'fs-archived',
        schemaVersion: 1, uid: 'u1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', targetDurationSeconds: 1200,
        mode: 'flow', phase: 'focus', durationSeconds: 1200,
        startedAt: localIso('2026-11-12', 11, 0), endedAt: localIso('2026-11-12', 11, 20),
        categoryId: 'cat-archived-chem', subject: 'Organic Chem', completed: true,
      },
    ],
    chillSessions: [],
    tasks: [],
    habits: [],
    habitHistory: {},
    goals: [],
    reflections: [],
    weeklyReviews: [],
    categories: [...CATEGORIES, archivedChem],
  });

  const names = telemetry.focus.categories.map((c) => c.name);
  assert.equal(names.includes('General'), false);
  assert.equal(names.includes('Work'), false);

  const uncat = telemetry.focus.categories.find((c) => c.kind === 'uncategorized');
  assert.ok(uncat);
  assert.equal(uncat.name, 'Uncategorized');
  assert.equal(uncat.seconds, 900);
  assert.deepEqual(uncat.sessionIds, ['fs-legacy-other']);

  const archived = telemetry.focus.categories.find((c) => c.kind === 'archived_group');
  assert.ok(archived);
  assert.equal(archived.name, 'Archived');
  assert.equal(archived.seconds, 1200);
  assert.equal(archived.archivedItems?.length, 1);
  assert.equal(archived.archivedItems?.[0].name, 'Organic Chem');
});

