import type { ActiveFocusSession, FocusTaskTarget } from '@/types/focus';
import type { SegmentTask } from '@/types/tasks';
import { getElapsedSeconds } from './activeFocusSession';
import { breakAfterFocus, focusCycleSeconds, type FocusCycleSettings } from './focusCycleTiming';
import { normalizeFocusQueue } from './focusQueue';

export interface FocusForecastTile {
  key: string;
  from: number;
  to: number;
  title: string;
  kind: 'focus' | 'break';
}

export function forecastFocusQueue(session: ActiveFocusSession | null, settings: FocusCycleSettings,
  findTask: (id: string) => SegmentTask | undefined, now: number, end: number, nextStart = now): FocusForecastTile[] {
  if (!session?.focusQueue?.length || session.focusQueueAtEnd || now >= end) return [];
  const queue = normalizeFocusQueue(session.focusQueue);
  const currentIndex = queue.findIndex(item => item.taskId === session.taskId);
  const targets: FocusTaskTarget[] = currentIndex >= 0 ? queue.slice(currentIndex) : queue;
  if (currentIndex < 0 && session.taskId && session.taskTitle) {
    targets.unshift({ taskId: session.taskId, taskTitle: session.taskTitle });
  }

  const interval = Math.max(60, focusCycleSeconds(session, settings));
  const elapsed = getElapsedSeconds(session, now);
  const inFocus = session.phase === 'focus';
  let round = session.round;
  let remainingInPhase = session.mode === 'flow' ? Infinity : inFocus
    ? Math.max(0, (session.targetDurationSeconds || interval) - elapsed) : interval;

  let cursor = Math.max(now, nextStart, session.lastTickAt);
  const tiles: FocusForecastTile[] = [];
  const append = (seconds: number, kind: FocusForecastTile['kind'], title: string) => {
    if (seconds <= 0 || cursor >= end) return;
    const to = Math.min(end, cursor + seconds * 1000);
    tiles.push({ key: `forecast:${tiles.length}`, from: cursor, to, title, kind });
    cursor = to;
  };
  const planned = targets.flatMap(target => {
    const task = findTask(target.taskId);
    if (task ? task.status !== 'pending' || Boolean(task.deletedAt) : !target.taskId.startsWith('goal:')) return [];
    const estimate = target.targetSeconds ?? ((task?.estimatedMinutes ?? 0) * 60 || interval);
    const work = (session.queuePriorTaskSeconds?.[target.taskId] ?? 0) + (session.taskRunTotals?.[target.taskId] ?? 0)
      + (inFocus ? (session.taskWork ?? []).reduce((sum, part) =>
        sum + (part.taskId === target.taskId ? part.durationSeconds : 0), 0) : 0)
      + (inFocus && target.taskId === session.taskId ? Math.max(0, elapsed - (session.taskElapsedAtLink ?? 0)) : 0);
    const left = estimate - work;
    // If an estimate has run out, keep the pending task in the projection for the next available interval.
    return [{ title: task?.title ?? target.taskTitle, seconds: left > 0 ? left
      : Number.isFinite(remainingInPhase) && target.taskId === session.taskId && remainingInPhase > 0 ? remainingInPhase : interval }];
  });
  if (!planned.length) return [];
  if (!inFocus) append(Math.max(0, session.targetDurationSeconds - elapsed), 'break',
    session.phase === 'longBreak' ? 'Long break' : session.phase === 'recovery' ? 'Recovery break' : 'Short break');
  if (inFocus && !session.taskId && session.focusHabit && session.hasStarted) {
    const habitLeft = Math.max(0, (session.focusHabit.expectedSeconds || interval) - elapsed);
    const seconds = Math.min(remainingInPhase, habitLeft);
    append(seconds, 'focus', session.focusHabit.name);
    remainingInPhase -= seconds;
  }

  for (const task of planned) {
    let seconds = task.seconds;
    while (seconds > 0 && cursor < end) {
      if (remainingInPhase <= 0) {
        const rest = breakAfterFocus({
          mode: session.mode, round, breakDurationOverrideSeconds: session.breakDurationOverrideSeconds,
        }, settings);
        if (rest) {
          append(rest.seconds, 'break', rest.phase === 'longBreak' ? 'Long break' : rest.phase === 'recovery' ? 'Recovery break' : 'Short break');
          round = rest.nextRound;
        }
        remainingInPhase = interval;
      }
      const portion = Math.min(seconds, remainingInPhase);
      append(portion, 'focus', task.title);
      remainingInPhase -= portion;
      seconds -= portion;
    }
  }
  return tiles;
}
