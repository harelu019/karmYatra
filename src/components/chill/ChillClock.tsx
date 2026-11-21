import { useWallClock } from '@/hooks/useWallClock';
import type { ActiveChill } from '@/types/chill';
import { chillClockDisplay, formatChillOvertime } from '@/utils/chillTime';

export function ChillClock({ session }: { session: ActiveChill }) {
  const now = useWallClock(1000, true, session.startedAt);
  const { label, text } = chillClockDisplay(session, now);
  return <time role="timer" aria-label={label} className="tabular-nums">{text}</time>;
}

export function ChillOvertimeClock({ deadline }: { deadline: number }) {
  const now = useWallClock(1000, true, deadline);
  return <time role="timer" aria-label="Break overtime" className="tabular-nums">{formatChillOvertime(deadline, now)}</time>;
}
