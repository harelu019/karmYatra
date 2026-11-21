import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export function AnchoredToolPanel({ label, trigger, children, description, width = 480, immersive = false,
  previewOnHover = false, hideHeading = false, hideClose = false, alertEditor = false, unpadded = false }: {
  label: string;
  trigger: ReactNode;
  children: ReactNode;
  description?: string;
  width?: number;
  immersive?: boolean;
  previewOnHover?: boolean;
  hideHeading?: boolean;
  hideClose?: boolean;
  alertEditor?: boolean;
  unpadded?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const hoverPreview = useRef(false);
  const interactedOutside = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();
  const allowHover = immersive || previewOnHover;
  const cancelClose = () => clearTimeout(closeTimer.current);
  const closePreview = () => {
    cancelClose();
    if (!hoverPreview.current) return;
    closeTimer.current = setTimeout(() => {
      if (!panel.current?.contains(document.activeElement) && document.activeElement !== opener.current) setOpen(false);
    }, 200);
  };
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  return <Dialog open={open} modal={!allowHover} onOpenChange={next => {
    cancelClose();
    if (next) { hoverPreview.current = false; interactedOutside.current = false; }
    setOpen(next);
  }}>
    <DialogTrigger asChild>
      <button ref={opener} type="button" className="focus-utility-pill" data-immersive={immersive || undefined}
        onPointerEnter={event => {
          if (!allowHover || event.pointerType !== 'mouse') return;
          cancelClose();
          if (!open) { hoverPreview.current = true; interactedOutside.current = false; setOpen(true); }
        }}
        onPointerLeave={event => { if (event.pointerType === 'mouse') closePreview(); }}
        onBlur={closePreview}
        onClick={event => {
          if (!open || !hoverPreview.current) return;
          event.preventDefault();
          hoverPreview.current = false;
          cancelClose();
          panel.current?.focus({ preventScroll: true });
        }}
        onKeyDown={event => {
          if (!allowHover || event.key !== 'ArrowDown') return;
          event.preventDefault();
          hoverPreview.current = false;
          cancelClose();
          if (open) panel.current?.focus({ preventScroll: true });
          else setOpen(true);
        }}>
        {trigger}
      </button>
    </DialogTrigger>
    <DialogContent ref={panel} contextual contextualSide={allowHover ? 'top' : 'bottom'}
      anchorElement={opener.current} portalContainer={immersive ? opener.current?.closest<HTMLElement>('[data-break-immersive-overlay]') ?? undefined : undefined}
      tabIndex={-1} hideClose={hideClose} {...(!description && { 'aria-describedby': undefined })}
      data-alert-policy-editor={alertEditor || undefined}
      style={{ '--contextual-max-width': `${width}px` } as CSSProperties}
      overlayClassName="z-[10700] bg-black/45"
      className={cn('z-[10701] block rounded-2xl outline-none',
        immersive && 'immersive-popover', unpadded ? 'p-0' : 'p-4 sm:p-5')}
      onPointerEnter={event => { if (event.pointerType === 'mouse') cancelClose(); }}
      onPointerLeave={event => { if (event.pointerType === 'mouse') closePreview(); }}
      onOpenAutoFocus={event => {
        event.preventDefault();
        if (!hoverPreview.current) panel.current?.focus({ preventScroll: true });
      }}
      onCloseAutoFocus={event => {
        if (hoverPreview.current || interactedOutside.current) event.preventDefault();
      }}
      onInteractOutside={event => {
        if (allowHover && event.target instanceof Node && !opener.current?.contains(event.target)) {
          interactedOutside.current = true;
        }
      }}>
      <DialogTitle className={hideHeading ? 'sr-only' : 'mb-3 pr-8 text-sm'}>{label}</DialogTitle>
      {description && <DialogDescription className={hideHeading ? 'sr-only' : 'mb-3 text-xs'}>{description}</DialogDescription>}
      {children}
    </DialogContent>
  </Dialog>;
}
