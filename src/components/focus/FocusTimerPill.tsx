import type { ReactNode, PointerEventHandler } from 'react';
import { Pause, Play, Square } from 'lucide-react';

/** Shared sleek single-row capsule surface for the in-app floating timer and desktop overlay. */
export function FocusTimerPill({
  running,
  phase,
  task,
  time,
  onToggle,
  onPointerDown,
  leading,
  children,
  className = '',
  label,
  stopInstead,
  toggleDisabled,
}: {
  stopInstead?: boolean;
  toggleDisabled?: boolean;
  running: boolean;
  phase: string;
  task?: string | null;
  time: ReactNode;
  onToggle: () => void;
  onPointerDown?: PointerEventHandler<HTMLElement>;
  leading?: ReactNode;
  children?: ReactNode;
  className?: string;
  label: string;
}) {
  const statusTone = stopInstead
    ? 'bg-sky-500'
    : running
      ? 'bg-emerald-500'
      : 'bg-amber-400';

  return (
    <div
      onPointerDown={onPointerDown}
      role="region"
      aria-label={label}
      className={`flex h-13 select-none items-center gap-2.5 rounded-full border border-border/80 bg-card/95 pl-2.5 pr-2 text-foreground shadow-xl surface-tint transition-[border-color,box-shadow] duration-150 hover:border-primary/40 ${className}`}
    >
      {leading}

      <span
        className={`h-2 w-2 shrink-0 rounded-full ${statusTone}`}
        aria-hidden="true"
      />

      <div className="min-w-0 flex-1 leading-tight">
        <div className="flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
          <span className="shrink-0 font-semibold text-foreground/80">{phase}</span>
          {task && (
            <>
              <span aria-hidden="true" className="shrink-0 opacity-50">
                ·
              </span>
              <span className="truncate">{task}</span>
            </>
          )}
        </div>
        <div className="font-mono text-[17px] font-bold leading-tight tracking-tight tabular-nums text-foreground">
          {time}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          disabled={toggleDisabled}
          onClick={onToggle}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-[transform,filter] duration-150 hover:brightness-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-45"
          aria-label={
            stopInstead
              ? 'End Break'
              : running
                ? 'Pause focus timer'
                : 'Start or resume focus timer'
          }
          title={stopInstead ? 'End Break' : running ? 'Pause' : 'Start or resume'}
        >
          {stopInstead ? (
            <Square className="h-3.5 w-3.5 fill-current" />
          ) : running ? (
            <Pause className="h-3.5 w-3.5 fill-current" />
          ) : (
            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
          )}
        </button>

        {children}
      </div>
    </div>
  );
}
