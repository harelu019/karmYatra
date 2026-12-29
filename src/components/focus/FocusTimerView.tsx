import { AlertPolicyBody, useAlertPolicy } from '@/components/alerts/AlertControl';
import { AnchoredToolPanel } from '@/components/ui/anchored-tool-panel';
import { Button } from '@/components/ui/button';
import { DialogClose } from '@/components/ui/dialog';
import { AmbientSoundPill } from './AmbientSoundPill';
import * as React from 'react';
import { AlertTriangle, Bell, BellOff, Flame, Zap, Sparkles, Sliders, X } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { canHandleFocusShortcut, shortcutMatches, shortcutPermitted, shortcutBinding, openKeyboardOverlay } from '@/hooks/useKeyboardShortcuts';
import type { FocusMode } from '@/types/focus';
import { FocusStage, openImmersion, type FocusTimer } from './FocusStage';
import { FocusNotesPill } from './FocusNotesPill';
import { CycleConfigModal } from './CycleConfigModal';
import { canChangeFocusMode } from '@/utils/focusTimerRules';
import { CssPresence } from '@/components/ui/css-motion';

const PRESETS = { pomodoro: [[25, 5], [50, 10], [45, 15]], ultradian: [[90, 20], [60, 15], [75, 15]] };
export function FocusTechniquePicker({ timer }: { timer: FocusTimer }) {
  const mode = timer.activeSession?.mode ?? timer.lastFocusMode;
  const modeChangeAllowed = canChangeFocusMode(timer.activeSession);
  return <div role="group" data-keyboard-tabs aria-label="Focus mode" className="app-glass-surface flex w-full max-w-full items-center gap-0.5 rounded-2xl border border-border/40 bg-muted/25 p-1 sm:w-fit sm:gap-1">
        {([{ id: 'pomodoro', label: 'Pomodoro', Icon: Flame }, { id: 'ultradian', label: 'Ultradian', Icon: Zap }, { id: 'flow', label: 'Flow', Icon: Sparkles }] as const).map(({ id, label, Icon }) => <button key={id} type="button" aria-pressed={mode === id} disabled={!modeChangeAllowed} onClick={() => timer.switchMode(id)} className={`relative isolate inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-2 py-1.5 text-[11px] font-semibold transition-colors sm:flex-initial sm:gap-1.5 sm:px-3 sm:py-2 sm:text-xs ${mode === id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'} disabled:opacity-40 disabled:cursor-not-allowed`}>
          {mode === id && <span aria-hidden="true" className="ui-enter-fade pointer-events-none absolute inset-0 -z-10 rounded-xl border border-border/50 bg-card/70 shadow-sm" />}
          <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />{label}</button>)}
      </div>;
}

