import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreparedFocusSession, getElapsedSeconds, readActiveSession } from '../src/utils/activeFocusSession';
import { activeFocusIntervals, focusIntervalOverlap } from '../src/utils/focusIntervals';
import { cycleBreakRecords, mergeBreakSessions } from '../src/utils/cycleBreaks';
import { recordedFocusForCalendar } from '../src/utils/recordedFocusForCalendar';
import { chillAlertTime, finishChillRecord, readActiveChill, totalChillSeconds } from '../src/utils/chillTime';
import { timerFacts, applyAlertPolicy } from '../src/lib/alerts/planner';
import { DEFAULT_SETTINGS } from '../src/lib/settingsRegistry';
import { focusSecondsWithin, getReviewDayBounds } from '../src/utils/dayReviewSummary';
import { computeAnalysisTelemetry, resolveAnalysisWindow } from '../src/utils/analysisTelemetry';
import type { FocusSession } from '../src/types/focus';

const start = new Date(2026, 10, 14, 3, 58).getTime();
const sec = (n: number) => start + n * 1000;
const timer = { ...createPreparedFocusSession({ now: start, sessionId: 'run', durationSeconds: 300,
  subject: '', attributedDayId: '2026-11-13', deviceId: 'origin', deviceLabel: 'Browser' }),
  status: 'running' as const, activeIntervals: [] };
const saved = (patch: Partial<FocusSession> = {}): FocusSession => ({ schemaVersion: 1, id: 'focus_run_start', uid: 'uid',
  mode: 'pomodoro', phase: 'focus', startedAt: new Date(start).toISOString(), endedAt: new Date(sec(240)).toISOString(),
  durationSeconds: 180, targetDurationSeconds: 300, completed: false, createdAt: '', updatedAt: '',
  activeIntervals: [{ start, end: sec(60) }, { start: sec(120), end: sec(240) }], ...patch });

test('reload restores one running interval; a paused reload never counts the wall-clock gap', () => {
  const running = readActiveSession(JSON.stringify({ ...timer, elapsedSeconds: 60, lastTickAt: sec(120),
    activeIntervals: [{ start, end: sec(60) }] }))!;
  assert.equal(getElapsedSeconds(running, sec(180)), 120);
  assert.deepEqual(activeFocusIntervals(running, sec(180)), [{ start, end: sec(60) }, { start: sec(120), end: sec(180) }]);
  const paused = readActiveSession(JSON.stringify({ ...running, status: 'paused' }))!;
  assert.equal(getElapsedSeconds(paused, sec(9000)), 60);
  assert.deepEqual(activeFocusIntervals(paused, sec(9000)), paused.activeIntervals);
  assert.equal(getElapsedSeconds(running, sec(0)), 60);
});

test('duplicate or overlapping checkpoint intervals cannot distort focus attribution at a study-day boundary', () => {
  const record = saved({ activeIntervals: [{ start, end: sec(60) }, { start, end: sec(60) },
    { start: sec(120), end: sec(240) }, { start: sec(150), end: sec(240) }] });
  const previous = getReviewDayBounds('2026-11-13', 4), current = getReviewDayBounds('2026-11-14', 4);
  assert.equal(focusIntervalOverlap(record.activeIntervals!, -Infinity, Infinity), 180);
  assert.equal(focusSecondsWithin(record, ...previous), 60);
  assert.equal(focusSecondsWithin(record, ...current), 120);
  assert.equal(focusSecondsWithin(record, ...previous) + focusSecondsWithin(record, ...current), record.durationSeconds);
  assert.equal(focusSecondsWithin(record, sec(60), sec(120)), 0);
  assert.equal(focusIntervalOverlap([{ start: NaN, end: 50 }, { start: 50, end: 0 }], 0, 100), 0);
});

test('a second checkpoint and completed save replace live cycle Break time including overtime without counting pauses', () => {
  const running = { ...timer, phase: 'shortBreak' as const, phaseStartedAt: start };
  const initial = cycleBreakRecords(running, sec(60));
  const restored = readActiveSession(JSON.stringify({ ...running, elapsedSeconds: 60, lastTickAt: sec(180),
    activeIntervals: [{ start, end: sec(60) }, { start, end: sec(60) }] }))!;
  const records = mergeBreakSessions(initial, restored, sec(1000));
  assert.equal(totalChillSeconds(records, start, sec(2000)), 880);
  assert.equal(records[0].endedAt, new Date(sec(1000)).toISOString());
  assert.equal(records[0].plannedDurationSeconds, 240);
  assert.equal(records[1].plannedDurationSeconds, 60);
  const again = mergeBreakSessions(records, restored, sec(1000));
  assert.deepEqual(again, records);
  assert.equal(totalChillSeconds([...again, ...again], start, sec(2000)), 880);
});

