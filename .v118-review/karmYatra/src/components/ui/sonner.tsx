import { themeFamily } from '@/lib/themes';
"use client"

import "sonner/dist/styles.css"

import { useTheme } from "next-themes"
import { Toaster as Sonner } from "sonner"

type ToasterProps = React.ComponentProps<typeof Sonner>

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system", resolvedTheme } = useTheme()

  return (
    <Sonner
      theme={themeFamily(resolvedTheme || theme)}
      className="toaster group"
      closeButton
      visibleToasts={3}
      gap={12}
      offset={{ top: 20 }}
      mobileOffset={{ top: 16, right: 12, left: 12 }}
      toastOptions={{
        style: { background: "hsl(var(--card))", color: "hsl(var(--foreground))", border: "1px solid hsl(var(--border))", borderRadius: "18px", padding: "16px 48px 16px 16px", boxShadow: "0 12px 36px -12px rgb(0 0 0 / .4)" },
        closeButtonAriaLabel: "Dismiss notification",
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          description: "break-words line-clamp-4 group-[.toast]:text-muted-foreground",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
