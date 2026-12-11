// Floating layers (for example the syntax guide) are rendered outside a dialog's DOM.
// Radix Dialog would treat a click or focus there as "outside" and close the dialog.
// Mark such layers with `data-floating-layer` and dialogs will ignore interactions inside them.

export const FLOATING_LAYER_ATTRIBUTE = 'data-floating-layer';

/** True when the target sits inside a marked floating layer. Duck-typed so tests can run without a DOM. */
export function isFloatingLayerTarget(target: unknown): boolean {
  const element = target as Partial<Element> | null | undefined;
  return typeof element?.closest === 'function' && element.closest(`[${FLOATING_LAYER_ATTRIBUTE}]`) !== null;
}

/**
 * Radix wraps the browser event in `detail.originalEvent`. Read that element, because it is the
 * one the person actually touched.
 */
export function outsideEventTarget(event: Event): unknown {
  const original = (event as CustomEvent<{ originalEvent?: Event }>).detail?.originalEvent;
  return original?.target ?? event.target;
}

/** Use as a Radix `onPointerDownOutside` / `onFocusOutside` handler. Cancels dismissal for floating layers. */
export function keepFloatingLayersInside(event: Event): void {
  if (isFloatingLayerTarget(outsideEventTarget(event))) event.preventDefault();
}
