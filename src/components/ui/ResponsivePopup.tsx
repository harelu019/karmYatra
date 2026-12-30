import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/lib/utils';
import { useViewportWidth } from '@/hooks/useViewportWidth';
import { keepFloatingLayersInside } from '@/utils/floatingLayer';
import { resolvePopupLayout, type PopupColumns } from '@/utils/popupLayout';
import { registerOpenDialog } from '@/hooks/useOpenDialog';
import './responsive-popup.css';

type PopupLayout = 'stage' | 'standard' | 'wide' | 'fullscreen' | 'drawer';

const Root = DialogPrimitive.Root;
const Portal = DialogPrimitive.Portal;
const Title = DialogPrimitive.Title;
const Description = DialogPrimitive.Description;
const Close = DialogPrimitive.Close;

const Overlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    data-responsive-popup-overlay=""
    className={cn('responsive-popup-overlay', className)}
    {...props}
  />
));
Overlay.displayName = DialogPrimitive.Overlay.displayName;

type ContentProps = React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  popupLayout?: PopupLayout;
  /** Requested body grid width; the shell reduces it to fit the viewport. */
  popupColumns?: PopupColumns;
  returnFocusTo?: HTMLElement | null;
};

const Content = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Content>, ContentProps>(
  ({ className, popupLayout = 'stage', popupColumns, returnFocusTo, onOpenAutoFocus, onCloseAutoFocus, onPointerDownOutside, onFocusOutside, ...props }, ref) => {
    const opener = React.useRef<HTMLElement | null>(null);
    const viewportWidth = useViewportWidth();
    const resolvedLayout = resolvePopupLayout({
      viewportWidth,
      layout: popupLayout === 'drawer' ? 'drawer' : 'dialog',
      columns: popupColumns ?? 1,
    });
    React.useEffect(() => registerOpenDialog(), []);
    return (
      <DialogPrimitive.Content
        ref={ref}
        data-responsive-popup-content=""
        data-responsive-popup-layout={popupLayout}
        data-responsive-popup-presentation={resolvedLayout.presentation}
        data-responsive-popup-columns={popupColumns ? resolvedLayout.columns : undefined}
        className={cn('responsive-popup-content', className)}
        onPointerDownOutside={event => {
          onPointerDownOutside?.(event);
          if (!event.defaultPrevented) keepFloatingLayersInside(event);
        }}
        onFocusOutside={event => {
          onFocusOutside?.(event);
          if (!event.defaultPrevented) keepFloatingLayersInside(event);
        }}
        onOpenAutoFocus={event => {
          opener.current = returnFocusTo ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
          onOpenAutoFocus?.(event);
        }}
        onCloseAutoFocus={event => {
          onCloseAutoFocus?.(event);
          if (event.defaultPrevented) return;
          const previous = opener.current;
          if (
            previous?.isConnected
            && previous !== document.body
            && !previous.matches(':disabled')
            && previous.checkVisibility?.({ visibilityProperty: true }) !== false
          ) {
            event.preventDefault();
            requestAnimationFrame(() => {
              if (previous.isConnected) previous.focus({ preventScroll: true });
            });
            return;
          }
          requestAnimationFrame(() => {
            const active = document.activeElement;
            if (!active || active === document.body || !active.isConnected) {
              const target = document.querySelector<HTMLElement>('[data-break-immersive-overlay]')
                ?? document.getElementById('workspace-main');
              target?.focus({ preventScroll: true });
            }
          });
        }}
        {...props}
      />
    );
  },
);
Content.displayName = DialogPrimitive.Content.displayName;

const Header = React.forwardRef<HTMLElement, React.ComponentPropsWithoutRef<'header'>>(
  ({ className, ...props }, ref) => (
    <header ref={ref} data-responsive-popup-header="" className={cn('responsive-popup-header', className)} {...props} />
  ),
);
Header.displayName = 'ResponsivePopup.Header';

type BodyProps = React.ComponentPropsWithoutRef<'div'> & { scrollable?: boolean };

const Body = React.forwardRef<HTMLDivElement, BodyProps>(
  ({ className, scrollable = true, ...props }, ref) => (
    <div
      ref={ref}
      data-responsive-popup-body=""
      className={cn('responsive-popup-body', !scrollable && 'responsive-popup-body--contained', className)}
      {...props}
    />
  ),
);
Body.displayName = 'ResponsivePopup.Body';

const Footer = React.forwardRef<HTMLElement, React.ComponentPropsWithoutRef<'footer'>>(
  ({ className, ...props }, ref) => (
    <footer ref={ref} data-responsive-popup-footer="" className={cn('responsive-popup-footer', className)} {...props} />
  ),
);
Footer.displayName = 'ResponsivePopup.Footer';

/** Radix dialog primitives with shared responsive panel and fixed-header/body/footer layout hooks. */
export const ResponsivePopup = {
  Root,
  Portal,
  Overlay,
  Content,
  Header,
  Body,
  Footer,
  Title,
  Description,
  Close,
};
