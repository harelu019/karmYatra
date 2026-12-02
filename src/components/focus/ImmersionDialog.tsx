import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Minimize2 } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useSettings } from '@/context/SettingsContext';

export type ImmersionMode = 'focus' | 'cycle-break' | 'standalone-break';

const MODE_LABELS: Record<ImmersionMode, string> = {
  focus: 'Focus',
  'cycle-break': 'Session Break',
  'standalone-break': 'Break',
};

/** Stay mounted through Radix's CSS exit animation, including the background pause. */
function ImmersionScene({ children, onExitComplete }: { children: React.ReactNode; onExitComplete?: () => void }) {
  const exitComplete = React.useRef(onExitComplete);
  exitComplete.current = onExitComplete;
  React.useEffect(() => {
    document.documentElement.dataset.focusImmersive = 'true';
    return () => {
      delete document.documentElement.dataset.focusImmersive;
      exitComplete.current?.();
    };
  }, []);
  return <div className="focus-immersion-scene flex h-full min-h-0 flex-col">{children}</div>;
}

/** Unified low-resource curtain for focus, session breaks, and manual breaks. */
export function ImmersionDialog({
  open,
  onLeave,
  mode,
  children,
  onExitComplete,
}: {
  open: boolean;
  onLeave: () => void;
  mode: ImmersionMode;
  children: React.ReactNode;
  onExitComplete?: () => void;
}) {
  const opener = React.useRef<HTMLElement | null>(null);
  const content = React.useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  const { settings } = useSettings();
  const immersionTheme = settings.immersionAppearance !== 'dark' && resolvedTheme === 'light' ? 'light' : 'dark';
  const lastOpenScene = React.useRef({ mode, children });
  React.useLayoutEffect(() => {
    if (open) lastOpenScene.current = { mode, children };
  }, [open, mode, children]);
  // Radix keeps the dialog mounted during its exit animation.
  const scene = open ? { mode, children } : lastOpenScene.current;
  const resting = scene.mode !== 'focus';

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onLeave(); }}>
      <Dialog.Portal>
        <Dialog.Overlay
          data-immersion-mode={scene.mode}
          data-immersion-theme={immersionTheme}
          className="focus-immersion-backdrop fixed inset-0 z-[10000] overflow-hidden"
          aria-hidden="true"
        >
          <div className="focus-immersion-cloud focus-immersion-cloud-1" aria-hidden="true" />
          <div className="focus-immersion-cloud focus-immersion-cloud-2" aria-hidden="true" />
          <div className="focus-immersion-cloud focus-immersion-cloud-3" aria-hidden="true" />
        </Dialog.Overlay>
        <Dialog.Content
          ref={content}
          tabIndex={-1}
          data-break-immersive-overlay="true"
          data-immersion-mode={scene.mode}
          data-immersion-theme={immersionTheme}
          data-immersion-resting={resting || undefined}
          aria-describedby="immersion-hint"
          onOpenAutoFocus={(event) => {
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            event.preventDefault();
            content.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            // Immersion is opened by a shared event, so there is no Radix Trigger.
            event.preventDefault();
            if (opener.current?.isConnected && opener.current !== document.body) {
              opener.current.focus({ preventScroll: true });
            } else {
              document.getElementById('workspace-main')?.focus({ preventScroll: true });
            }
          }}
          className="focus-immersion fixed inset-0 z-[10001] h-screen h-[100dvh] min-h-0 overflow-hidden outline-none"
        >
          <ImmersionScene onExitComplete={() => { if (!open) onExitComplete?.(); }}>
            <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-[var(--immersion-border)] px-4 py-3 sm:px-8 sm:py-5">
              <Dialog.Title className="text-[10px] font-bold uppercase tracking-[.22em] text-[var(--immersion-ink-muted)]">
                {MODE_LABELS[scene.mode]}
              </Dialog.Title>
              <span className="text-[9px] font-semibold uppercase tracking-[.25em] text-[var(--immersion-ink-subtle)]">
                karmyatra.
              </span>
              <button
                type="button"
                onClick={onLeave}
                className="inline-flex items-center justify-self-end gap-2 rounded-xl border border-[var(--immersion-border)] px-3 py-2 text-xs text-[var(--immersion-ink-muted)] transition-colors hover:bg-current/5 hover:text-[var(--immersion-ink)]"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                Leave Zen
              </button>
            </header>
            {scene.children}
            <p id="immersion-hint" className="shrink-0 px-4 py-3 text-center text-[10px] text-[var(--immersion-ink-subtle)]">
              Esc leaves Zen mode. Your timer keeps its saved time.
            </p>
          </ImmersionScene>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

