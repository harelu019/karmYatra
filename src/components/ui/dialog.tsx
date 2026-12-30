import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"
import { registerOpenDialog } from "@/hooks/useOpenDialog"
import { useOverlayOrigin } from "./overlay-origin"
import { useContextualDialog } from "./contextual-dialog"
import { keepFloatingLayersInside } from "@/utils/floatingLayer"
import type { VerticalPanelSide } from "@/utils/contextualPanelGeometry"

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "ui-scrim fixed inset-0 z-50 bg-[var(--app-scrim-bg)]",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    /** Optional opener for controlled dialogs opened by non-focusable rows. */
    anchorElement?: HTMLElement | null
    contextual?: boolean
    contextualSide?: VerticalPanelSide
    portalContainer?: HTMLElement
    overlayClassName?: string
    hideClose?: boolean
  }
>(({ className, children, anchorElement, contextual, contextualSide, portalContainer, overlayClassName, hideClose, onCloseAutoFocus, onPointerDownOutside, onFocusOutside, ...props }, ref) => {
  const centeredRef = useOverlayOrigin(ref, anchorElement)
  const contextualRef = useContextualDialog(ref, anchorElement, contextualSide)
  React.useEffect(() => registerOpenDialog(), [])
  return (
  <DialogPortal container={portalContainer}>
    <DialogOverlay className={overlayClassName} />
    <DialogPrimitive.Content
      ref={contextual ? contextualRef : centeredRef}
      data-contextual-side={contextual ? (contextualSide ?? 'top') : undefined}
      onPointerDownOutside={event => {
        onPointerDownOutside?.(event)
        if (!event.defaultPrevented) keepFloatingLayersInside(event)
      }}
      onFocusOutside={event => {
        onFocusOutside?.(event)
        if (!event.defaultPrevented) keepFloatingLayersInside(event)
      }}
      onCloseAutoFocus={event => {
        onCloseAutoFocus?.(event)
        if (!event.defaultPrevented && anchorElement?.isConnected && anchorElement !== document.body) {
          event.preventDefault()
          anchorElement.focus({ preventScroll: true })
          return
        }
        requestAnimationFrame(() => {
          const active = document.activeElement
          if (!active || active === document.body || !active.isConnected) {
            const target = document.querySelector<HTMLElement>('[data-break-immersive-overlay]')
              ?? document.getElementById('workspace-main')
            target?.focus({ preventScroll: true })
          }
        })
      }}
      className={cn(
        "app-popup-surface ky-overlay",
        contextual
          ? "ui-dialog fixed z-50 grid w-full gap-4 border bg-background p-6 shadow-lg"
          : "ui-dialog fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200",
        className
      )}
      {...props}
    >
      {children}
      {!hideClose && <DialogPrimitive.Close className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
        <X className="h-4 w-4" />
        <span className="sr-only">Close</span>
      </DialogPrimitive.Close>}
    </DialogPrimitive.Content>
  </DialogPortal>
  )
})
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-1.5 text-center sm:text-left",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className
    )}
    {...props}
  />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-lg font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
