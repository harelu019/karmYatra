import { getElapsedSeconds } from '@/utils/activeFocusSession';
import type { ActiveFocusSession } from '@/types/focus';
import type { ActiveChill } from '@/types/chill';

export type TrayFocusStatus = 'idle' | 'running' | 'paused' | 'chill';

export interface TrayFocusState {
  status: TrayFocusStatus;
  countdown: string | null;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Pure system-tray focus/break readout calculation using accumulated elapsed
 * seconds so paused and resumed sessions always display accurate durations.
 */
export function resolveTrayFocusState(
  activeSession: ActiveFocusSession | null | undefined,
  chill: ActiveChill | null | undefined,
  now: number,
): TrayFocusState {
  if (chill) {
    const remaining =
      chill.mode === 'countdown' && chill.durationSeconds
        ? Math.max(0, Math.ceil((chill.startedAt + chill.durationSeconds * 1000 - now) / 1000))
        : Math.max(0, Math.floor((now - chill.startedAt) / 1000));
    return { status: 'chill', countdown: `Break ${formatClock(remaining)}` };
  }

  if (!activeSession) {
    return { status: 'idle', countdown: null };
  }

  const status: TrayFocusStatus =
    activeSession.status === 'running'
      ? 'running'
      : activeSession.status === 'paused'
        ? 'paused'
        : 'idle';
  const elapsed = getElapsedSeconds(activeSession, now);
  const seconds =
    activeSession.phase === 'focus'
      ? Math.round(elapsed)
      : Math.max(0, Math.ceil(activeSession.targetDurationSeconds - elapsed));
  const prefix = activeSession.phase === 'focus' ? 'Focus' : 'Break';
  return { status, countdown: `${prefix} ${formatClock(seconds)}` };
}
