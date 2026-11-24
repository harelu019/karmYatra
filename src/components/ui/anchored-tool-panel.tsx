import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export type ToolPanelOpenRequest = { token: number; focusSelector?: string; restoreFocusTo?: HTMLElement };

export function AnchoredToolPanel({ label, trigger, children, description, width = 480, immersive = false,
  previewOnHover = true, hideHeading = false, hideClose = false, alertEditor = false, unpadded = false,
  triggerRef, openRequest, shortcutLabel }: {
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
  triggerRef?: RefObject<HTMLButtonElement>;
  openRequest?: ToolPanelOpenRequest;
  shortcutLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const ownOpener = useRef<HTMLButtonElement>(null);
  const opener = triggerRef ?? ownOpener;
  const panel = useRef<HTMLDivElement>(null);
  const hoverPreview = useRef(false);
  const interactedOutside = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();
  const keyboardRequest = useRef<ToolPanelOpenRequest>();
  const allowHover = previewOnHover;
  const cancelClose = () => clearTimeout(closeTimer.current);
  const closePreview = () => {
    cancelClose();
    if (!hoverPreview.current) return;
    closeTimer.current = setTimeout(() => {
      if (!panel.current?.contains(document.activeElement) && document.activeElement !== opener.current) setOpen(false);
    }, 200);
  };
  useEffect(() => () => clearTimeout(closeTimer.current), []);
  useEffect(() => {
    if (!openRequest) return;
    keyboardRequest.current = openRequest;
    hoverPreview.current = false;
    interactedOutside.current = false;
    clearTimeout(closeTimer.current);
    setOpen(true);
  }, [openRequest]);

  return <Dialog open={open} modal={!allowHover} onOpenChange={next => {
    cancelClose();
    if (next) { hoverPreview.current = false; interactedOutside.current = false; keyboardRequest.current = undefined; }
    setOpen(next);
  }}>
    <DialogTrigger asChild>
      <button ref={opener} type="button" className="focus-utility-pill" data-immersive={immersive || undefined}
        title={shortcutLabel ? `${label} (${shortcutLabel})` : label}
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
        if (!hoverPreview.current) {
          const entry = keyboardRequest.current?.focusSelector;
          const target = (entry ? panel.current?.querySelector<HTMLElement>(entry) : null) ?? panel.current;
          target?.focus({ preventScroll: true });
        }
      }}
      onCloseAutoFocus={event => {
        const previous = keyboardRequest.current?.restoreFocusTo;
        if (previous?.isConnected && !interactedOutside.current) {
          event.preventDefault();
          previous.focus({ preventScroll: true });
        } else if (hoverPreview.current || interactedOutside.current) event.preventDefault();
        keyboardRequest.current = undefined;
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
