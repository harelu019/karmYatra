import type { ActiveFocusSession, FocusPhase } from '@/types/focus';
import type { LuminaSettings } from '@/types/settings';
import type { NewFocusSessionInput } from '../useFocusSessions';
import { getElapsedSeconds } from '@/utils/activeFocusSession';
import { breakAfterFocus, focusCycleSeconds, type FocusCycleSettings } from '@/utils/focusCycleTiming';
import { finalizeHabitWork } from '@/utils/focusHabitWork';
import { accumulateTaskRun } from '@/utils/taskFocusProgress';
import {
  canRunFocusWithoutTarget,
  focusPhaseIdentity,
  hasFocusTarget,
  holdCycleBreakForReview,
  unlinkedFocusCategoryFields,
} from '@/utils/focusTimerRules';

export type FocusPhaseCompletionSettings = FocusCycleSettings &
  Pick<LuminaSettings, 'minSessionDurationSeconds' | 'autoAdvanceTimer' | 'allowUnlinkedFocus'>;

export interface FocusPhaseCompleteEventDetail {
  sessionId: string;
  phase: FocusPhase;
  startedAt: number;
  round: number;
  completedFocusCycles: number | undefined;
  nextPhase: FocusPhase;
  nextTargetSeconds: number;
  autoAdvance: boolean;
}

export interface FocusPhaseTransitionResult {
  wasFocus: boolean;
  sessionRecord?: NewFocusSessionInput;
  nextSession: ActiveFocusSession;
  persistedSession: ActiveFocusSession;
  notifyChooseTask: boolean;
  eventDetail?: FocusPhaseCompleteEventDetail;
}

export interface ComputeFocusPhaseTransitionInput {
  activeSession: ActiveFocusSession | null;
  expectedPhase: string;
  automatic: boolean;
  blocked: boolean;
  now: number;
  settings: FocusPhaseCompletionSettings;
  fallbackAttributedDayId: string;
}

/**
 * Computes the next focus/break timer transition without performing storage,
 * audio, alert, or DOM side effects so phase rules stay deterministic and testable.
 */
export function computeFocusPhaseTransition({
  activeSession,
  expectedPhase,
  automatic,
  blocked,
  now,
  settings,
  fallbackAttributedDayId,
}: ComputeFocusPhaseTransitionInput): FocusPhaseTransitionResult | null {
  if (
    !activeSession ||
    focusPhaseIdentity(activeSession) !== expectedPhase ||
    activeSession.mode === 'flow' ||
    activeSession.reviewHold ||
    blocked
  ) {
    return null;
  }

  const elapsed = getElapsedSeconds(activeSession, now);
  if (automatic && (activeSession.status !== 'running' || elapsed < activeSession.targetDurationSeconds)) {
    return null;
  }

  const wasFocus = activeSession.phase === 'focus';
  const actualSeconds = Math.round(automatic ? activeSession.targetDurationSeconds : elapsed);
  const completed = actualSeconds >= activeSession.targetDurationSeconds;

  let reviewId: string | undefined;
  let sessionRecord: NewFocusSessionInput | undefined;
  if (
    wasFocus &&
    (automatic ||
      actualSeconds >= settings.minSessionDurationSeconds ||
      (actualSeconds > 0 && finalizeHabitWork(activeSession, actualSeconds).length > 0))
  ) {
    reviewId = `focus_${activeSession.sessionId}_${activeSession.startedAt}`;
    sessionRecord = {
      recordId: reviewId,
      focusRunId: activeSession.sessionId,
      mode: activeSession.mode,
      phase: 'focus',
      startedAt: new Date(activeSession.startedAt).toISOString(),
      endedAt: new Date(now).toISOString(),
      durationSeconds: actualSeconds,
      targetDurationSeconds: activeSession.targetDurationSeconds,
      completed,
      focusCyclesCompleted: completed ? 1 : 0,
      taskId: activeSession.taskId,
      taskTitle: activeSession.taskTitle,
      segmentId: activeSession.segmentId,
      segmentName: activeSession.segmentName,
      subject: activeSession.subject,
      categoryId: activeSession.categoryId ?? null,
      attributedDayId: activeSession.attributedDayId || fallbackAttributedDayId,
      notes: activeSession.notes,
      distractions: activeSession.distractions,
    };
  }

  let nextPhase: FocusPhase = 'focus';
  let nextTargetSeconds: number;
  let nextRound = activeSession.round;
  let completedFocusCycles = (activeSession.completedFocusCycles ?? 0) + (wasFocus ? 1 : 0);
  const completedBreakCycles = (activeSession.completedBreakCycles ?? 0) + (wasFocus ? 0 : 1);

  const nextBreak = wasFocus ? breakAfterFocus(activeSession, settings) : null;
  if (nextBreak) {
    nextPhase = nextBreak.phase;
    nextTargetSeconds = nextBreak.seconds;
    nextRound = nextBreak.nextRound;
  } else {
    nextTargetSeconds = focusCycleSeconds(activeSession, settings);
    if (activeSession.phase === 'longBreak') completedFocusCycles = 0;
  }

  const shouldRun = automatic ? settings.autoAdvanceTimer : activeSession.status === 'running';
  // Evaluate target requirements against nextPhase so a finishing break does not bypass allowUnlinkedFocus.
  const canContinueFocus = canRunFocusWithoutTarget(
    { phase: nextPhase, taskId: activeSession.taskId, focusHabit: activeSession.focusHabit },
    settings.allowUnlinkedFocus,
  );
  const nextStatus = shouldRun && (nextPhase !== 'focus' || canContinueFocus) ? 'running' : 'paused';
  const isUnlinkedNextFocus = nextPhase === 'focus' && !hasFocusTarget(activeSession);

  const nextSession: ActiveFocusSession = {
    ...activeSession,
    taskRunTotals: accumulateTaskRun(activeSession, actualSeconds),
    phase: nextPhase,
    startedAt: now,
    phaseStartedAt: now,
    taskWork: [],
    habitWork: [],
    habitElapsedAtLink: 0,
    taskElapsedAtLink: 0,
    status: nextStatus,
    targetDurationSeconds: nextTargetSeconds,
    elapsedSeconds: 0,
    lastTickAt: now,
    round: nextRound,
    completedFocusCycles,
    completedBreakCycles,
    durationOverride: false,
    ...(isUnlinkedNextFocus ? unlinkedFocusCategoryFields() : {}),
  };

  return {
    wasFocus,
    sessionRecord,
    nextSession,
    persistedSession: holdCycleBreakForReview(nextSession, reviewId),
    notifyChooseTask: nextPhase === 'focus' && shouldRun && !canContinueFocus,
    eventDetail: automatic
      ? {
          sessionId: activeSession.sessionId,
          phase: activeSession.phase,
          startedAt: activeSession.startedAt,
          round: activeSession.round,
          completedFocusCycles: activeSession.completedFocusCycles,
          nextPhase,
          nextTargetSeconds,
          autoAdvance: settings.autoAdvanceTimer,
        }
      : undefined,
  };
}
