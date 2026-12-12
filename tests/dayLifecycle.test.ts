import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { DayRecord } from '../src/types/dayCycle';
import {
  getHomeDayPermissions,
  isOpenDayOverdue,
  resolveHomeDayPresentation,
  resolveStickyActiveDayId,
  selectActiveOpenDay,
} from '../src/utils/dayLifecycle';

function makeDayRecord(dateId: string, status: DayRecord['status']): DayRecord {
  return {
    id: dateId,
    dateId,
    status,
    topPriorities: [],
    createdAt: `${dateId}T07:00:00.000Z`,
    updatedAt: `${dateId}T07:00:00.000Z`,
    ...(status !== 'not_started' ? { startedAt: `${dateId}T07:05:00.000Z` } : {}),
    ...(status === 'closed' ? { endedAt: `${dateId}T22:45:00.000Z` } : {}),
  };
}

function localTimeMs(dateId: string, hour: number, minute = 0): number {
  const [y, m, d] = dateId.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0).getTime();
}

test('sticky active day stays pinned to an unclosed previous day even past midnight and boundary hour', () => {
  const dec12Open = makeDayRecord('2026-12-12', 'open');
  const openDay = selectActiveOpenDay([dec12Open], '2026-12-13');
  assert.equal(openDay?.dateId, '2026-12-12');
  assert.equal(resolveStickyActiveDayId('2026-12-13', openDay), '2026-12-12');
  assert.equal(isOpenDayOverdue('2026-12-13', openDay), true);

  const dec13Open = makeDayRecord('2026-12-13', 'open');
  // If multiple open days ever exist, prefer exact wall-clock day, otherwise latest open day.
  assert.equal(selectActiveOpenDay([dec12Open, dec13Open], '2026-12-13')?.dateId, '2026-12-13');
  assert.equal(selectActiveOpenDay([makeDayRecord('2026-12-11', 'open'), dec12Open], '2026-12-13')?.dateId, '2026-12-12');
  // Once closed, active day advances cleanly to the clock today ID.
  assert.equal(resolveStickyActiveDayId('2026-12-13', undefined), '2026-12-13');
  assert.equal(isOpenDayOverdue('2026-12-13', makeDayRecord('2026-12-12', 'closed')), false);
});

test('closed overnight summary shows ended day in read-only mode until wake-up or Start New Day Early', () => {
  const dec12Closed = makeDayRecord('2026-12-12', 'closed');
  // Dec 13 at 04:30 local time (after 04:00 dayBoundaryHour, before 07:00 dayStartTime)
  const beforeWake = resolveHomeDayPresentation({
    clockTodayId: '2026-12-13',
    dayRecords: [dec12Closed],
    dayStartTime: '07:00',
    nowMs: localTimeMs('2026-12-13', 4, 30),
  });

  assert.equal(beforeWake.phase, 'closed');
  assert.equal(beforeWake.displayDateId, '2026-12-12');
  assert.equal(beforeWake.closedSummaryRecord?.dateId, '2026-12-12');
  assert.equal(beforeWake.canStartNewDayEarly, true);
  assert.deepEqual(beforeWake.permissions, {
    canMutateTasks: false,
    canStartFocus: false,
    canToggleBlockHabits: false,
    canPlanChallenges: false,
    canScoreChallenges: false,
    canEditJournal: false,
    isReadOnlyClosed: true,
  });

  // Clicking "Start New Day Early" switches displayDateId to Dec 13 in pre-start planning mode.
  const unlockedEarly = resolveHomeDayPresentation({
    clockTodayId: '2026-12-13',
    dayRecords: [dec12Closed],
    dayStartTime: '07:00',
    nowMs: localTimeMs('2026-12-13', 4, 30),
    earlyStartUnlocked: true,
  });

  assert.equal(unlockedEarly.phase, 'not_started_ready');
  assert.equal(unlockedEarly.displayDateId, '2026-12-13');
  assert.equal(unlockedEarly.closedSummaryRecord, null);
  assert.equal(unlockedEarly.canStartNewDayEarly, false);
  assert.deepEqual(unlockedEarly.permissions, {
    canMutateTasks: false,
    canStartFocus: false,
    canToggleBlockHabits: false,
    canPlanChallenges: true,
    canScoreChallenges: false,
    canEditJournal: true,
    isReadOnlyClosed: false,
  });
});

test('same-day closure stays locked and read-only without offering Start New Day Early', () => {
  const dec12Closed = makeDayRecord('2026-12-12', 'closed');
  const closedToday = resolveHomeDayPresentation({
    clockTodayId: '2026-12-12',
    dayRecords: [dec12Closed],
    dayStartTime: '07:00',
    nowMs: localTimeMs('2026-12-12', 23, 0),
  });

  assert.equal(closedToday.phase, 'closed');
  assert.equal(closedToday.displayDateId, '2026-12-12');
  assert.equal(closedToday.canStartNewDayEarly, false);
  assert.equal(closedToday.permissions.isReadOnlyClosed, true);
  assert.equal(closedToday.permissions.canScoreChallenges, false);
  assert.equal(closedToday.permissions.canEditJournal, false);
});

