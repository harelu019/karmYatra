import * as React from 'react';
import { ResponsivePopup as Dialog } from '@/components/ui/ResponsivePopup';
import { Minimize2 } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { beginImmersiveActivity } from '@/utils/immersiveActivity';
import { getImmersionFullscreenController } from '@/lib/platform/immersionFullscreen';
import { installZenBlackoutActivityListeners, ZEN_BLACKOUT_INACTIVITY_MS } from '@/utils/zenBlackout';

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
    const endImmersiveActivity = beginImmersiveActivity();
    return () => {
      endImmersiveActivity();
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
  const { settings, resolvedTheme } = useSettings();
  const motionEnabled = !settings.reduceMotion && !settings.performanceMode;
  const immersionTheme = settings.immersionAppearance !== 'dark' && resolvedTheme === 'light' ? 'light' : 'dark';
  const [zenBlackout, setZenBlackout] = React.useState(false);
  React.useEffect(() => {
    const controller = getImmersionFullscreenController();
    const onFullscreenChange = () => controller.syncDocumentFullscreenChange();
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      void controller.exit();
    };
  }, []);
  React.useEffect(() => {
    const controller = getImmersionFullscreenController();
    if (open && settings.immersionFullscreen) {
      void controller.enter();
    } else {
      void controller.exit();
    }
  }, [open, settings.immersionFullscreen]);
  React.useEffect(() => {
    if (!open || !settings.zenBlackoutEnabled) {
      setZenBlackout(false);
      return;
    }
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const reset = () => {
      setZenBlackout(false);
      if (timeout) clearTimeout(timeout);
      const schedule = () => {
        timeout = setTimeout(() => {
          // Keep the calm scene visible while the user interacts with a dialog stacked above Zen.
          if (document.querySelector('[role="dialog"][data-floating-layer="true"]')) {
            schedule();
            return;
          }
          setZenBlackout(true);
        }, ZEN_BLACKOUT_INACTIVITY_MS);
      };
      schedule();
    };
    reset();
    const removeListeners = installZenBlackoutActivityListeners(document, document, reset);
    return () => {
      if (timeout) clearTimeout(timeout);
      removeListeners();
      setZenBlackout(false);
    };
  }, [open, settings.zenBlackoutEnabled]);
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
          <div className="focus-immersion-cloud focus-immersion-clouds" aria-hidden="true" />
        </Dialog.Overlay>
        <Dialog.Content
          popupLayout="fullscreen"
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
            // Restore focus after the workspace becomes visible at exit completion.
            event.preventDefault();
          }}
          className="focus-immersion fixed inset-0 z-[10001] h-screen h-[100dvh] min-h-0 overflow-hidden outline-none"
        >
          <div
              data-zen-blackout="true"
              aria-hidden="true"
              className={`fixed inset-0 z-[10010] bg-black ${motionEnabled ? 'transition-opacity duration-500 ease-out' : 'transition-none'}`}
              style={{ opacity: zenBlackout ? 1 : 0, pointerEvents: zenBlackout ? 'auto' : 'none' }}
            />
          <ImmersionScene onExitComplete={() => {
            if (!open) {
              requestAnimationFrame(() => {
                if (opener.current?.isConnected && opener.current !== document.body) opener.current.focus({ preventScroll: true });
                else document.getElementById('workspace-main')?.focus({ preventScroll: true });
              });
              onExitComplete?.();
            }
          }}>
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

