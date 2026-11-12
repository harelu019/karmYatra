import { useWallClock } from '@/hooks/useWallClock';
import type { ActiveChill } from '@/types/chill';
import { chillDisplaySeconds, formatChillClock } from '@/utils/chillTime';

export function ChillClock({ session }: { session: ActiveChill }) {
  const now = Math.max(session.startedAt, useWallClock(1000));
  return <time role="timer" aria-label={session.mode === 'countdown' ? 'Chill time remaining' : 'Chill time elapsed'}
    className="tabular-nums">{formatChillClock(chillDisplaySeconds(session, now))}</time>;
}
