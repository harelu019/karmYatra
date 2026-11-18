import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

/** An anchored control that supports hover, click, touch and keyboard interaction. */
export function ImmersivePopover({ label, trigger, children, width = '340px' }: {
  label: string;
  trigger: ReactNode;
  children: ReactNode;
  width?: string;
}) {
  const [open, setOpen] = useState(false);
  const setTrigger = useCallback((node: HTMLButtonElement | null) => {
    if (node) setContainer(node.closest<HTMLElement>('[data-break-immersive-overlay]'));
  }, []);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();
  const openedByPointer = useRef(false);
  const cancelClose = useCallback(() => clearTimeout(closeTimer.current), []);
  const show = () => {
    cancelClose();
    if (!open) { openedByPointer.current = true; setOpen(true); }
  };
  const closeSoon = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => {
      if (openedByPointer.current && !panelRef.current?.contains(document.activeElement)) setOpen(false);
    }, 200);
  };
  useEffect(() => cancelClose, [cancelClose]);
  return <Popover open={open} onOpenChange={next => { cancelClose(); openedByPointer.current = false; setOpen(next); }}>
    <PopoverTrigger asChild>
      <button ref={setTrigger}
        type="button" className="focus-utility-pill" data-immersive
        onPointerEnter={event => { if (event.pointerType === 'mouse') show(); }}
        onPointerLeave={event => { if (event.pointerType === 'mouse') closeSoon(); }}
        onClick={event => {
          if (openedByPointer.current && open) {
            event.preventDefault();
            openedByPointer.current = false;
            cancelClose();
            if (event.detail === 0) panelRef.current?.focus();
          }
        }}>
        {trigger}
      </button>
    </PopoverTrigger>
    {container && <PopoverContent portalContainer={container} ref={panelRef} aria-label={label} side="top" sideOffset={10}
        onOpenAutoFocus={event => { if (openedByPointer.current) event.preventDefault(); }}
        onCloseAutoFocus={event => { if (openedByPointer.current) event.preventDefault(); }}
        onPointerEnter={event => { if (event.pointerType === 'mouse') cancelClose(); }}
        onPointerLeave={event => { if (event.pointerType === 'mouse') closeSoon(); }}
        onFocusCapture={cancelClose}
        onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) closeSoon(); }}
        className="immersive-popover z-[10012] rounded-2xl p-0"
        style={{ width: `min(${width}, calc(100vw - 24px))` }}>
        <div className="max-h-[min(65dvh,var(--radix-popover-content-available-height))] overflow-y-auto overscroll-contain">{children}</div>
      </PopoverContent>}
  </Popover>;
}
