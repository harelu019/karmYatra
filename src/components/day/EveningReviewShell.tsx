import * as React from 'react';
import { ResponsivePopup as Dialog } from '@/components/ui/ResponsivePopup';

/** The review owns its focus scope; nested Goal Calendar dialogs close independently. */
export function EveningReviewShell({ open, onClose, busy = false, closing = false, dismissible = true, title = 'Day Closure', children }: {
  open: boolean; onClose: () => void; busy?: boolean; closing?: boolean; dismissible?: boolean; title?: string; children: React.ReactNode;
}) {
  const opener = React.useRef<HTMLElement | null>(null);
  return <Dialog.Root open={open} onOpenChange={next => { if (dismissible && !next && !busy && !closing) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className={`fixed inset-0 z-[150] bg-background/80 surface-tint ${closing ? 'end-day-closing' : 'animate-in fade-in duration-200'}`} />
    <Dialog.Content popupLayout="stage" asChild aria-describedby={undefined} onOpenAutoFocus={() => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
      onCloseAutoFocus={event => { event.preventDefault(); const active = document.activeElement?.closest('[role="dialog"]'); if (!active && opener.current?.isConnected) opener.current.focus({ preventScroll: true }); }}
      onEscapeKeyDown={event => { if (!dismissible || busy || closing) event.preventDefault(); }} onPointerDownOutside={event => event.preventDefault()}>
      <div data-popup-frame ref={node => { if (node) node.inert = closing; }} className={`fixed inset-0 z-[151] flex items-center justify-center p-3 outline-none sm:p-5 ${closing ? 'end-day-closing pointer-events-none' : 'animate-in fade-in duration-200'}`}>
        <Dialog.Title className="sr-only">{title}</Dialog.Title>{children}
      </div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
