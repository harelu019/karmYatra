import { useEffect, useMemo, useRef, useState } from 'react';
import { FocusTaskPicker } from './FocusTaskPicker';
import { BrandIcon } from '@/components/BrandIcon';
import { Coffee, Pause, Play, RotateCcw, SkipForward, Plus, Minus, StopCircle } from 'lucide-react';
import { useFocusTimer, useFocusTimerDisplay } from '@/hooks/useFocusTimer';
import { useSettings } from '@/context/SettingsContext';
import { useWallClock } from '@/hooks/useWallClock';
import { formatDigitalTimer } from '@/utils/focusTime';
import { formatBreakOvertime } from '@/utils/chillTime';
import { canChangeFocusMode } from '@/utils/focusTimerRules';
import { useImmersiveActive } from '@/hooks/useImmersiveActive';

export type FocusTimer = ReturnType<typeof useFocusTimer>;
export type ImmersionRequest = 'focus' | 'standalone-break';
export function openImmersion(mode: ImmersionRequest = 'focus') { window.dispatchEvent(new CustomEvent('karmyatra:open-immersion', { detail: mode })); }

function FocusClockReadout({ flow, resting, targetSeconds, immersive = false }: { flow: boolean; resting: boolean; targetSeconds: number; immersive?: boolean }) {
  const seconds = useFocusTimerDisplay(immersive);
  const breakTargetReached = resting && seconds <= 0;
  const breakOvertime = breakTargetReached ? Math.abs(seconds) : 0;
  const remaining = resting ? Math.max(0, seconds) : Math.max(0, targetSeconds - seconds);
  const progress = flow ? 0 : resting && breakTargetReached ? 100 : Math.min(100, Math.max(0, 100 * (1 - remaining / targetSeconds)));
  return <><div role="timer" aria-label={resting ? breakTargetReached ? 'Break duration plus overtime' : 'Break time remaining' : 'Focus time elapsed'} data-overtime={breakTargetReached || undefined} className={`focus-stage-digits font-mono ${breakTargetReached ? 'text-[clamp(22px,min(6vw,8dvh),64px)]' : 'text-[clamp(42px,min(12vw,13dvh),112px)]'} font-light leading-none tabular-nums tracking-tighter ${breakTargetReached ? (immersive ? 'text-[var(--immersion-overtime,#fcd34d)]' : 'text-amber-600 dark:text-amber-400') : ''}`}>{breakTargetReached ? formatBreakOvertime(targetSeconds, breakOvertime) : formatDigitalTimer(seconds)}</div>
    {!flow && !resting && <p className={`mt-2 text-xs font-medium ${immersive ? 'opacity-70' : 'text-muted-foreground'}`}>{remaining > 0 ? `${formatDigitalTimer(remaining)} remaining` : 'Focus target reached · time still counting'}</p>}
    {!flow && resting && breakTargetReached && <p className={`mt-2 text-xs font-medium ${immersive ? 'text-[var(--immersion-overtime,#fcd34d)] opacity-90' : 'text-amber-600 dark:text-amber-400'}`}>Break target reached · counting overtime</p>}
    {!flow && <div role="progressbar" aria-label="Phase progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)} className="mx-auto mt-5 h-1 max-w-64 overflow-hidden rounded-full bg-current/10"><div className="h-full origin-left rounded-full bg-current opacity-60 transition-transform duration-500" style={{ transform: `scaleX(${progress / 100})` }} /></div>}</>;
}

function FocusStageControls({ timer, idle, running, resting, flow, chillRunning, reviewHold, immersive }: {
  timer: FocusTimer; idle: boolean; running: boolean; resting: boolean; flow: boolean; chillRunning: boolean; reviewHold: boolean; immersive: boolean;
}) {
  const displaySeconds = useFocusTimerDisplay(immersive);
  const breakTargetReached = resting && !idle && displaySeconds <= 0;
  if (breakTargetReached && !flow) {
    return (
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button type="button" onClick={timer.restartPhase} disabled={idle || chillRunning} aria-label="Restart phase" title="Restart phase" className="focus-stage-secondary rounded-xl border border-current/15 p-3 disabled:opacity-30"><RotateCcw className="h-4 w-4" /></button>
        <button type="button" onClick={() => running ? timer.pauseTimer() : timer.resumeTimer()} disabled={chillRunning || reviewHold} className="focus-stage-secondary inline-flex items-center gap-2 rounded-xl border border-current/15 px-4 py-3 text-xs font-semibold disabled:opacity-30">{running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}{running ? 'Pause break' : 'Resume break'}</button>
        <button type="button" data-timer-primary data-keyboard-fallback onClick={timer.skipPhase} disabled={idle || chillRunning || reviewHold} className="focus-stage-primary inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground transition-opacity motion-reduce:transition-none disabled:opacity-35"><Play className="h-4 w-4 fill-current" />Start focus</button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <button type="button" onClick={timer.restartPhase} disabled={idle || chillRunning} aria-label="Restart phase" title="Restart phase" className="focus-stage-secondary rounded-xl border border-current/15 p-3 disabled:opacity-30"><RotateCcw className="h-4 w-4" /></button>
      <button type="button" data-timer-primary data-keyboard-fallback title={chillRunning ? "End the current Break first" : undefined} onClick={() => running ? timer.pauseTimer() : idle ? timer.startTimer() : timer.resumeTimer()} disabled={chillRunning || reviewHold} className="focus-stage-primary inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground transition-opacity motion-reduce:transition-none disabled:opacity-35">{running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}{reviewHold ? 'Break waits for review' : running ? resting ? 'Pause break' : 'Pause focus' : idle ? 'Start focus' : resting ? 'Start break' : 'Resume focus'}</button>
      {!flow && <button type="button" onClick={timer.skipPhase} disabled={idle || chillRunning} aria-label={resting ? 'Skip break' : 'Next phase'} title={resting ? 'Skip break' : 'Next phase'} className="focus-stage-secondary inline-flex items-center gap-2 rounded-xl border border-current/15 p-3 text-xs font-semibold disabled:opacity-30"><SkipForward className="h-4 w-4" /><span className="hidden sm:inline">{resting ? 'Skip break' : 'Next phase'}</span></button>}
    </div>
  );
}

/** One responsive stage for the focus page and immersive focus / rest. */
export function FocusStage({ timer, immersive = false }: { timer: FocusTimer; immersive?: boolean }) {
  const { settings } = useSettings();
  const immersiveActive = useImmersiveActive();
  const screenSuspended = immersiveActive && !immersive;
  const stage = useRef<HTMLElement>(null);
  const [density, setDensity] = useState('relaxed');
  useEffect(() => {
    if (screenSuspended) return;
    const observer = new ResizeObserver(([entry]) => {
      const height = entry.contentRect.height;
      setDensity(height < 240 ? 'tight' : height < 340 ? 'compact' : height < 430 ? 'cozy' : 'relaxed');
    });
    if (stage.current) observer.observe(stage.current);
    return () => observer.disconnect();
  }, [screenSuspended]);
  const now = useWallClock(60_000, true, 0, immersive);
  const clockFormatter = useMemo(() => new Intl.DateTimeFormat(undefined, {
    hour: settings.timeFormat === '24h' ? '2-digit' : 'numeric', minute: '2-digit',
    hourCycle: settings.timeFormat === '12h' ? 'h12' : 'h23',
  }), [settings.timeFormat]);
  const clockLabel = clockFormatter.format(now);
  const session = timer.activeSession;
  const resting = Boolean(session && session.phase !== 'focus');
  const flow = (session?.mode ?? timer.lastFocusMode) === 'flow';
  const running = session?.status === 'running';
  const chillRunning = Boolean(timer.chill || timer.remoteChill);
  const idle = !session || session.status === 'idle' || (session.status !== 'running' && canChangeFocusMode(session));
  const title = resting ? 'Take a breath' : flow ? 'Find your flow' : 'One thing at a time';
  const focusCount = session?.completedFocusCycles ?? 0;
  const breakCount = session?.completedBreakCycles ?? 0;
  const total = session?.mode === 'pomodoro' ? Math.max(1, settings.pomodoroRoundsBeforeLongBreak) : 0;
  return <section ref={stage} data-density={density} aria-label={resting ? 'Break timer' : 'Focus timer'} data-resting={resting} data-immersive={immersive} className="focus-stage relative grid min-h-0 flex-1 grid-cols-1 overflow-hidden sm:grid-cols-[64px_minmax(0,1fr)_64px]">
    <aside className="relative hidden min-h-0 items-center justify-center border-r border-current/10 text-muted-foreground sm:flex">
      <time dateTime={new Date(now).toISOString()} aria-label={`Current time ${clockLabel}`} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-90 whitespace-nowrap font-mono text-2xl font-medium tabular-nums tracking-[.15em] opacity-60">{clockLabel}</time>
    </aside>
    <div className="focus-stage-content flex min-h-0 flex-col items-center justify-center gap-2.5 px-3 py-3 text-center sm:gap-[clamp(8px,2dvh,22px)] sm:px-8">
      <div className="flex w-full items-center justify-between px-1 font-mono text-[10px] tracking-[.1em] opacity-55 sm:hidden">
        <time dateTime={new Date(now).toISOString()} aria-label={`Current time ${clockLabel}`} className="tabular-nums">{clockLabel}</time>
        <span aria-hidden="true">{flow ? 'FLOW · OPEN ENDED' : `${focusCount}${total ? ` / ${total}` : ''} FOCUS · ${breakCount} BREAKS`}</span>
      </div>
      {!immersive && <div className="focus-stage-heading">
        <div className="focus-stage-emblem mx-auto mb-2 hidden h-11 w-11 items-center justify-center rounded-2xl border border-current/15 bg-current/5 sm:mb-3 sm:flex sm:h-12 sm:w-12">{resting ? <Coffee className="h-5 w-5 sm:h-6 sm:w-6" /> : <BrandIcon className="h-5 w-5 sm:h-6 sm:w-6" />}</div>
        <p className="text-[10px] font-bold uppercase tracking-[.22em] opacity-60">{resting ? session?.phase === 'longBreak' ? 'Long break' : 'Break' : flow ? 'Open-ended flow' : 'Focus'}</p>
        <h2 className="mt-1 font-serif text-lg font-semibold sm:mt-2 sm:text-[clamp(20px,3.5dvh,36px)]">{title}</h2>
      </div>}
      {!resting && <FocusTaskPicker minimal immersive={immersive} />}
      <div className="w-full max-w-md">
        <FocusClockReadout flow={flow} resting={resting} targetSeconds={session?.targetDurationSeconds || settings.pomodoroFocusDuration * 60} immersive={immersive} />
        <p className="focus-stage-hint mt-2 text-[11px] opacity-55 sm:mt-3">{
          running
            ? resting ? 'Let your attention recover.' : 'Your attention is here. That is enough.'
            : idle
              ? (settings.allowUnlinkedFocus && !session?.taskId && !session?.focusHabit ? 'Unattached focus enabled · counts under Uncategorized.' : 'Ready when you are.')
              : resting
                ? 'Break paused'
                : (settings.allowUnlinkedFocus && !session?.taskId && !session?.focusHabit ? 'Focus paused · unattached under Uncategorized.' : 'Focus paused')
        }</p>
      </div>
      <FocusStageControls timer={timer} idle={idle} running={running} resting={resting} flow={flow} chillRunning={chillRunning} reviewHold={Boolean(session?.reviewHold)} immersive={immersive} />
      {!idle && <div className="focus-stage-extra flex flex-wrap items-center justify-center gap-2 text-[11px] opacity-65 sm:gap-4">
        {!flow && <button type="button" onClick={timer.removeFiveMinutes} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-current/10"><Minus className="h-3 w-3" />5 minutes</button>}
        {!flow && <button type="button" onClick={timer.addFiveMinutes} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-current/10"><Plus className="h-3 w-3" />5 minutes</button>}
        <button type="button" onClick={timer.endEarly} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-current/10"><StopCircle className="h-3 w-3" />End session</button>
      </div>}
    </div>
    <aside aria-label={flow ? 'Flow has no scheduled cycles' : `${focusCount} focus blocks and ${breakCount} breaks completed`} className="relative hidden min-h-0 items-center justify-center border-l border-current/10 sm:flex">
      <div aria-hidden="true" className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 rotate-90 items-center gap-3 whitespace-nowrap font-mono text-xs tracking-[.12em] opacity-40">{flow ? 'FLOW · OPEN ENDED' : <><span>{focusCount}{total ? ` / ${total}` : ''} FOCUS</span><span>·</span><span>{breakCount} BREAKS</span></>}</div>
    </aside>
  </section>;
}
