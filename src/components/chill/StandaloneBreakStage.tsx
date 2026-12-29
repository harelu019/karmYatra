import { Coffee, Play, Square } from 'lucide-react';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { formatChillClock, validChillDuration } from '@/utils/chillTime';
import { ChillClock } from './ChillClock';
import { ChillAlertControl } from './ChillAlertControl';
import { AmbientSoundPill } from '@/components/focus/AmbientSoundPill';
import { ChillNotesPill } from './ChillNotesPill';

export function StandaloneBreakStage() {
  const timer = useFocusTimer();
  const { chill, chillPreferences } = timer;
  const seconds = chillPreferences.durationSeconds ?? 600;
  const countdown = (chill?.mode ?? chillPreferences.mode) === 'countdown';
  const blocked = Boolean(timer.breakStartBlockedReason) || (countdown && !validChillDuration(seconds));

  return <section className="standalone-break-immersion flex min-h-[260px] flex-1 flex-col items-center justify-center gap-6 px-4 py-7 text-center" aria-label="Standalone Break">
    <div><Coffee className="mx-auto mb-2 size-6 opacity-75" aria-hidden="true" />
      <p className="text-xs font-medium opacity-75">{countdown ? 'Countdown' : 'Count up'}</p></div>
    <div className="font-mono text-[clamp(3.25rem,min(14vw,15dvh),8rem)] font-light leading-none tracking-tight tabular-nums">
      {chill ? <ChillClock session={chill} keepRunningDuringImmersion /> : countdown ? formatChillClock(seconds) : '00:00'}
    </div>
    <div className="flex flex-wrap items-center justify-center gap-2">
      {chill ? <button type="button" className="standalone-break-primary" onClick={() => timer.stopChill(Date.now(), chill.id)}><Square className="size-4" aria-hidden="true" /> End Break</button>
        : <button type="button" className="standalone-break-primary" disabled={blocked} onClick={() => timer.startChill(chillPreferences)}><Play className="size-4" aria-hidden="true" /> Start Break</button>}
    </div>
    {!chill && timer.breakStartBlockedReason && <p role="status" className="text-xs">{timer.breakStartBlockedReason}</p>}
    {!chill && !timer.breakStartBlockedReason && timer.breakStartError && <p role="alert" className="text-xs">{timer.breakStartError}</p>}
    <div className="focus-utility-row flex flex-wrap items-center justify-center gap-2">
      <AmbientSoundPill immersive kind="break" />
      <ChillAlertControl immersive />
      {chill && <ChillNotesPill key={chill.id} notes={chill.notes} onChange={timer.updateChillNotes} immersive />}
    </div>
  </section>;
}
