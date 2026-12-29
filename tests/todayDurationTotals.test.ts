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

test('computeTodayWakingTimelineSummary measures elapsed and untracked time from actual day start and caps at day end', () => {
  const settings = {
    dayBoundaryHour: 4,
    dayStartTime: '07:00',
    dayEndTime: '23:00',
    sleepBlockEnabled: true,
    sleepBlockStart: '23:00',
    sleepBlockEnd: '07:00',
  };

  const actualStartIso = new Date(2026, 10, 20, 8, 30, 0).toISOString();
  const now10 = new Date(2026, 10, 20, 10, 0, 0).getTime();
  const focus = focusRecord('f1', new Date(2026, 10, 20, 9, 0, 0).toISOString(), 30 * 60);

  // Started late at 08:30 (settings was 07:00); at 10:00 elapsed is 90m (not 180m), tracked is 30m, untracked is 60m
  const lateStart = computeTodayWakingTimelineSummary({
    sessions: [focus],
    pendingFocusRecords: [],
    chillSessions: [],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    settings,
    now: now10,
    actualStartTime: actualStartIso,
  });
  assert.equal(lateStart.beforeWakeWindow, false);
  assert.equal(lateStart.dayStartHour, 8);
  assert.equal(lateStart.dayStartMinute, 30);
  assert.equal(lateStart.elapsedWakingMinutes, 90);
  assert.equal(lateStart.trackedWakingMinutes, 30);
  assert.equal(lateStart.untrackedMinutes, 60);

  // When day is marked as not started, elapsed and untracked are 0 even if now is past settings wake-up
  const unstarted = computeTodayWakingTimelineSummary({
    sessions: [],
    pendingFocusRecords: [],
    chillSessions: [],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    settings,
    now: now10,
    isDayNotStarted: true,
  });
  assert.equal(unstarted.beforeWakeWindow, true);
  assert.equal(unstarted.elapsedWakingMinutes, 0);
  assert.equal(unstarted.untrackedMinutes, 0);

  // When day is closed earlier (e.g. at 21:00), at 22:00 elapsed caps at 21:00 (12.5h = 750m)
  const actualEndIso = new Date(2026, 10, 20, 21, 0, 0).toISOString();
  const now22 = new Date(2026, 10, 20, 22, 0, 0).getTime();
  const closed = computeTodayWakingTimelineSummary({
    sessions: [],
    pendingFocusRecords: [],
    chillSessions: [],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    settings,
    now: now22,
    actualStartTime: actualStartIso,
    actualEndTime: actualEndIso,
  });
  assert.equal(closed.elapsedWakingMinutes, 750);
  assert.equal(closed.isOpenOverrun, false);
});

test('open unclosed day continues tracking Focus, Break, Day Spent, and Untracked past expected bedtime and dayBoundaryHour', () => {
  const settings = {
    dayBoundaryHour: 4,
    dayStartTime: '07:00',
    dayEndTime: '23:00',
    sleepBlockEnabled: true,
    sleepBlockStart: '23:00',
    sleepBlockEnd: '07:00',
  };

  // Started Nov 20 at 09:00, still open at Nov 21 06:00 (past both 23:00 bedtime and 04:00 boundaryHour)
  const actualStartIso = new Date(2026, 10, 20, 9, 0, 0).toISOString();
  const lateFocus = focusRecord('late_f', new Date(2026, 10, 21, 4, 30, 0).toISOString(), 60 * 60); // 04:30-05:30
  const lateBreak = chillRecord('late_b', new Date(2026, 10, 21, 5, 30, 0).toISOString(), 15 * 60); // 05:30-05:45
  const nowNextMorning = new Date(2026, 10, 21, 6, 0, 0).getTime();

  const openTimeline = computeTodayWakingTimelineSummary({
    sessions: [lateFocus],
    pendingFocusRecords: [],
    chillSessions: [lateBreak],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    settings,
    now: nowNextMorning,
    actualStartTime: actualStartIso,
    isDayOpen: true,
  });
  // 21 hours = 1260m elapsed, 75m tracked (60m focus + 15m break), 1185m untracked; sleep cutout suspended
  assert.equal(openTimeline.isOpenOverrun, true);
  assert.equal(openTimeline.elapsedWakingMinutes, 21 * 60);
  assert.equal(openTimeline.trackedWakingMinutes, 75);
  assert.equal(openTimeline.untrackedMinutes, 21 * 60 - 75);

  const openFocus = computeTodayFocusSummary({
    sessions: [lateFocus],
    pendingFocusRecords: [],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    dayBoundaryHour: BOUNDARY_HOUR,
    now: nowNextMorning,
    actualStartTime: actualStartIso,
    isDayOpen: true,
  });
  assert.equal(openFocus.totalMinutes, 60);

  const openBreak = computeTodayBreakSummary({
    chillSessions: [lateBreak],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    dayBoundaryHour: BOUNDARY_HOUR,
    now: nowNextMorning,
    actualStartTime: actualStartIso,
    isDayOpen: true,
  });
  assert.equal(openBreak.totalMinutes, 15);

  // Once closed at 05:00, recorded window locks permanently at actualStart -> actualEnd (20h)
  const closedAtIso = new Date(2026, 10, 21, 5, 0, 0).toISOString();
  const lockedTimeline = computeTodayWakingTimelineSummary({
    sessions: [lateFocus],
    pendingFocusRecords: [],
    chillSessions: [lateBreak],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    settings,
    now: nowNextMorning,
    actualStartTime: actualStartIso,
    actualEndTime: closedAtIso,
    isDayOpen: false,
  });
  assert.equal(lockedTimeline.isOpenOverrun, false);
  assert.equal(lockedTimeline.effectiveEndMs, Date.parse(closedAtIso));

  const lockedFocus = computeTodayFocusSummary({
    sessions: [lateFocus],
    pendingFocusRecords: [],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    dayBoundaryHour: BOUNDARY_HOUR,
    now: nowNextMorning,
    actualStartTime: actualStartIso,
    actualEndTime: closedAtIso,
    isDayOpen: false,
  });
  // Only 04:30 -> 05:00 (30m) falls inside the locked window
  assert.equal(lockedFocus.totalMinutes, 30);

  const lockedBreak = computeTodayBreakSummary({
    chillSessions: [lateBreak],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    dayBoundaryHour: BOUNDARY_HOUR,
    now: nowNextMorning,
    actualStartTime: actualStartIso,
    actualEndTime: closedAtIso,
    isDayOpen: false,
  });
  assert.equal(lockedBreak.totalMinutes, 0);
});

