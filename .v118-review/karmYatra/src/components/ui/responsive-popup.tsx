import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useViewportWidth } from '@/hooks/useViewportWidth';
import { resolvePopupLayout, type PopupColumns, type PopupLayoutKind, type PopupPresentation } from '@/utils/popupLayout';
import { keepFloatingLayersInside } from '@/utils/floatingLayer';

export interface ResponsivePopupProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Small uppercase label above the title, such as "Analytics". */
  eyebrow?: string;
  description?: string;
  /** `dialog` is a centred box, and `drawer` is a full-height side panel. Phones always get a sheet or full screen. */
  layout?: PopupLayoutKind;
  /** The number of body columns the content asks for. The popup uses fewer when the screen is narrow. */
  columns?: PopupColumns;
  /** Dialog width. Defaults to the width that matches `columns`. */
  size?: PopupSize;
  /** Optional element before the title, such as an icon or a back button. */
  leading?: React.ReactNode;
  /** Buttons shown beside the close button in the header. */
  headerActions?: React.ReactNode;
  /** A fixed footer, such as Save and Cancel. It stays visible while the body scrolls. */
  footer?: React.ReactNode;
  contentClassName?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

const PRESENTATION_CLASS: Record<PopupPresentation, string> = {
  // Bottom sheet on phones. Max height leaves room for the on-screen keyboard and the browser UI.
  sheet: 'inset-x-0 bottom-0 max-h-[92dvh] rounded-t-2xl border-b-0 ui-presence-drawer-bottom',
  fullscreen: 'inset-0 rounded-none border-0 ui-presence-surface',
  // Centred with margin auto instead of a transform, so the open animation does not fight the centring.
  dialog: 'inset-0 m-auto h-fit max-h-[88dvh] w-[calc(100vw-1.5rem)] rounded-2xl ui-presence-surface',
  drawer: 'inset-y-0 right-0 h-dvh w-[min(44rem,100vw)] rounded-none border-y-0 border-r-0 ui-presence-slide-right',
};

/** Width of centred dialogs. `sm` is the smallest and `xl` the widest. Each step is clamped to the viewport. */
export type PopupSize = 'sm' | 'md' | 'lg' | 'xl';
const DIALOG_SIZE: Record<PopupSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
};
/** Without an explicit size, the width follows the number of columns. */
const SIZE_FOR_COLUMNS: Record<PopupColumns, PopupSize> = { 1: 'md', 2: 'lg', 3: 'xl' };

const BODY_GRID: Record<PopupColumns, string> = {
  1: 'grid grid-cols-1 gap-4',
  2: 'grid grid-cols-2 items-start gap-x-6 gap-y-4',
  3: 'grid grid-cols-3 items-start gap-x-6 gap-y-4',
};

/**
 * Shared popup shell built on Radix Dialog. It always portals to the document body, so it can
 * never be clipped or resized by a transformed page. The header and footer stay fixed while only
 * the body scrolls. It also handles Escape, focus trapping, and floating layers (see
 * `utils/floatingLayer.ts`).
 */
export function ResponsivePopup({
  open,
  onOpenChange,
  title,
  eyebrow,
  description,
  layout = 'dialog',
  columns = 1,
  size,
  leading,
  headerActions,
  footer,
  contentClassName,
  bodyClassName,
  children,
}: ResponsivePopupProps) {
  const viewportWidth = useViewportWidth();
  const { presentation, columns: activeColumns } = resolvePopupLayout({ viewportWidth, layout, columns });

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="ui-scrim fixed inset-0 z-50 bg-black/70 surface-tint" />
        <DialogPrimitive.Content
          data-popup-presentation={presentation}
          onPointerDownOutside={keepFloatingLayersInside}
          onFocusOutside={keepFloatingLayersInside}
          className={cn(
            'app-popup-surface ky-overlay fixed z-50 flex min-h-0 flex-col overflow-hidden border border-border bg-popover text-popover-foreground shadow-2xl outline-none',
            PRESENTATION_CLASS[presentation],
            presentation === 'dialog' && DIALOG_SIZE[size ?? SIZE_FOR_COLUMNS[activeColumns]],
            contentClassName,
          )}
        >
          {presentation === 'sheet' && (
            <div aria-hidden="true" className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30" />
          )}
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="flex min-w-0 items-start gap-3">
              {leading}
            <div className="min-w-0">
              {eyebrow && (
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary/80">{eyebrow}</p>
              )}
              <DialogPrimitive.Title className="truncate text-base font-bold text-foreground sm:text-lg">
                {title}
              </DialogPrimitive.Title>
              {/* Radix needs a description for screen readers. Hide it when the caller has none. */}
              <DialogPrimitive.Description className={description ? 'mt-0.5 text-xs text-muted-foreground' : 'sr-only'}>
                {description ?? eyebrow ?? title}
              </DialogPrimitive.Description>
            </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {headerActions}
              <DialogPrimitive.Close
                aria-label="Close"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground ui-control hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </DialogPrimitive.Close>
            </div>
          </div>

          <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6', BODY_GRID[activeColumns], bodyClassName)}>
            {children}
          </div>

          {footer && (
            <div className="shrink-0 border-t border-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
              {footer}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
