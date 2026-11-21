import type { ReactNode, PointerEventHandler } from 'react';
import { Pause, Play, Square } from 'lucide-react';

/** Shared timer surface for the in-app floating timer and desktop overlay. */
export function FocusTimerPill({ running, phase, task, time, onToggle, onPointerDown, leading, children, className = '', label, stopInstead, toggleDisabled }: {
  stopInstead?: boolean; toggleDisabled?: boolean; running: boolean; phase: string; task?: string | null; time: ReactNode;
  onToggle: () => void; onPointerDown?: PointerEventHandler<HTMLElement>;
  leading?: ReactNode; children?: ReactNode; className?: string; label: string;
}) {
  return <div onPointerDown={onPointerDown} aria-label={label} className={'' + (`flex select-none items-center gap-3 rounded-2xl border border-primary/35 bg-card/95 px-3 py-2.5 text-foreground shadow-2xl surface-tint ${className}`)}>
    {leading}
    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${running ? 'bg-emerald-500' : 'bg-amber-400'}`} />
    <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><span className="text-[9px] font-bold uppercase tracking-[0.15em] text-muted-foreground">{phase}</span>{task && <span className="truncate text-[10px] text-muted-foreground">{task}</span>}</div><div className="font-mono text-xl font-bold leading-tight tabular-nums">{time}</div></div>
    <button type="button" disabled={toggleDisabled} onClick={onToggle} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow transition hover:brightness-110 active:scale-95 disabled:opacity-50" aria-label={stopInstead ? 'End Break' : running ? 'Pause focus timer' : 'Start or resume focus timer'}>{stopInstead ? <Square className="h-3.5 w-3.5 fill-current" /> : running ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}</button>
    {children}
  </div>;
}
