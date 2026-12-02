import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ActiveChill, ChillSession } from '../src/types/chill';
import type { ActiveFocusSession, FocusSession } from '../src/types/focus';
import {
  computeTodayBreakSummary,
  computeTodayFocusSummary,
  computeTodayWakingTimelineSummary,
  msUntilNextTodayDurationMinute,
} from '../src/utils/todayDurationTotals';

const TODAY_ID = '2026-11-20';
const BOUNDARY_HOUR = 4;

function focusRecord(id: string, startIso: string, durationSeconds: number): FocusSession {
  const endIso = new Date(Date.parse(startIso) + durationSeconds * 1000).toISOString();
  return {
    id,
    uid: 'u1',
    schemaVersion: 1,
    mode: 'pomodoro',
    phase: 'focus',
    startedAt: startIso,
    endedAt: endIso,
    durationSeconds,
    targetDurationSeconds: 1500,
    completed: true,
    createdAt: endIso,
    updatedAt: endIso,
  };
}

function activeFocus(overrides: Partial<ActiveFocusSession> = {}): ActiveFocusSession {
  const start = Date.parse('2026-11-20T10:00:00');
  return {
    schemaVersion: 1,
    sessionId: 'sess_1',
    mode: 'pomodoro',
    phase: 'focus',
    status: 'running',
    startedAt: start,
    phaseStartedAt: start,
    elapsedSeconds: 0,
    targetDurationSeconds: 1500,
    lastTickAt: start,
    round: 1,
    notes: '',
    distractions: [],
    deviceId: 'dev_1',
    deviceLabel: 'Browser',
    lastHeartbeat: start,
    ...overrides,
  };
}

function chillRecord(id: string, startIso: string, durationSeconds: number): ChillSession {
  const endIso = new Date(Date.parse(startIso) + durationSeconds * 1000).toISOString();
  return {
    id,
    startedAt: startIso,
    endedAt: endIso,
    durationSeconds,
    source: 'timer',
    notes: '',
  };
}

test('computeTodayFocusSummary combines saved sessions, pending focus, and live running focus in whole minutes', () => {
  const baseStart = new Date(2026, 10, 20, 9, 0, 0).getTime();
  const saved = focusRecord('s1', new Date(baseStart).toISOString(), 25 * 60);

  const liveStart = new Date(2026, 10, 20, 10, 0, 0).getTime();
  const now = liveStart + 5 * 60_000 + 35_000; // 5m 35s elapsed live
  const running = activeFocus({
    startedAt: liveStart,
    phaseStartedAt: liveStart,
    lastTickAt: liveStart,
    status: 'running',
  });

  const summary = computeTodayFocusSummary({
    sessions: [saved],
    pendingFocusRecords: [],
    activeSession: running,
    chill: null,
    todayId: TODAY_ID,
    dayBoundaryHour: BOUNDARY_HOUR,
    now,
  });

  assert.equal(summary.status, 'running');
  assert.equal(summary.totalMinutes, 30);
  assert.equal(summary.activeSessionMinutes, 5);
  assert.equal(summary.sessionCount, 2);
});

test('computeTodayFocusSummary distinguishes paused sessions with elapsed time from prepared idle drafts', () => {
  const now = new Date(2026, 10, 20, 10, 10, 0).getTime();
  const preparedIdle = activeFocus({ status: 'paused', elapsedSeconds: 0, lastTickAt: now, startedAt: now });
  const idleSummary = computeTodayFocusSummary({
    sessions: [],
    pendingFocusRecords: [],
    activeSession: preparedIdle,
    chill: null,
    todayId: TODAY_ID,
    dayBoundaryHour: BOUNDARY_HOUR,
    now,
  });
  assert.equal(idleSummary.status, 'idle');

  const pausedMidway = activeFocus({ status: 'paused', elapsedSeconds: 185, lastTickAt: now - 60_000, startedAt: now - 245_000 });
  const pausedSummary = computeTodayFocusSummary({
    sessions: [],
    pendingFocusRecords: [],
    activeSession: pausedMidway,
    chill: null,
    todayId: TODAY_ID,
    dayBoundaryHour: BOUNDARY_HOUR,
    now,
  });
  assert.equal(pausedSummary.status, 'paused');
  assert.equal(pausedSummary.totalMinutes, 3);
  assert.equal(pausedSummary.activeSessionMinutes, 3);
});

