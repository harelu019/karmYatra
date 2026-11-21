import { AlertControl } from '@/components/alerts/AlertControl';
import { AmbientSoundPill } from './AmbientSoundPill';
import * as React from 'react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import { AlertTriangle, Flame, Zap, Sparkles, Sliders } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { canHandleFocusShortcut, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import type { FocusMode } from '@/types/focus';
import { FocusStage, openImmersion, type FocusTimer } from './FocusStage';
import { FocusNotesPill } from './FocusNotesPill';
import { CycleConfigModal } from './CycleConfigModal';
import { canChangeFocusMode } from '@/utils/focusTimerRules';
import { bannerMotion } from '@/lib/uiMotion';

const PRESETS = { pomodoro: [[25, 5], [50, 10], [45, 15]], ultradian: [[90, 20], [60, 15], [75, 15]] };
export function FocusTechniquePicker({ timer }: { timer: FocusTimer }) {
  const { settings } = useSettings();
  const reduceMotion = useReducedMotion() || settings.reduceMotion;
  const techniqueGroup = React.useId();
  const mode = timer.activeSession?.mode ?? timer.lastFocusMode;
  const modeChangeAllowed = canChangeFocusMode(timer.activeSession);
  return <LayoutGroup id={techniqueGroup}><div role="group" aria-label="Focus mode" className="app-glass-surface flex w-fit max-w-full flex-wrap items-center gap-1 rounded-2xl border border-border/40 bg-muted/25 p-1">
        {([{ id: 'pomodoro', label: 'Pomodoro', Icon: Flame }, { id: 'ultradian', label: 'Ultradian', Icon: Zap }, { id: 'flow', label: 'Flow', Icon: Sparkles }] as const).map(({ id, label, Icon }) => <button key={id} type="button" aria-pressed={mode === id} disabled={!modeChangeAllowed} onClick={() => timer.switchMode(id)} className={`relative isolate inline-flex items-center gap-1.5 rounded-xl px-2 py-2 text-xs sm:px-3 font-semibold transition-colors ${mode === id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'} disabled:opacity-40 disabled:cursor-not-allowed`}>
          {mode === id && <motion.span layoutId="technique-highlight" aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 rounded-xl border border-border/50 bg-card/70 shadow-sm" transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 34 }} />}
          <Icon className="h-3.5 w-3.5 text-primary" />{label}</button>)}
      </div></LayoutGroup>;
}

export function FocusAlertControls({ timer, immersive = false, resting = false }: { timer: FocusTimer; immersive?: boolean; resting?: boolean }) {
  const session = timer.activeSession;
  const mode = session?.mode ?? timer.lastFocusMode;
  return <>
    {!resting && <AlertControl immersive={immersive} category={mode === 'flow' ? 'flow' : 'focus'} label={mode === 'flow' ? 'Flow milestone' : 'Focus alert'}
      {...(session ? { override: session.focusAlertPolicy, onOverrideChange: value => timer.updateSessionAlertPolicy('focus', value) } : {})} />}
    {mode !== 'flow' && (!immersive || resting) && <AlertControl immersive={immersive} category="cycleBreak" label="Break ends"
      {...(session ? { override: session.breakAlertPolicy, onOverrideChange: value => timer.updateSessionAlertPolicy('break', value) } : {})} />}
  </>;
}

export function FocusTimerView({ timer }: {
  timer: FocusTimer;
}) {
  const { settings, updateSetting } = useSettings();
  const systemReducedMotion = useReducedMotion();
  const reduceMotion = settings.reduceMotion || systemReducedMotion;
  const [cycleOpen, setCycleOpen] = React.useState(false);
  const cyclesButtonRef = React.useRef<HTMLButtonElement>(null);
  const mode = timer.activeSession?.mode ?? timer.lastFocusMode;
  const session = timer.activeSession;
  const idle = !session || session.status === 'idle';
  const running = session?.status === 'running';
  const modeChangeAllowed = canChangeFocusMode(session);

  const activeFocusMins = Math.round(
    (session?.focusDurationOverrideSeconds ??
      (session?.phase === 'focus' ? session.targetDurationSeconds : undefined) ??
      ((mode === 'ultradian' ? settings.ultradianFocusDuration : settings.pomodoroFocusDuration) * 60)) /
      60,
  );
  const activeRestMins = Math.round(
    (session?.breakDurationOverrideSeconds ??
      ((mode === 'ultradian' ? settings.ultradianBreakDuration : settings.pomodoroShortBreakDuration) * 60)) /
      60,
  );

  React.useEffect(() => {
    const selectMode = (event: Event) => {
      const next = (event as CustomEvent<string>).detail;
      if (next === 'pomodoro' || next === 'flow') { sessionStorage.removeItem('lumina:pending-focus-mode'); timer.switchMode(next); }
    };
    const pending = sessionStorage.getItem('lumina:pending-focus-mode');
    if (pending) selectMode(new CustomEvent('lumina:focus-mode', { detail: pending }));
    window.addEventListener('lumina:focus-mode', selectMode);
    return () => window.removeEventListener('lumina:focus-mode', selectMode);
  }, [timer.switchMode]);
  React.useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!settings.enableShortcuts || !canHandleFocusShortcut(event, false) || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const bindings = settings.keyboardBindings || {};
      if (shortcutMatches(event, bindings['focus:toggle'] || 'Space')) {
        event.preventDefault();
        if (idle) timer.startTimer(); else if (running) timer.pauseTimer(); else timer.resumeTimer();
      } else if (shortcutMatches(event, bindings['focus:zen'] || 'Z')) { event.preventDefault(); openImmersion(); }
      else if (!idle && shortcutMatches(event, bindings['focus:skip'] || 'S') && mode !== 'flow') { event.preventDefault(); timer.skipPhase(); }
      else if (!idle && shortcutMatches(event, bindings['focus:end'] || 'E')) { event.preventDefault(); timer.endEarly(); }
      else if (modeChangeAllowed && shortcutMatches(event, bindings['focus:mode'] || 'M')) { event.preventDefault(); const modes: FocusMode[] = ['pomodoro', 'ultradian', 'flow']; timer.switchMode(modes[(modes.indexOf(mode) + 1) % modes.length]); }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [timer, settings.enableShortcuts, settings.keyboardBindings, idle, running, mode, modeChangeAllowed]);
  return <div className="flex min-h-0 w-full flex-1 flex-col gap-3">
    <AnimatePresence initial={false}>
      {timer.remoteConflict && (
        <motion.div key="remote-conflict-banner" {...bannerMotion(Boolean(reduceMotion))} role="status" className="flex shrink-0 flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
          <AlertTriangle className="h-4 w-4 text-amber-500" />
          <span className="flex-1">{timer.remoteConflict.status === 'paused' ? 'Paused session' : 'Active session'} on {timer.remoteConflict.deviceLabel || 'another device'}.</span>
          <button disabled={Boolean(timer.chill || timer.remoteChill)} onClick={timer.resolveConflictAdoptRemote} className="rounded-lg border border-border px-2 py-1">{timer.remoteConflict.status === 'paused' ? 'Open paused session here' : 'Resume that'}</button>
          <button disabled={!timer.activeSession || Boolean(timer.chill || timer.remoteChill)} onClick={timer.resolveConflictOverride} className="rounded-lg bg-amber-500 px-2 py-1 text-black">Take over here</button>
        </motion.div>
      )}
    </AnimatePresence>
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-xs">
      <motion.div key={mode} initial={{ opacity: reduceMotion ? 1 : 0, y: reduceMotion ? 0 : 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduceMotion ? 0 : .2 }} className="flex flex-wrap items-center gap-2">
        {mode === 'flow' ? (
          <>
            <span className="mr-1 text-muted-foreground">Chime</span>
            {[0, 30, 45, 60, 90].map((minutes) => (
              <button
                key={minutes}
                type="button"
                aria-pressed={(settings.flowAlertIntervalMinutes ?? 45) === minutes}
                onClick={() => updateSetting('flowAlertIntervalMinutes', minutes)}
                className="focus-preset-neu rounded-xl px-2.5 py-1.5 text-xs font-semibold tabular-nums"
              >
                {minutes ? `${minutes}m` : 'Off'}
              </button>
            ))}
          </>
        ) : (
          <>
            {PRESETS[mode].map(([focus, rest]) => {
              const selected = activeFocusMins === focus && activeRestMins === rest;
              return (
                <button
                  key={focus}
                  type="button"
                  disabled={running}
                  aria-pressed={selected}
                  onClick={() => timer.setTargetDuration(focus, rest)}
                  className="focus-preset-neu rounded-xl px-3 py-1.5 text-xs font-semibold tabular-nums"
                >
                  {focus} / {rest}
                </button>
              );
            })}
            <button
              ref={cyclesButtonRef}
              type="button"
              aria-expanded={cycleOpen}
              aria-haspopup="dialog"
              onClick={() => setCycleOpen((prev) => !prev)}
              className="focus-preset-neu inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
            >
              <Sliders className="h-3.5 w-3.5" />
              Cycles
            </button>
          </>
        )}
      </motion.div>

    </div>
    <div className="focus-timer-surface flex min-h-0 flex-1 flex-col overflow-y-auto rounded-3xl border border-border/60">
      <AnimatePresence initial={false} mode="wait">
        <motion.div key={`${mode}:${session?.phase ?? "focus"}`} initial={{ opacity: 0, y: reduceMotion ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reduceMotion ? 0 : -6 }} transition={{ duration: reduceMotion ? 0 : .16, ease: [0.22, 1, 0.36, 1] }} className="flex min-h-[275px] w-full flex-1">
          <FocusStage timer={timer} />
        </motion.div>
      </AnimatePresence>
      <footer className="flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-border/40 px-4 py-2.5">

        <AmbientSoundPill />
        <FocusNotesPill timer={timer} />
        <FocusAlertControls timer={timer} />
      </footer>
    </div>
    <CycleConfigModal
      isOpen={cycleOpen}
      onClose={() => setCycleOpen(false)}
      mode={mode}
      timer={timer}
      anchorRef={cyclesButtonRef}
    />
  </div>;
}