test('overtime countdown after restart records its full interval and independent silent alert survives legacy channels off', () => {
  const source = { id: 'break', mode: 'countdown' as const, startedAt: start, durationSeconds: 300,
    notes: 'Recover', chime: false, notification: false, alertPolicy: { soundMode: 'silent' as const } };
  const restored = readActiveChill(JSON.stringify(source))!;
  assert.equal(chillAlertTime(restored), sec(300));
  const record = finishChillRecord(restored, sec(9000))!;
  assert.equal(record.durationSeconds, 9000); assert.equal(Date.parse(record.endedAt), sec(9000));
  const facts = timerFacts('uid', null, restored, DEFAULT_SETTINGS, sec(301));
  assert.equal(facts.length, 1);
  assert.equal(applyAlertPolicy(facts[0], DEFAULT_SETTINGS)?.soundMode, 'silent');
  assert.equal(applyAlertPolicy(facts[0], DEFAULT_SETTINGS)?.systemNotification, false);
  assert.equal(chillAlertTime({ ...source, alertPolicy: undefined }), null);
});

test('saved, pending-rating and active calendar projections keep a stable record identity through saves', () => {
  const active = { ...timer, elapsedSeconds: 60, lastTickAt: sec(120), activeIntervals: [{ start, end: sec(60) }] };
  const live = recordedFocusForCalendar([], [], active, sec(180));
  assert.equal(live.length, 1); assert.equal(live[0].durationSeconds, 120);
  const pending = { ...live[0], recordId: live[0].id };
  const savedRecord = { ...live[0], rating: 5 };
  const projected = recordedFocusForCalendar([savedRecord], [pending], active, sec(180));
  assert.equal(projected.length, 1); assert.equal(projected[0].rating, 5);
  assert.equal(recordedFocusForCalendar([], [], { ...active, phase: 'shortBreak' }, sec(180)).length, 0);
});

test('analysis aggregate and daily series conserve pause-aware focus and deduplicated Break intervals', () => {
  const record = saved();
  const breakRecord = finishChillRecord({ id: 'break', mode: 'countdown', startedAt: sec(60), durationSeconds: 60,
    notes: '', chime: false, notification: false }, sec(120))!;
  const telemetry = computeAnalysisTelemetry({ window: resolveAnalysisWindow({ preset: 'custom', todayId: '2026-11-14',
    customStart: '2026-11-13', customEnd: '2026-11-14' }), todayId: '2026-11-14', dayBoundaryHour: 4, weekStartsOn: 'monday',
    focusSessions: [record], chillSessions: [breakRecord, breakRecord], tasks: [], habits: [], habitHistory: {},
    goals: [], reflections: [], weeklyReviews: [], categories: [] });
  assert.equal(telemetry.kpis.focusSeconds, 180); assert.equal(telemetry.kpis.chillSeconds, 60);
  assert.equal(telemetry.dailySeries.reduce((sum, day) => sum + day.focusSeconds, 0), telemetry.kpis.focusSeconds);
  assert.equal(telemetry.dailySeries.reduce((sum, day) => sum + day.chillSeconds, 0), telemetry.kpis.chillSeconds);
});


test('restoring corrupt interval metadata keeps the clock recoverable and cannot poison analysis', () => {
  const corrupt = readActiveSession(JSON.stringify({ ...timer, activeIntervals: 'invalid', elapsedSeconds: 60 }))!;
  assert.ok(corrupt); assert.equal(corrupt.activeIntervals, undefined);
  const duplicated = readActiveSession(JSON.stringify({ ...timer, activeIntervals: [null, { start, end: sec(60) },
    { start, end: sec(60) }, { start: sec(90), end: sec(80) }] }))!;
  assert.deepEqual(duplicated.activeIntervals, [{ start, end: sec(60) }]);
  assert.equal(getElapsedSeconds(duplicated, sec(90)), 90);
});

test('study-day bounds and pause-aware attribution conserve real seconds through both DST changes', () => {
  const old = process.env.TZ; process.env.TZ = 'America/New_York';
  try {
    for (const [day, hours] of [['2026-03-08', 23], ['2026-11-01', 25]] as const) {
      const [from, to] = getReviewDayBounds(day, 0);
      assert.equal(to - from, hours * 3600_000);
      const record = saved({ startedAt: new Date(from).toISOString(), endedAt: new Date(to).toISOString(),
        durationSeconds: hours * 3600, activeIntervals: [{ start: from, end: to }] });
      assert.equal(focusSecondsWithin(record, from, to), hours * 3600);
      let seconds = 0;
      for (let cursor = from; cursor < to; cursor += 3600_000) seconds += focusSecondsWithin(record, cursor, Math.min(to, cursor + 3600_000));
      assert.equal(seconds, record.durationSeconds);
    }
  } finally { if (old === undefined) delete process.env.TZ; else process.env.TZ = old; }
});