test('computeTodayBreakSummary preserves prior saved breaks while adding live standalone Break and cycle Break', () => {
  const priorStart = new Date(2026, 10, 20, 8, 30, 0).getTime();
  const prior = chillRecord('c1', new Date(priorStart).toISOString(), 12 * 60);

  const chillStart = new Date(2026, 10, 20, 11, 0, 0).getTime();
  const now = chillStart + 4 * 60_000 + 20_000;
  const activeChill: ActiveChill = {
    id: 'chill_live',
    startedAt: chillStart,
    mode: 'count-up',
    durationSeconds: 600,
    chime: true,
    notification: false,
    notes: '',
  };

  const withChill = computeTodayBreakSummary({
    chillSessions: [prior],
    activeSession: null,
    chill: activeChill,
    todayId: TODAY_ID,
    dayBoundaryHour: BOUNDARY_HOUR,
    now,
  });
  assert.equal(withChill.status, 'running');
  assert.equal(withChill.totalMinutes, 16);
  assert.equal(withChill.activeSessionMinutes, 4);

  const cycleStart = new Date(2026, 10, 20, 11, 0, 0).getTime();
  const cycleBreak = activeFocus({
    phase: 'shortBreak',
    status: 'running',
    startedAt: cycleStart - 1500_000,
    phaseStartedAt: cycleStart,
    lastTickAt: cycleStart,
    targetDurationSeconds: 600,
  });
  const withCycleBreak = computeTodayBreakSummary({
    chillSessions: [prior],
    activeSession: cycleBreak,
    chill: null,
    todayId: TODAY_ID,
    dayBoundaryHour: BOUNDARY_HOUR,
    now,
  });
  assert.equal(withCycleBreak.status, 'running');
  assert.equal(withCycleBreak.totalMinutes, 16);
  assert.equal(withCycleBreak.activeSessionMinutes, 4);
});

test('msUntilNextTodayDurationMinute returns exact rollover delay only when a timer is running', () => {
  assert.equal(
    msUntilNextTodayDurationMinute(
      { status: 'idle', totalSeconds: 120 },
      { status: 'paused', totalSeconds: 90 },
    ),
    null,
  );
  assert.equal(
    msUntilNextTodayDurationMinute(
      { status: 'running', totalSeconds: 75 },
      { status: 'idle', totalSeconds: 0 },
    ),
    45_050,
  );
});

test('computeTodayWakingTimelineSummary calculates waking elapsed since sleep end and deduplicates overlapping focus/break intervals', () => {
  const settings = {
    dayBoundaryHour: 4,
    sleepBlockEnabled: true,
    sleepBlockStart: '23:00',
    sleepBlockEnd: '07:00',
  };

  // Before configured wake-up time (06:15): 0m elapsed, 0m untracked
  const earlyNow = new Date(2026, 10, 20, 6, 15, 0).getTime();
  const early = computeTodayWakingTimelineSummary({
    sessions: [],
    pendingFocusRecords: [],
    chillSessions: [],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    settings,
    now: earlyNow,
  });
  assert.equal(early.beforeWakeWindow, true);
  assert.equal(early.elapsedWakingMinutes, 0);
  assert.equal(early.untrackedMinutes, 0);
  assert.equal(early.dayStartHour, 7);
  assert.equal(early.dayStartMinute, 0);

  // At 10:00 (3h = 180m after 07:00 wake-up), with 50m focus + 15m break where 5m overlap
  const now10 = new Date(2026, 10, 20, 10, 0, 0).getTime();
  const focus = focusRecord('f1', new Date(2026, 10, 20, 7, 30, 0).toISOString(), 50 * 60);
  const brk = chillRecord('b1', new Date(2026, 10, 20, 8, 15, 0).toISOString(), 15 * 60); // overlaps 08:15-08:20 (5m)
  const mid = computeTodayWakingTimelineSummary({
    sessions: [focus],
    pendingFocusRecords: [],
    chillSessions: [brk],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    settings,
    now: now10,
  });
  assert.equal(mid.beforeWakeWindow, false);
  assert.equal(mid.elapsedWakingMinutes, 180);
  assert.equal(mid.trackedWakingMinutes, 60); // 50 + 15 - 5 overlap = 60m union
  assert.equal(mid.untrackedMinutes, 120);

  // With sleep block disabled, elapsed starts at dayBoundaryHour (04:00)
  const noSleep = computeTodayWakingTimelineSummary({
    sessions: [],
    pendingFocusRecords: [],
    chillSessions: [],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    settings: { ...settings, sleepBlockEnabled: false },
    now: now10,
  });
  assert.equal(noSleep.dayStartHour, 4);
  assert.equal(noSleep.elapsedWakingMinutes, 360);
  assert.equal(noSleep.untrackedMinutes, 360);
  // With explicit dayStartTime/dayEndTime, waking window remains active even when visual Sleep block is off
  const explicitWindow = computeTodayWakingTimelineSummary({
    sessions: [focus],
    pendingFocusRecords: [],
    chillSessions: [brk],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    settings: {
      dayBoundaryHour: 4,
      dayStartTime: '07:00',
      dayEndTime: '23:00',
      sleepBlockEnabled: false,
    },
    now: now10,
  });
  assert.equal(explicitWindow.dayStartHour, 7);
  assert.equal(explicitWindow.elapsedWakingMinutes, 180);
  assert.equal(explicitWindow.untrackedMinutes, 120);
});
