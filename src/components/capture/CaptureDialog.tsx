import type { ReactNode } from 'react';
import { ResponsivePopup as Dialog } from '@/components/ui/ResponsivePopup';

/** Shared modal lifecycle keeps focus trapping, nested stacking and exits in sync. */
export function CaptureDialog({ open, onClose, title, className, children }: {
  open: boolean; onClose: () => void; title: string; className: string; children: ReactNode;
}) {
  return <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="capture-dialog-shade fixed inset-0 z-[10040] bg-background/80 surface-tint" />
    <Dialog.Content popupLayout="standard" aria-describedby={undefined} className={`capture-dialog-sheet z-[10041] overflow-hidden ${className}`}>
      <Dialog.Title className="sr-only">{title}</Dialog.Title>
      <Dialog.Body>{children}</Dialog.Body>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
