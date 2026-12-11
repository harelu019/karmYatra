import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { keepFloatingLayersInside } from '@/utils/floatingLayer';

/** Shared modal lifecycle keeps focus trapping, nested stacking and exits in sync. */
export function CaptureDialog({ open, onClose, title, className, children }: {
  open: boolean; onClose: () => void; title: string; className: string; children: ReactNode;
}) {
  return <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="capture-dialog-shade fixed inset-0 z-[10040] bg-background/80 surface-tint" />
    <Dialog.Content aria-describedby={undefined} onPointerDownOutside={keepFloatingLayersInside} onFocusOutside={keepFloatingLayersInside} className={`capture-dialog-sheet fixed left-1/2 top-1/2 z-[10041] max-h-[90dvh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto ${className}`}>
      <Dialog.Title className="sr-only">{title}</Dialog.Title>{children}
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
