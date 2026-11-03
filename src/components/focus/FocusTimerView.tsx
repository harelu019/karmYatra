import { AmbientSoundPill } from './AmbientSoundPill';
import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, Flame, Zap, Sparkles, Sliders, Maximize2, X, Headphones, FileText, BrainCircuit } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { isTypingTarget, shortcutMatches } from '@/hooks/useKeyboardShortcuts';
import type { FocusMode } from '@/types/focus';
import { FocusStage, openImmersion, type FocusTimer } from './FocusStage';
import { FocusSoundController } from './FocusSoundController';
import { DistractionParkingLot } from './DistractionParkingLot';
import { CycleConfigModal } from './CycleConfigModal';

const PRESETS = { pomodoro: [[25, 5], [50, 10], [45, 15]], ultradian: [[90, 20], [60, 15], [75, 15]] };
export function FocusTimerView({ timer, viewSwitcher }: {
  timer: FocusTimer; viewSwitcher: React.ReactNode;
}) {
  const { settings, updateSetting } = useSettings();
  const [cycleOpen, setCycleOpen] = React.useState(false);
  const [toolsOpen, setToolsOpen] = React.useState(false);
  const mode = timer.activeSession?.mode ?? 'pomodoro';
  const session = timer.activeSession;
  const idle = !session || session.status === 'idle';
  const running = session?.status === 'running';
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
      if (!settings.enableShortcuts || event.defaultPrevented || isTypingTarget(event.target) || document.querySelector('[role="dialog"]')) return;
      if (event.code === 'Space' && event.target instanceof Element && event.target.closest('button, a, select')) return;
      const bindings = settings.keyboardBindings || {};
      if (shortcutMatches(event, bindings['focus:toggle'] || 'Space')) {
        event.preventDefault();
        if (idle) timer.startTimer(); else if (running) timer.pauseTimer(); else timer.resumeTimer();
      } else if (shortcutMatches(event, bindings['focus:zen'] || 'Z')) { event.preventDefault(); openImmersion(); }
      else if (!idle && shortcutMatches(event, bindings['focus:skip'] || 'S') && mode !== 'flow') { event.preventDefault(); timer.skipPhase(); }
      else if (!idle && shortcutMatches(event, bindings['focus:end'] || 'E')) { event.preventDefault(); timer.endEarly(); }
      else if (shortcutMatches(event, bindings['focus:mode'] || 'M')) { event.preventDefault(); const modes: FocusMode[] = ['pomodoro', 'ultradian', 'flow']; timer.switchMode(modes[(modes.indexOf(mode) + 1) % modes.length]); }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [timer, settings.enableShortcuts, settings.keyboardBindings, idle, running, mode]);
  return <div className="flex min-h-0 w-full flex-1 flex-col gap-3">
    {timer.remoteConflict && <div role="status" className="flex shrink-0 flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs"><AlertTriangle className="h-4 w-4 text-amber-500" /><span className="flex-1">Active session on {timer.remoteConflict.deviceLabel || 'another device'}.</span><button onClick={timer.resolveConflictAdoptRemote} className="rounded-lg border border-border px-2 py-1">Resume that</button><button onClick={timer.resolveConflictOverride} className="rounded-lg bg-amber-500 px-2 py-1 text-black">Take over here</button></div>}
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-2">
      {viewSwitcher}
      <div role="group" aria-label="Focus mode" className="flex max-w-full items-center gap-1 rounded-2xl border border-border/40 bg-muted/25 p-1">
        {([{ id: 'pomodoro', label: 'Pomodoro', Icon: Flame }, { id: 'ultradian', label: 'Ultradian', Icon: Zap }, { id: 'flow', label: 'Flow', Icon: Sparkles }] as const).map(({ id, label, Icon }) => <button key={id} type="button" aria-pressed={mode === id} onClick={() => timer.switchMode(id)} className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${mode === id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}><Icon className="h-3.5 w-3.5 text-primary" />{label}</button>)}
      </div>
      <button type="button" onClick={openImmersion} className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground"><Maximize2 className="h-3.5 w-3.5" />Immersion</button>
    </header>
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        {mode === 'flow' ? <><span className="mr-1 text-muted-foreground">Chime</span>{[0, 30, 45, 60, 90].map(minutes => <button key={minutes} type="button" aria-pressed={(settings.flowAlertIntervalMinutes ?? 45) === minutes} onClick={() => updateSetting('flowAlertIntervalMinutes', minutes)} className={`rounded-lg border px-2 py-1 ${settings.flowAlertIntervalMinutes === minutes ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border/40 text-muted-foreground'}`}>{minutes ? `${minutes}m` : 'Off'}</button>)}</> : <>
          {PRESETS[mode].map(([focus, rest]) => <button key={focus} type="button" disabled={running} onClick={() => timer.setTargetDuration(focus, rest)} className="rounded-lg border border-border/50 px-2.5 py-1.5 text-muted-foreground hover:bg-muted disabled:opacity-40">{focus} / {rest}</button>)}
          <button type="button" onClick={() => setCycleOpen(true)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-muted-foreground hover:bg-muted"><Sliders className="h-3.5 w-3.5" />Cycles</button>
        </>}
      </div>

    </div>
    <div className="flex min-h-0 flex-1 flex-col rounded-3xl border border-border/60 bg-card/30">
      <FocusStage timer={timer} />
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/40 px-4 py-2.5">
        <p className="hidden text-[10px] text-muted-foreground lg:block">Space · pause / resume &nbsp; Z · immersion</p>
        <AmbientSoundPill />
        <button type="button" onClick={() => setToolsOpen(true)} className="inline-flex items-center gap-2 rounded-xl border border-border/60 px-3 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground"><Headphones className="h-3.5 w-3.5" /><FileText className="h-3.5 w-3.5" /><BrainCircuit className="h-3.5 w-3.5" />Focus tools{timer.soundPlaying && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-label="Sound playing" />}</button>
      </footer>
    </div>
    <Dialog.Root open={toolsOpen} onOpenChange={setToolsOpen}><Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 surface-tint" />
      <Dialog.Content aria-describedby="focus-tools-description" className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[min(94vw,680px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-3xl border border-border bg-card p-5 sm:p-6">
        <div className="flex items-center justify-between"><Dialog.Title className="font-serif text-2xl font-semibold">Make room for focus</Dialog.Title><Dialog.Close aria-label="Close focus tools" className="rounded-lg p-2 hover:bg-muted"><X className="h-4 w-4" /></Dialog.Close></div>
        <Dialog.Description id="focus-tools-description" className="mb-5 mt-1 text-xs text-muted-foreground">Set the atmosphere, keep a note, or park a thought for later.</Dialog.Description>
        <div className="space-y-4">
          <FocusSoundController currentSound={timer.currentSound} isPlaying={timer.soundPlaying} onSelectSound={timer.setCurrentSound} onTogglePlay={timer.setSoundPlaying} />
          <label className="block rounded-2xl border border-border p-4"><span className="mb-3 block text-xs font-semibold">Session notes</span><textarea rows={4} value={session?.notes || ''} onChange={event => timer.updateNotes(event.target.value)} placeholder="Insights, references, or what to pick up next…" className="w-full resize-y rounded-xl border border-border bg-background p-3 text-sm outline-none focus:ring-1 focus:ring-primary" /></label>
          <DistractionParkingLot distractions={session?.distractions || []} onAdd={timer.addDistraction} onRemove={timer.removeDistraction} />
        </div>
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>
    <CycleConfigModal isOpen={cycleOpen} onClose={() => setCycleOpen(false)} mode={mode} timer={timer} />
  </div>;
}
