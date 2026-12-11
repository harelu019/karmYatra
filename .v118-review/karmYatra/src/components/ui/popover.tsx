import * as React from "react"
import * as PopoverPrimitive from "@radix-ui/react-popover"

import { cn } from "@/lib/utils"
import "./overlay-motion.css"

const Popover = PopoverPrimitive.Root

const PopoverTrigger = PopoverPrimitive.Trigger

const PopoverClose = PopoverPrimitive.Close

const PopoverAnchor = PopoverPrimitive.Anchor

const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content> & { portalContainer?: HTMLElement; scrollClassName?: string }
>(({ className, children, align = "center", sideOffset = 8, collisionPadding = 12, portalContainer, scrollClassName, ...props }, ref) => (
  <PopoverPrimitive.Portal container={portalContainer}>
    <PopoverPrimitive.Content
      ref={ref}
      data-slot="popover-content"
      align={align}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      arrowPadding={20}
      hideWhenDetached
      className={cn(
        "app-popup-surface ky-overlay",
        "ui-popup z-50 w-72 border bg-popover p-4 text-popover-foreground shadow-md outline-none origin-[--radix-popover-content-transform-origin]",
        className
      )}
      {...props}
    >
      {scrollClassName === undefined ? children : (
        <div className={cn("max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain", scrollClassName)}>
          {children}
        </div>
      )}
      <PopoverPrimitive.Arrow asChild width={24} height={3}>
        <svg className="ky-popover-marker" viewBox="0 0 24 3" aria-hidden="true">
          <rect width="24" height="3" rx="1.5" />
        </svg>
      </PopoverPrimitive.Arrow>
    </PopoverPrimitive.Content>
  </PopoverPrimitive.Portal>
))
PopoverContent.displayName = PopoverPrimitive.Content.displayName

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor, PopoverClose }