test('Focus and Break align to actualStartTime and clamp safely under clock skew', () => {
  const settings = {
    dayBoundaryHour: 4,
    dayStartTime: '07:00',
    dayEndTime: '23:00',
    sleepBlockEnabled: true,
    sleepBlockStart: '23:00',
    sleepBlockEnd: '07:00',
  };

  // Day started at 10:00; an earlier 08:00-09:00 session must not inflate Focus/Break beyond Day Spent.
  const actualStartIso = new Date(2026, 10, 20, 10, 0, 0).toISOString();
  const preStartFocus = focusRecord('pre_f', new Date(2026, 10, 20, 8, 0, 0).toISOString(), 60 * 60);
  const inWindowFocus = focusRecord('in_f', new Date(2026, 10, 20, 10, 15, 0).toISOString(), 30 * 60);
  const preStartBreak = chillRecord('pre_b', new Date(2026, 10, 20, 9, 0, 0).toISOString(), 20 * 60);
  const inWindowBreak = chillRecord('in_b', new Date(2026, 10, 20, 10, 45, 0).toISOString(), 10 * 60);
  const now11 = new Date(2026, 10, 20, 11, 0, 0).getTime();

  const timeline = computeTodayWakingTimelineSummary({
    sessions: [preStartFocus, inWindowFocus],
    pendingFocusRecords: [],
    chillSessions: [preStartBreak, inWindowBreak],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    settings,
    now: now11,
    actualStartTime: actualStartIso,
    isDayOpen: true,
  });
  const focus = computeTodayFocusSummary({
    sessions: [preStartFocus, inWindowFocus],
    pendingFocusRecords: [],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    dayBoundaryHour: BOUNDARY_HOUR,
    now: now11,
    actualStartTime: actualStartIso,
    isDayOpen: true,
  });
  const brk = computeTodayBreakSummary({
    chillSessions: [preStartBreak, inWindowBreak],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    dayBoundaryHour: BOUNDARY_HOUR,
    now: now11,
    actualStartTime: actualStartIso,
    isDayOpen: true,
  });

  assert.equal(timeline.elapsedWakingMinutes, 60);
  assert.equal(focus.totalMinutes, 30);
  assert.equal(brk.totalMinutes, 10);
  assert.ok(focus.totalMinutes + brk.totalMinutes <= timeline.elapsedWakingMinutes);

  // Clock skew where `now` precedes `actualStartTime` must clamp cleanly to 0 without throwing.
  const skewNow = new Date(2026, 10, 20, 9, 30, 0).getTime();
  const skewedFocus = computeTodayFocusSummary({
    sessions: [preStartFocus, inWindowFocus],
    pendingFocusRecords: [],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    dayBoundaryHour: BOUNDARY_HOUR,
    now: skewNow,
    actualStartTime: actualStartIso,
    isDayOpen: true,
  });
  const skewedBreak = computeTodayBreakSummary({
    chillSessions: [preStartBreak, inWindowBreak],
    activeSession: null,
    chill: null,
    todayId: TODAY_ID,
    dayBoundaryHour: BOUNDARY_HOUR,
    now: skewNow,
    actualStartTime: actualStartIso,
    isDayOpen: true,
  });
  assert.equal(skewedFocus.totalMinutes, 0);
  assert.equal(skewedBreak.totalMinutes, 0);
});
