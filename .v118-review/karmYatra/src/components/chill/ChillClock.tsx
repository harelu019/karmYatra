import { useWallClock } from '@/hooks/useWallClock';
import type { ActiveChill } from '@/types/chill';
import { chillClockDisplay, formatChillOvertime } from '@/utils/chillTime';

export function ChillClock({ session, keepRunningDuringImmersion = false }: { session: ActiveChill; keepRunningDuringImmersion?: boolean }) {
  const now = useWallClock(1000, true, session.startedAt, keepRunningDuringImmersion);
  const { label, text } = chillClockDisplay(session, now);
  return <time role="timer" aria-label={label} className={`tabular-nums ${label === 'Break overtime' ? 'break-overtime-readout' : ''}`}>{text}</time>;
}

export function ChillOvertimeClock({ deadline, plannedSeconds, keepRunningDuringImmersion = false }: { deadline: number; plannedSeconds?: number; keepRunningDuringImmersion?: boolean }) {
  const now = useWallClock(1000, true, deadline, keepRunningDuringImmersion);
  return <time role="timer" aria-label="Break overtime" className="tabular-nums">{formatChillOvertime(deadline, now, plannedSeconds)}</time>;
}
