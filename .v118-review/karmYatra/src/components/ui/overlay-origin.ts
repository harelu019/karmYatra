import * as React from "react"
import "./overlay-motion.css"

/** Read once before Radix moves focus; no scroll listeners or frame-by-frame layout. */
export function useOverlayOrigin<T extends HTMLElement>(forwardedRef: React.ForwardedRef<T>, anchorElement?: HTMLElement | null) {
  return React.useCallback((node: T | null) => {
    if (typeof forwardedRef === "function") forwardedRef(node)
    else if (forwardedRef) forwardedRef.current = node
    if (!node) return

    const active = anchorElement ?? document.activeElement
    const trigger = active instanceof HTMLElement && active.isConnected && active !== document.body &&
      active !== document.documentElement && !node.contains(active) &&
      (anchorElement != null || (node.id !== "" && active.getAttribute("aria-controls") === node.id))
      ? active : null
    const anchor = trigger?.getBoundingClientRect()
    const rect = node.getBoundingClientRect()
    if (!anchor || !anchor.width || !anchor.height || anchor.bottom < 0 ||
      anchor.top > window.innerHeight || anchor.right < 0 || anchor.left > window.innerWidth) {
      node.dataset.overlayAnchor = "fallback"
      node.style.setProperty("--overlay-origin", "50% 42%")
      node.style.removeProperty("--overlay-marker-x")
      node.style.removeProperty("--overlay-marker-y")
      node.style.removeProperty("--overlay-travel-x")
      node.style.removeProperty("--overlay-travel-y")
      return
    }
    const x = anchor.left + anchor.width / 2
    const y = anchor.top + anchor.height / 2
    const dx = (x - (rect.left + rect.width / 2)) / Math.max(rect.width, 1)
    const dy = (y - (rect.top + rect.height / 2)) / Math.max(rect.height, 1)
    const horizontal = Math.abs(dx) > Math.abs(dy)
    const side = horizontal ? (dx < 0 ? "left" : "right") : (dy < 0 ? "top" : "bottom")
    const clamp = (value: number, size: number) => Math.max(20, Math.min(Math.max(20, size - 20), value))
    const originX = horizontal ? (dx < 0 ? 0 : rect.width) : clamp(x - rect.left, rect.width)
    const originY = horizontal ? clamp(y - rect.top, rect.height) : (dy < 0 ? 0 : rect.height)
    node.dataset.overlayAnchor = side
    node.style.setProperty("--overlay-travel-x", horizontal ? `${dx < 0 ? -6 : 6}px` : "0px")
    node.style.setProperty("--overlay-travel-y", horizontal ? "0px" : `${dy < 0 ? -6 : 6}px`)
    node.style.setProperty("--overlay-marker-x", `${originX}px`)
    node.style.setProperty("--overlay-marker-y", `${originY}px`)
    node.style.setProperty("--overlay-origin", `${originX}px ${originY}px`)
  }, [forwardedRef, anchorElement])
}
