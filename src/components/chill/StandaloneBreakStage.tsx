import { Coffee, NotebookPen, Play, Square } from 'lucide-react';
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { formatChillClock, validChillDuration } from '@/utils/chillTime';
import { ChillClock } from './ChillClock';
import { ChillAlertControl } from './ChillAlertControl';
import { AmbientSoundPill } from '@/components/focus/AmbientSoundPill';
import { ImmersivePopover } from '@/components/focus/ImmersivePopover';

export function StandaloneBreakStage() {
  const timer = useFocusTimer();
  const { chill, chillPreferences } = timer;
  const seconds = chillPreferences.durationSeconds ?? 600;
  const countdown = (chill?.mode ?? chillPreferences.mode) === 'countdown';
  const blocked = Boolean(timer.remoteChill || timer.remoteConflict) || (countdown && !validChillDuration(seconds));

  return <section className="standalone-break-immersion flex min-h-[260px] flex-1 flex-col items-center justify-center gap-6 px-4 py-7 text-center" aria-label="Standalone Break">
    <div><Coffee className="mx-auto mb-2 size-6 opacity-75" aria-hidden="true" />
      <p className="text-xs font-medium opacity-75">{countdown ? 'Countdown' : 'Count up'}</p></div>
    <div className="font-mono text-[clamp(3.25rem,min(14vw,15dvh),8rem)] font-light leading-none tracking-tight tabular-nums">
      {chill ? <ChillClock session={chill} /> : countdown ? formatChillClock(seconds) : '00:00'}
    </div>
    <div className="flex flex-wrap items-center justify-center gap-2">
      {chill ? <button type="button" className="standalone-break-primary" onClick={() => timer.stopChill()}><Square className="size-4" aria-hidden="true" /> Stop &amp; save</button>
        : <button type="button" className="standalone-break-primary" disabled={blocked} onClick={() => timer.startChill(chillPreferences)}><Play className="size-4" aria-hidden="true" /> Start Break</button>}
    </div>
    {timer.breakStartError && <p role="alert" className="text-xs">{timer.breakStartError}</p>}
    {timer.remoteChill && <p role="status" className="text-xs">Break is running on another device.</p>}
    {!chill && timer.completedChill && <p role="status" className="text-xs">Countdown complete. Break time saved.</p>}
    <div className="flex flex-wrap items-center justify-center gap-2">
      <AmbientSoundPill immersive kind="break" />
      <ChillAlertControl immersive />
      {chill && <ImmersivePopover label="Session notes and remarks" width="448px" trigger={<><NotebookPen aria-hidden="true" className="size-3.5" />Session notes &amp; remarks</>}>
        <label className="block p-4 text-xs font-medium text-[var(--immersion-ink)]">
          Session notes &amp; remarks
          <textarea rows={3} maxLength={5000} value={chill.notes} onChange={event => timer.updateChillNotes(event.target.value)}
            className="mt-2 w-full resize-y rounded-xl border border-[var(--immersion-border)] bg-black/20 p-3 text-sm text-[var(--immersion-ink)] placeholder:text-[var(--immersion-ink-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--immersion-ink)]"
            placeholder="Insights, mindful reflections, or what to pick up next…" />
        </label>
      </ImmersivePopover>}
    </div>
  </section>;
}
