import * as React from 'react';
import { format } from 'date-fns';
import { ChevronDown, History, Redo2, RotateCcw, ShieldAlert, Undo2 } from 'lucide-react';
import { summarizeJournalSnapshot, type JournalSnapshot } from '@/lib/journalSafety';
import { cn } from '@/lib/utils';

interface JournalRecoveryToolbarProps {
  canUndo: boolean;
  canRedo: boolean;
  snapshots: readonly JournalSnapshot[];
  clearGuardPending: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onRestoreSnapshot: (snapshot: JournalSnapshot) => void;
  onRestoreLatest: () => void;
  onConfirmClear?: () => void;
  disabled?: boolean;
  compact?: boolean;
}

const REASON_LABELS: Record<JournalSnapshot['reason'], string> = {
  autosave: 'Auto-saved',
  'before-clear': 'Before clear',
  'before-method-change': 'Before method change',
  'manual-restore': 'Before restore',
  'closure-sync': 'Day Closure edit',
};

function formatSnapshotTime(iso: string): string {
  try {
    return format(new Date(iso), 'MMM d · HH:mm');
  } catch {
    return 'Earlier';
  }
}

/**
 * Shared Undo, Redo, Version History, and Accidental-Clear Recovery controls for
 * Today's Journal, Day Closure reflection, and historical Day Drilldown editing.
 */
export function JournalRecoveryToolbar({
  canUndo,
  canRedo,
  snapshots,
  clearGuardPending,
  onUndo,
  onRedo,
  onRestoreSnapshot,
  onRestoreLatest,
  onConfirmClear,
  disabled = false,
  compact = false,
}: JournalRecoveryToolbarProps) {
  const [historyOpen, setHistoryOpen] = React.useState(false);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={disabled || !canUndo}
            onClick={onUndo}
            aria-label="Undo journal edit"
            title="Undo (Ctrl/Cmd+Z)"
            className={cn(
              'neu-control touch-target-expand inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border/70 bg-background/70 px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 sm:min-h-8',
              compact && 'px-2',
            )}
          >
            <Undo2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Undo</span>
          </button>

          <button
            type="button"
            disabled={disabled || !canRedo}
            onClick={onRedo}
            aria-label="Redo journal edit"
            title="Redo (Ctrl/Cmd+Shift+Z)"
            className={cn(
              'neu-control touch-target-expand inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border/70 bg-background/70 px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 sm:min-h-8',
              compact && 'px-2',
            )}
          >
            <Redo2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Redo</span>
          </button>
        </div>

        <button
          type="button"
          disabled={disabled || snapshots.length === 0}
          aria-expanded={historyOpen}
          onClick={() => setHistoryOpen((prev) => !prev)}
          className="neu-control touch-target-expand inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border/70 bg-background/70 px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 sm:min-h-8"
        >
          <History className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="tabular-nums">History · {snapshots.length}</span>
          <ChevronDown
            className={cn('size-3.5 shrink-0 transition-transform duration-200', historyOpen && 'rotate-180')}
            aria-hidden="true"
          />
        </button>
      </div>

      {clearGuardPending && (
        <div
          role="alert"
          className="neu-panel flex flex-col gap-2.5 rounded-2xl border border-amber-500/45 bg-amber-500/12 p-3 text-xs text-foreground sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="font-semibold">Previous journal writing protected</p>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Your saved journal won’t be wiped automatically while empty. Restore what you wrote or confirm clearing it.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={disabled}
              onClick={onRestoreLatest}
              className="neu-control inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-amber-500/45 bg-amber-500/20 px-3 py-1.5 font-semibold text-amber-900 transition-colors hover:bg-amber-500/30 dark:text-amber-200"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              <span>Restore previous</span>
            </button>
            {onConfirmClear && (
              <button
                type="button"
                disabled={disabled}
                onClick={onConfirmClear}
                className="neu-control inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border/70 bg-background/80 px-3 py-1.5 font-medium text-muted-foreground transition-colors hover:text-destructive"
              >
                <span>Confirm clear</span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="ui-collapse-grid" data-state={historyOpen ? 'open' : 'closed'}>
        <div
          className="ui-collapse-grid-inner"
          aria-hidden={!historyOpen}
          ref={(el) => {
            if (el) el.inert = !historyOpen;
          }}
        >
          <div className="neu-panel space-y-1.5 rounded-2xl border border-border/60 bg-muted/25 p-2.5">
            <div className="flex items-center justify-between px-1 pb-1">
              <p className="text-[11px] font-semibold text-muted-foreground">
                Saved device snapshots ({snapshots.length})
              </p>
              <span className="text-[10px] text-muted-foreground">Tap any snapshot to restore</span>
            </div>
            {snapshots.length === 0 ? (
              <p className="px-2 py-2 text-xs text-muted-foreground">
                Snapshots appear automatically as you write or switch methods.
              </p>
            ) : (
              <ul className="max-h-48 space-y-1 overflow-y-auto pr-0.5">
                {snapshots.map((snapshot) => (
                  <li key={snapshot.id}>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        onRestoreSnapshot(snapshot);
                        setHistoryOpen(false);
                      }}
                      className="neu-control flex w-full items-start justify-between gap-2 rounded-xl border border-border/50 bg-background/70 px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-foreground">
                          {summarizeJournalSnapshot(snapshot)}
                        </p>
                        <p className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">
                          {formatSnapshotTime(snapshot.savedAt)} · {snapshot.method.name} · {REASON_LABELS[snapshot.reason] ?? 'Saved'}
                        </p>
                      </div>
                      <span className="shrink-0 self-center text-[11px] font-semibold text-primary">
                        Restore
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
