import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

export function GoalCalendarDialog({ open, onClose, title, description, children }: {
  open: boolean; onClose: () => void; title: string; description: string; children: React.ReactNode;
}) {
  const opener = React.useRef<HTMLElement | null>(null);
  return <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="kc-dialog-shade fixed inset-0 z-[200] bg-black/60" />
    <Dialog.Content className="kc-modal-frame fixed inset-0 z-[201] flex items-center justify-center p-3 outline-none" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}
      onOpenAutoFocus={() => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
      onCloseAutoFocus={event => { event.preventDefault(); if (opener.current?.isConnected) opener.current.focus({ preventScroll: true }); }}>
      <div className="app-popup-surface kc-small-dialog max-h-[88dvh] w-[min(94vw,640px)] overflow-y-auto rounded-3xl border border-border bg-card p-5 text-foreground shadow-2xl sm:p-7">
      <div className="mb-5 flex items-start justify-between gap-3"><div><Dialog.Title className="font-serif text-2xl font-semibold">{title}</Dialog.Title><Dialog.Description className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</Dialog.Description></div><Dialog.Close type="button" className="kc-icon-button" aria-label={`Close ${title}`}><X className="h-4 w-4" /></Dialog.Close></div>
      {children}
      </div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
