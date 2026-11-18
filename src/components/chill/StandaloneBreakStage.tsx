<<<<<<< HEAD
import { Coffee, NotebookPen, Play, Square } from 'lucide-react';
=======
import { useState } from 'react';
import { Coffee, NotebookPen, Play, Square } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
>>>>>>> 6676605a8fe84e83d7405039d27e6cdb11a47e99
import { useFocusTimer } from '@/hooks/useFocusTimer';
import { formatChillClock, validChillDuration } from '@/utils/chillTime';
import { ChillClock } from './ChillClock';
import { ChillAlertControl } from './ChillAlertControl';
import { AmbientSoundPill } from '@/components/focus/AmbientSoundPill';
<<<<<<< HEAD
import { ImmersivePopover } from '@/components/focus/ImmersivePopover';
=======
import { surfaceMotion } from '@/lib/uiMotion';
>>>>>>> 6676605a8fe84e83d7405039d27e6cdb11a47e99

export function StandaloneBreakStage() {
  const timer = useFocusTimer();
  const { chill, chillPreferences } = timer;
  const [notesOpen, setNotesOpen] = useState(false);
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
<<<<<<< HEAD
      {chill && <ImmersivePopover label="Session notes and remarks" width="448px" trigger={<><NotebookPen aria-hidden="true" className="size-3.5" />Session notes &amp; remarks</>}>
        <label className="block p-4 text-xs font-medium text-[var(--immersion-ink)]">
          Session notes &amp; remarks
          <textarea rows={3} maxLength={5000} value={chill.notes} onChange={event => timer.updateChillNotes(event.target.value)}
            className="mt-2 w-full resize-y rounded-xl border border-[var(--immersion-border)] bg-black/20 p-3 text-sm text-[var(--immersion-ink)] placeholder:text-[var(--immersion-ink-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--immersion-ink)]"
            placeholder="Insights, mindful reflections, or what to pick up next…" />
        </label>
      </ImmersivePopover>}
=======
      {chill && (
        <button
          type="button"
          className="focus-utility-pill flex items-center gap-1.5"
          aria-expanded={notesOpen}
          onClick={() => setNotesOpen(!notesOpen)}
        >
          <NotebookPen aria-hidden="true" className="size-3.5" />
          <span>Session notes &amp; remarks</span>
        </button>
      )}
>>>>>>> 6676605a8fe84e83d7405039d27e6cdb11a47e99
    </div>
    <AnimatePresence initial={false}>
      {notesOpen && chill && (
        <motion.div
          key="immersion-break-notes"
          {...surfaceMotion()}
          className="w-full max-w-md rounded-2xl border border-white/20 bg-black/40 p-3 text-left backdrop-blur-md shadow-xl dark:border-white/10 dark:bg-black/60"
        >
          <label className="block text-xs font-medium text-white/90">
            Session notes &amp; remarks
            <textarea
              rows={3}
              maxLength={5000}
              value={chill.notes}
              onChange={event => timer.updateChillNotes(event.target.value)}
              className="mt-1.5 w-full resize-y rounded-xl border border-white/20 bg-white/10 p-2.5 text-xs text-white placeholder:text-white/50 focus:outline-none focus:ring-1 focus:ring-white/60"
              placeholder="Insights, mindful reflections, or what to pick up next…"
            />
          </label>
        </motion.div>
      )}
    </AnimatePresence>
  </section>;
}
