import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Minimize2 } from 'lucide-react';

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

/** One interruptible curtain for manual focus and automatic breaks. */
export function ImmersionDialog({ open, onLeave, resting, children, onExitComplete }: {
  open: boolean; onLeave: () => void; resting: boolean; children: React.ReactNode; onExitComplete?: () => void;
}) {
  const opener = React.useRef<HTMLElement | null>(null);
  const content = React.useRef<HTMLDivElement>(null);
  const lastOpenScene = React.useRef({ resting, children });
  React.useLayoutEffect(() => {
    if (open) lastOpenScene.current = { resting, children };
  }, [open, resting, children]);
  // Radix keeps the dialog mounted during its exit animation.
  const scene = open ? { resting, children } : lastOpenScene.current;
  return <Dialog.Root open={open} onOpenChange={next => { if (!next) onLeave(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="focus-immersion-backdrop fixed inset-0 z-[10000] overflow-hidden" aria-hidden="true">
        <span className="focus-immersion-cloud focus-immersion-cloud-near" />
        <span className="focus-immersion-cloud focus-immersion-cloud-middle" />
        <span className="focus-immersion-cloud focus-immersion-cloud-far" />
      </Dialog.Overlay>
      <Dialog.Content ref={content} tabIndex={-1} data-break-immersive-overlay="true" data-immersion-resting={scene.resting || undefined} aria-describedby="immersion-hint"
        onOpenAutoFocus={event => {
          opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          event.preventDefault();
          content.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={event => {
          // Immersion is opened by a shared event, so there is no Radix Trigger.
          event.preventDefault();
          if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
        }}
        className="focus-immersion fixed inset-0 z-[10001] h-[100dvh] min-h-0 overflow-hidden text-white outline-none">
        <ImmersionScene onExitComplete={() => { if (!open) onExitComplete?.(); }}>
          <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-white/5 px-4 py-3 sm:px-8 sm:py-5">
            <Dialog.Title className="text-[10px] font-bold uppercase tracking-[.22em] text-white/45">{scene.resting ? 'Rest' : 'Focus'}</Dialog.Title>
            <span className="text-[9px] font-semibold uppercase tracking-[.25em] text-white/25">Karmyatra</span>
            <button type="button" onClick={onLeave} className="inline-flex items-center justify-self-end gap-2 rounded-xl border border-white/15 px-3 py-2 text-xs text-white/65 hover:bg-white/5"><Minimize2 className="h-3.5 w-3.5" />Leave immersion</button>
          </header>
          {scene.children}
          <p id="immersion-hint" className="shrink-0 px-4 py-3 text-center text-[10px] text-white/35">Esc leaves this screen. Your timer keeps its saved time.</p>
        </ImmersionScene>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
