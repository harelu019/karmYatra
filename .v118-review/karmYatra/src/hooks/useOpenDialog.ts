import { useSyncExternalStore } from 'react';

// Dialogs that are open and visible. Closed Radix dialogs have data-state="closed" and are removed
// from the DOM after their exit animation. `hidden` and `inert` cover dialogs that stay mounted.
const OPEN_DIALOG_SELECTOR = '[role="dialog"]:not([data-state="closed"]):not([hidden]):not([inert]), [role="alertdialog"]:not([data-state="closed"]):not([hidden]):not([inert])';

function subscribe(onChange: () => void): () => void {
  // Watch attribute and child changes in the whole document. A dialog opening or closing always changes one of them.
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state', 'hidden', 'inert', 'role'] });
  return () => observer.disconnect();
}

function readHasOpenDialog(): boolean {
  return document.querySelector(OPEN_DIALOG_SELECTOR) !== null;
}

/**
 * True while any modal-style dialog is open. Re-renders only when that answer changes.
 * The server fallback is false.
 */
export function useHasOpenDialog(): boolean {
  return useSyncExternalStore(subscribe, readHasOpenDialog, () => false);
}
