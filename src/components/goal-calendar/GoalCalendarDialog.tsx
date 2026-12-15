import * as React from 'react';
import { ResponsivePopup as Dialog } from '@/components/ui/ResponsivePopup';
import { X } from 'lucide-react';

export function GoalCalendarDialog({ open, onClose, title, description, children }: {
  open: boolean; onClose: () => void; title: string; description: string; children: React.ReactNode;
}) {
  const opener = React.useRef<HTMLElement | null>(null);
  return <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="kc-dialog-shade fixed inset-0 z-[200] bg-black/60" />
    <Dialog.Content popupLayout="stage" className="kc-modal-frame fixed inset-0 z-[201] flex items-center justify-center overflow-y-auto overscroll-contain p-3 outline-none sm:p-5" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}
      onOpenAutoFocus={() => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
      onCloseAutoFocus={event => { event.preventDefault(); if (opener.current?.isConnected) opener.current.focus({ preventScroll: true }); }}>
      <div className="app-popup-surface kc-small-dialog my-auto flex max-h-[88dvh] w-[min(94vw,640px)] flex-col overflow-hidden rounded-3xl border border-border bg-card text-foreground shadow-2xl">
      <Dialog.Header className="mb-5 flex shrink-0 items-start justify-between gap-3 border-b border-border/60 p-5 sm:p-7"><div><Dialog.Title className="font-serif text-2xl font-semibold">{title}</Dialog.Title><Dialog.Description className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</Dialog.Description></div><Dialog.Close type="button" className="kc-icon-button" aria-label={`Close ${title}`}><X className="h-4 w-4" /></Dialog.Close></Dialog.Header>
      <Dialog.Body className="p-5 pt-0 sm:p-7 sm:pt-0">{children}</Dialog.Body>
      </div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
