import type { ActiveFocusSession } from '@/types/focus';

export function immersivePhaseKey(session: ActiveFocusSession | null): string {
  return session ? `${session.sessionId}:${session.phase}:${session.phaseStartedAt ?? session.startedAt}` : '';
}