test('pre-start day allows journal & challenge planning while locking outcome scoring and habit checkoffs', () => {
  const dec12Closed = makeDayRecord('2026-12-12', 'closed');
  const afterWake = resolveHomeDayPresentation({
    clockTodayId: '2026-12-13',
    dayRecords: [dec12Closed],
    dayStartTime: '07:00',
    nowMs: localTimeMs('2026-12-13', 8, 15),
  });

  assert.equal(afterWake.phase, 'not_started_ready');
  assert.equal(afterWake.displayDateId, '2026-12-13');
  assert.equal(afterWake.canStartNewDayEarly, false);
  assert.equal(afterWake.permissions.canPlanChallenges, true);
  assert.equal(afterWake.permissions.canEditJournal, true);
  assert.equal(afterWake.permissions.canScoreChallenges, false);
  assert.equal(afterWake.permissions.canToggleBlockHabits, false);

  const waitingNoYesterday = resolveHomeDayPresentation({
    clockTodayId: '2026-12-13',
    dayRecords: [],
    dayStartTime: '07:00',
    nowMs: localTimeMs('2026-12-13', 5, 30),
  });
  assert.equal(waitingNoYesterday.phase, 'not_started_waiting');
  assert.equal(waitingNoYesterday.canStartNewDayEarly, true);
  assert.deepEqual(waitingNoYesterday.permissions, getHomeDayPermissions('not_started_waiting'));
});

test('open overdue day keeps phase open and pinned to the unclosed yesterday dateId', () => {
  const dec12Open = makeDayRecord('2026-12-12', 'open');
  const overduePresentation = resolveHomeDayPresentation({
    clockTodayId: '2026-12-13',
    dayRecords: [dec12Open],
    dayStartTime: '07:00',
    nowMs: localTimeMs('2026-12-13', 9, 0),
  });

  assert.equal(overduePresentation.phase, 'open');
  assert.equal(overduePresentation.activeDayId, '2026-12-12');
  assert.equal(overduePresentation.displayDateId, '2026-12-12');
  assert.equal(overduePresentation.isYesterdayOpen, true);
  assert.equal(overduePresentation.permissions.canMutateTasks, true);
  assert.equal(overduePresentation.permissions.canStartFocus, true);
  assert.equal(overduePresentation.permissions.canToggleBlockHabits, true);
  assert.equal(overduePresentation.permissions.canScoreChallenges, true);
});

test('Home, Challenges, Journal, Drilldown, and core hooks wire sticky day & lifecycle permissions', () => {
  const home = readFileSync('src/pages/home.tsx', 'utf8');
  const challenges = readFileSync('src/components/today/TodayChallenges.tsx', 'utf8');
  const journal = readFileSync('src/components/today/TodayJournalModal.tsx', 'utf8');
  const drilldown = readFileSync('src/components/analysis/DayDrilldownModal.tsx', 'utf8');
  const closedCard = readFileSync('src/components/day/ClosedDaySummaryCard.tsx', 'utf8');
  const useTasks = readFileSync('src/hooks/useTasks.ts', 'utf8');
  const useHabits = readFileSync('src/hooks/useHabits.ts', 'utf8');
  const useFocus = readFileSync('src/hooks/useFocusSessions.ts', 'utf8');

  assert.match(home, /resolveHomeDayPresentation/);
  assert.match(home, /dateId=\{daySummaryOpen \? \(closedSummaryRecord\?\.dateId \?\? displayDateId\) : null\}/);
  assert.match(home, /readOnly=\{isTodayClosedView\}/);
  assert.match(home, /readOnly=\{permissions\.isReadOnlyClosed\}/);
  assert.match(home, /outcomesLocked=\{!permissions\.canScoreChallenges\}/);
  assert.match(home, /preStart=\{isNotStartedView\}/);
  assert.match(home, /disabled=\{!canToggleBlockHabit\}/);

  assert.match(closedCard, /Start New Day Early/);
  assert.match(challenges, /Reopen Day/);
  assert.match(challenges, /Start Today/);
  assert.match(journal, /readOnly = false/);
  assert.match(journal, /Reopen Day/);
  assert.match(drilldown, /readOnly = false/);
  assert.match(drilldown, /Reopen Day/);

  assert.match(useTasks, /useOptionalDayCycle/);
  assert.match(useHabits, /useOptionalDayCycle/);
  assert.match(useFocus, /useOptionalDayCycle/);
});