export function FocusAlertControls({ timer, immersive = false, resting = false }: { timer: FocusTimer; immersive?: boolean; resting?: boolean }) {
  const session = timer.activeSession;
  const mode = session?.mode ?? timer.lastFocusMode;
  const showFocus = !resting;
  const showBreak = mode !== 'flow' && (!immersive || resting);
  const focusCategory = mode === 'flow' ? 'flow' : 'focus';
  const focusLabel = mode === 'flow' ? 'Flow milestone' : 'Focus alert';

  const focusPolicy = useAlertPolicy({
    category: focusCategory,
    ...(session ? { override: session.focusAlertPolicy, onOverrideChange: value => timer.updateSessionAlertPolicy('focus', value) } : {}),
  });
  const breakPolicy = useAlertPolicy({
    category: 'cycleBreak',
    ...(session ? { override: session.breakAlertPolicy, onOverrideChange: value => timer.updateSessionAlertPolicy('break', value) } : {}),
  });

  const [selectedTab, setSelectedTab] = React.useState<'focus' | 'break'>(resting ? 'break' : 'focus');
  const activeTab: 'focus' | 'break' = !showFocus ? 'break' : !showBreak ? 'focus' : selectedTab;
  const activePolicy = activeTab === 'break' ? breakPolicy : focusPolicy;
  const activeCategory = activeTab === 'break' ? 'cycleBreak' : focusCategory;
  const activeOverride = activeTab === 'break' ? session?.breakAlertPolicy : session?.focusAlertPolicy;
  const activeOnChange = session
    ? (value: typeof activeOverride) => timer.updateSessionAlertPolicy(activeTab, value ?? {})
    : undefined;

  const bothVisible = showFocus && showBreak;
  const anyEnabled = (showFocus && focusPolicy.enabled) || (showBreak && breakPolicy.enabled);
  const Icon = anyEnabled ? Bell : BellOff;
  const pillLabel = bothVisible ? 'Alerts' : showBreak ? 'Break ends' : focusLabel;
  const pillMeta = bothVisible
    ? (focusPolicy.summary === breakPolicy.summary ? focusPolicy.summary : `${focusPolicy.summary} · ${breakPolicy.summary}`)
    : showBreak ? breakPolicy.summary : focusPolicy.summary;
  const heading = bothVisible ? 'Focus & break alerts' : pillLabel;
  const description = (session ? 'Settings for this session' : 'Defaults for these alerts') + ' · ' + pillMeta;

  const trigger = (
    <>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="focus-utility-pill-label min-w-0 truncate">{pillLabel}</span>
      <span className="focus-utility-pill-meta shrink-0 text-[10px] opacity-65">{pillMeta}</span>
    </>
  );

  return (
    <AnchoredToolPanel label={heading} description={description} trigger={trigger} immersive={immersive} hideHeading hideClose alertEditor unpadded>
      <div>
        <header className="flex items-start gap-2.5 border-b border-border/70 p-3 sm:gap-3 sm:p-5">
          <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary sm:size-10">
            <Icon aria-hidden="true" className="size-4 sm:size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold sm:text-base" aria-hidden="true">{heading}</p>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground sm:text-xs" aria-hidden="true">{description}</p>
          </div>
          <DialogClose asChild>
            <Button type="button" size="icon" variant="ghost" aria-label="Close alert settings" className="size-8 shrink-0 sm:size-9">
              <X aria-hidden="true" className="size-4" />
            </Button>
          </DialogClose>
        </header>
        {bothVisible && (
          <div className="border-b border-border/60 px-3 py-1.5 sm:px-5 sm:py-2.5">
            <div role="tablist" aria-label="Alert type" className="grid grid-cols-2 gap-1 rounded-xl border border-border/60 bg-muted/40 p-1">
              {([
                { id: 'focus' as const, label: focusLabel, summary: focusPolicy.summary },
                { id: 'break' as const, label: 'Break ends', summary: breakPolicy.summary },
              ]).map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setSelectedTab(tab.id)}
                    className={`flex min-h-8 flex-col items-center justify-center gap-0 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-ring sm:min-h-9 sm:flex-row sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs ${
                      selected ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span className="whitespace-nowrap">{tab.label}</span>
                    <span className="shrink-0 text-[9.5px] font-medium opacity-65 sm:text-[10px]">{tab.summary}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <AlertPolicyBody
          key={activeTab}
          category={activeCategory}
          override={activeOverride}
          onOverrideChange={activeOnChange}
        />
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 p-2.5 sm:px-5 sm:py-3">
          <button
            type="button"
            className="rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground sm:py-1.5"
            onClick={activePolicy.reset}
          >
            {session ? 'Use category default' : 'Restore defaults'}
          </button>
          <DialogClose asChild><Button type="button" size="sm" className="h-8 px-3 text-xs sm:h-9 sm:text-sm">Done</Button></DialogClose>
        </footer>
      </div>
    </AnchoredToolPanel>
  );
}

export function FocusTimerView({ timer }: {
  timer: FocusTimer;
}) {
  const { settings, updateSetting } = useSettings();
  const [cycleOpen, setCycleOpen] = React.useState(false);
  const cyclesButtonRef = React.useRef<HTMLButtonElement>(null);
  const mode = timer.activeSession?.mode ?? timer.lastFocusMode;
  const session = timer.activeSession;
  const idle = !session || session.status === 'idle';
  const running = session?.status === 'running';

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
    const keydown = (event: KeyboardEvent) => {
      if (!settings.enableShortcuts || !canHandleFocusShortcut(event, false) || openKeyboardOverlay()) return;
      const matches = (id: string) => {
        const binding = shortcutBinding(settings.keyboardBindings, id);
        return shortcutPermitted(binding, settings.enableCharacterShortcuts) && shortcutMatches(event, binding);
      };
      if (matches('focus:toggle')) {
        event.preventDefault();
        if (event.target instanceof HTMLElement && event.target.closest('[data-focus-view-tabs]')) {
          event.target.blur();
          document.getElementById('workspace-main')?.focus({ preventScroll: true });
        }
        if (idle) timer.startTimer(); else if (running) timer.pauseTimer(); else timer.resumeTimer();
      } else if (matches('focus:zen')) { event.preventDefault(); openImmersion(); }
      else if (!idle && matches('focus:skip') && mode !== 'flow') { event.preventDefault(); timer.skipPhase(); }
      else if (!idle && matches('focus:end')) { event.preventDefault(); timer.endEarly(); }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [timer, settings.enableShortcuts, settings.enableCharacterShortcuts, settings.keyboardBindings, idle, running, mode]);
  return <div data-keyboard-focus-stage data-keyboard-primary tabIndex={-1} aria-label="Focus timer controls" className="flex min-h-0 w-full flex-1 flex-col gap-3 outline-none">
    <CssPresence open={Boolean(timer.remoteConflict)}>
      {(state) => timer.remoteConflict && (
        <div data-state={state} role="status" className="ui-presence-surface flex shrink-0 flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
          <AlertTriangle className="h-4 w-4 text-amber-500" />
          <span className="flex-1">{timer.remoteConflict.status === 'paused' ? 'Paused session' : 'Active session'} on {timer.remoteConflict.deviceLabel || 'another device'}.</span>
          <button disabled={Boolean(timer.chill || timer.remoteChill)} onClick={timer.resolveConflictAdoptRemote} className="rounded-lg border border-border px-2 py-1">{timer.remoteConflict.status === 'paused' ? 'Open paused session here' : 'Resume that'}</button>
          <button disabled={!timer.activeSession || Boolean(timer.chill || timer.remoteChill)} onClick={timer.resolveConflictOverride} className="rounded-lg bg-amber-500 px-2 py-1 text-black">Take over here</button>
        </div>
      )}
    </CssPresence>
    <div className="flex shrink-0 items-center justify-between gap-2 overflow-x-auto text-xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div key={mode} className="ui-enter-surface flex flex-nowrap items-center gap-1.5 sm:flex-wrap sm:gap-2">
        {mode === 'flow' ? (
          <>
            <span className="mr-0.5 shrink-0 text-[11px] text-muted-foreground sm:mr-1 sm:text-xs">Chime</span>
            {[0, 30, 45, 60, 90].map((minutes) => (
              <button
                key={minutes}
                type="button"
                aria-pressed={(settings.flowAlertIntervalMinutes ?? 45) === minutes}
                onClick={() => updateSetting('flowAlertIntervalMinutes', minutes)}
                className="focus-preset-neu shrink-0 whitespace-nowrap rounded-xl px-2.5 py-1 text-[11px] font-semibold tabular-nums sm:py-1.5 sm:text-xs"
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
                  className="focus-preset-neu shrink-0 whitespace-nowrap rounded-xl px-2.5 py-1 text-[11px] font-semibold tabular-nums sm:px-3 sm:py-1.5 sm:text-xs"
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
              className="focus-preset-neu inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 py-1 text-[11px] font-semibold sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-xs"
            >
              <Sliders className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              Cycles
            </button>
          </>
        )}
      </div>

    </div>
    <div className="focus-timer-surface flex min-h-0 flex-1 flex-col overflow-y-auto rounded-2xl border border-border/60 sm:rounded-3xl">
      <div key={`${mode}:${session?.phase ?? "focus"}`} className="ui-enter-surface flex min-h-[250px] w-full flex-1 sm:min-h-[275px]">
        <FocusStage timer={timer} />
      </div>
      <footer className="focus-utility-row flex shrink-0 flex-wrap items-center justify-center gap-1.5 border-t border-border/40 px-2.5 py-2 sm:gap-2 sm:px-4 sm:py-2.5">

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
